import { canonicalizeJob } from "@skiffr/common/utils"
import { siteKey } from "./detect/ats"
import { type CollectedField, type FieldMapping, type FillSummary, readField, watchEdits } from "./fill"
import {
  type FillErrorCode,
  LEARNING_IDLE_MS,
  LEARNING_QUIET_BATCHES_MAX,
  LEARNING_RETRY_DELAYS_MS,
} from "./fill-config"
import { buildEvents } from "./learning-events"
import { type LiveField, leftFields, liveFields, masked } from "./learning-fields"
import { type LearningRecordMessage, learningRecordResponseSchema } from "./messages"

export type LearningStart = {
  root: ParentNode
  fields: CollectedField[]
  mapping: FieldMapping[]
  summary: FillSummary
}

export type LearningSessionDeps = {
  send: (message: LearningRecordMessage) => Promise<unknown>
  doc?: Document
  win?: Window
  url?: () => string
  newBatchId?: () => string
  newFillId?: () => string
  idleMs?: number
  retryDelaysMs?: readonly number[]
  /**
   * The main form of the application was submitted by a trusted submit event while the person's click or key press was
   * recent. A page script can still call `requestSubmit()` right after any click of the person, so this is a hint to
   * ask, never a proof that they applied: everything it leads to waits for their own choice.
   */
  onSubmitted?: (fillId: string) => void
  /** A form was filled, or more of it: how many fields the fill has now. */
  onFilled?: (fill: { fillId: string; fields: number }) => void
  /** Whether the person acted on the page a moment ago (transient user activation). */
  activated?: () => boolean
}

export type LearningSession = {
  /** Starts watching the fields of a fill. A fill while a session is open adds its fields to it. */
  begin: (start: LearningStart) => void
  /** Drops the open session without sending it. */
  stop: () => void
}

const RETRY: ReadonlySet<FillErrorCode> = new Set(["busy", "unavailable", "unreachable", "timeout"])

/** The form that holds at least half of the fields on the page now. A field in another form (a header search) is not part of the application. */
function mainForm(entries: LiveField[]): HTMLFormElement | null {
  const here = entries.filter((entry) => !entry.gone)
  const counts = new Map<HTMLFormElement, number>()
  for (const { field } of here) {
    const form = (field.el as HTMLInputElement).form
    if (form) counts.set(form, (counts.get(form) ?? 0) + 1)
  }
  const [best] = [...counts].sort((a, b) => b[1] - a[1])
  return best && best[1] * 2 >= here.length ? best[0] : null
}

type Active = {
  fillId: string
  url: string
  answered: Set<string>
  roots: ParentNode[]
  fields: CollectedField[]
  /** What the fill put in each field. */
  baseline: Map<string, string>
  /** Fields where the page shows less than the fill wrote (the dial code of a phone): untouched, they teach nothing. */
  moved: Set<string>
  /** What the person left in a field they edited, from trusted gestures only. */
  finals: Map<string, string>
  mappings: Map<string, FieldMapping>
  /** The value each field had in the last batch that was delivered. A follow-up repeats only what changed since. */
  sent: Map<string, string>
  retiring?: Promise<void>
  /** Fields that left the page could not be sent on their own. */
  stuck?: boolean
  stops: (() => void)[]
  detach: () => void
  idle?: ReturnType<typeof setTimeout>
  run?: Promise<void>
  /** A submit, or leaving the page, came while a batch was on its way: what is new goes out right after it. */
  again?: boolean
  /** Something to learn since the last batch was built. */
  dirty: boolean
  batches: number
}

/**
 * What the person does after a fill, sent to the worker as a batch of field events: on submit of a form that holds the
 * fields, when the page is hidden or left, or after a quiet spell. A batch is built once with its own id and a retry
 * sends the same message, so the server can tell a repeat from a new batch. The session keeps watching after a batch
 * and sends a follow-up for later edits (a submit the page stopped, a fixed value). Events are made from the fields as
 * they are when the batch is built, not as they were at the fill. Values stay in this frame until a batch is sent.
 */
export function createLearningSession({
  send,
  doc = document,
  win = window,
  url = () => location.href,
  newBatchId = () => crypto.randomUUID(),
  newFillId = () => crypto.randomUUID(),
  idleMs = LEARNING_IDLE_MS,
  retryDelaysMs = LEARNING_RETRY_DELAYS_MS,
  onSubmitted,
  onFilled,
  activated = () => win.navigator.userActivation?.isActive === true,
}: LearningSessionDeps): LearningSession {
  let current: Active | null = null
  /** Batches of forms that were left while the api could not be reached. They go out again with the next batch. */
  const unsent: LearningRecordMessage[] = []

  type Built = { message: LearningRecordMessage; values: Map<string, string> }

  function build(active: Active, entries: LiveField[]): Built | null {
    const site = siteKey(url())
    if (!site) return null
    const main = mainForm(entries)
    const byId = new Map(entries.map((entry) => [entry.field.id, entry]))
    const values = new Map<string, string>()
    const events = buildEvents(
      entries.map((entry) => entry.field),
      (field) => {
        const entry = byId.get(field.id) as LiveField
        const mapping = active.mappings.get(field.id)
        const form = (field.el as HTMLInputElement).form
        if (entry.blank || (main && !entry.gone && form && form !== main)) {
          return { filled: "", final: "", mapping }
        }
        const filled = active.baseline.get(field.id) ?? ""
        const edited = active.finals.get(field.id)
        // a control the page swapped in was never watched, and a field the fill left empty holds what was typed in it
        const read = entry.replaced || (edited === undefined && filled === "")
        const final = entry.gone
          ? (edited ?? active.sent.get(field.id) ?? filled)
          : read
            ? entry.value
            : (edited ?? filled)
        values.set(field.id, final)
        // a field that did not change since the last delivered batch stays in the form but counts for nothing
        if (active.sent.get(field.id) === final) return { filled: "", final: "", mapping }
        if (active.moved.has(field.id) && final === filled) return { filled: "", final: "", mapping }
        return { filled, final, mapping }
      },
    )
    return events.length > 0
      ? {
          message: { type: "learning-record", siteKey: site, batchId: newBatchId(), fillId: active.fillId, events },
          values,
        }
      : null
  }

  /** False when the batch was not recorded, as far as this page knows: its values stay unsent, for the next batch. */
  async function deliver(message: LearningRecordMessage): Promise<boolean> {
    for (let attempt = 0; ; attempt++) {
      let reply: unknown
      try {
        reply = await send(message)
      } catch {
        reply = null
      }
      if (reply === undefined) return false
      const parsed = learningRecordResponseSchema.safeParse(reply)
      if (parsed.success && parsed.data.ok) return true
      const retry = !parsed.success || (!parsed.data.ok && RETRY.has(parsed.data.code))
      const delay = retryDelaysMs[attempt]
      if (!retry || delay === undefined) return false
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }

  function end(active: Active): void {
    clearTimeout(active.idle)
    active.detach()
    if (current === active) current = null
  }

  const hasAnswer = ({ baseline, finals, sent }: Active, id: string) =>
    Boolean(baseline.get(id) || finals.get(id) || sent.get(id))

  /** Undefined when only the address changed and the board is not one whose job ids are known. */
  function isAnotherJob(active: Active): boolean | undefined {
    if (url() === active.url) return false
    const [before, after] = [canonicalizeJob(active.url), canonicalizeJob(url())]
    return before.vendor && after.vendor ? before.canonicalId !== after.canonicalId : undefined
  }

  const fieldsOf = (active: Active) => (isAnotherJob(active) ? leftFields : liveFields)(active.roots, active.fields)

  function forget(active: Active, gone: LiveField[]): void {
    const ids = new Set(gone.map((entry) => entry.field.id))
    active.fields = active.fields.filter((field) => !ids.has(field.id))
    for (const id of ids) {
      if (hasAnswer(active, id)) active.answered.add(id)
      active.baseline.delete(id)
      active.finals.delete(id)
      active.mappings.delete(id)
      active.sent.delete(id)
      active.moved.delete(id)
    }
  }

  /** Fields whose control left the page (the next step of a form) go out as a batch of their own, then leave the session. */
  function retire(active: Active): Promise<void> {
    active.retiring ??= (async () => {
      const gone = fieldsOf(active).filter((entry) => entry.gone)
      const built = gone.length > 0 ? build(active, gone) : null
      if (!built) return
      active.stuck = !(await deliver(built.message))
      if (active.stuck) return
      forget(active, gone)
    })().finally(() => {
      active.retiring = undefined
    })
    return active.retiring
  }

  async function sendBatch(active: Active): Promise<void> {
    clearTimeout(active.idle)
    let entries = fieldsOf(active)
    // after a failed try the gone fields travel with the rest: waiting for them again could cost the last step its submit
    if (!active.stuck && entries.some((entry) => entry.gone)) {
      await retire(active)
      // the page can show another form by now
      if (current !== active) return
      entries = fieldsOf(active)
    }
    active.dirty = false
    // a batch has a cap: the step on the page goes in first
    const gone = entries.filter((entry) => entry.gone)
    const built = build(active, [...entries.filter((entry) => !entry.gone), ...gone])
    if (!built) return end(active)
    active.batches++
    if (!(await deliver(built.message))) {
      active.dirty = true
      return
    }
    for (const [id, value] of built.values) active.sent.set(id, value)
    forget(active, gone)
    active.stuck = false
    // after the batch: the worker takes one at a time, and the page may be closing
    resend()
  }

  function flush(active: Active): void {
    if (active.run) {
      active.again = true
      return
    }
    if (active.batches > 0 && !active.dirty) return
    active.run = sendBatch(active).finally(() => {
      active.run = undefined
      if (!active.again) return
      active.again = false
      if (current === active) flush(active)
    })
  }

  function flushQuietly(active: Active): void {
    if (!active.run && active.batches < LEARNING_QUIET_BATCHES_MAX) flush(active)
  }

  function rearm(active: Active): void {
    clearTimeout(active.idle)
    active.idle = setTimeout(() => flushQuietly(active), idleMs)
  }

  function watch(active: Active, start: LearningStart): void {
    active.stops.push(
      watchEdits(
        start.root,
        start.summary,
        (report) => {
          const field = active.fields.find((known) => known.id === report.fieldId)
          if (isAnotherJob(active) || (field && masked(field.el))) return
          active.finals.set(report.fieldId, report.finalValue)
          active.dirty = true
          rearm(active)
        },
        start.fields.map((field) => field.id),
      ),
    )
  }

  function absorb(active: Active, start: LearningStart): void {
    void retire(active)
    if (!active.roots.includes(start.root)) active.roots.push(start.root)
    const known = new Set(active.fields.map((field) => field.id))
    for (const field of start.fields) if (!known.has(field.id)) active.fields.push(field)
    for (const field of start.summary.fields) {
      if (field.status !== "filled" || field.value === undefined) continue
      active.baseline.set(field.id, field.value)
      active.finals.delete(field.id)
      if (active.sent.get(field.id) !== field.value) active.sent.delete(field.id)
      if (field.moved) active.moved.add(field.id)
      else active.moved.delete(field.id)
    }
    for (const entry of start.mapping) active.mappings.set(entry.id, entry)
    watch(active, start)
    active.batches = 0
    active.dirty = true
    rearm(active)
  }

  function open(start: LearningStart): Active {
    const active: Active = {
      fillId: newFillId(),
      url: url(),
      answered: new Set(),
      roots: [start.root],
      fields: [...start.fields],
      baseline: new Map(),
      moved: new Set(),
      finals: new Map(),
      mappings: new Map(),
      sent: new Map(),
      stops: [],
      detach: () => {},
      dirty: true,
      batches: 0,
    }
    const onSubmit = (event: Event) => {
      const entries = liveFields(active.roots, active.fields)
      const main = mainForm(entries)
      const holds = entries.some((entry) => !entry.gone && (entry.field.el as HTMLInputElement).form === event.target)
      if (!(main ? event.target === main : holds)) return
      flush(active)
      if (event.isTrusted && activated()) onSubmitted?.(active.fillId)
    }
    const onHide = () => {
      if (doc.visibilityState === "hidden") flushQuietly(active)
    }
    const onLeave = () => flush(active)
    doc.addEventListener("submit", onSubmit, true)
    doc.addEventListener("visibilitychange", onHide)
    win.addEventListener("pagehide", onLeave)
    active.detach = () => {
      for (const stop of active.stops.splice(0)) stop()
      doc.removeEventListener("submit", onSubmit, true)
      doc.removeEventListener("visibilitychange", onHide)
      win.removeEventListener("pagehide", onLeave)
    }
    return active
  }

  /**
   * A fill goes on only while an answer of it is still on the page. One page can go from job to job without loading, and
   * a form too many costs less than one job's answers written over another's: the api joins the steps of a form.
   */
  function isAnotherForm(active: Active, start: LearningStart): boolean {
    const anotherJob = isAnotherJob(active)
    if (anotherJob) return true
    if (active.answered.size === 0 && !active.fields.some((field) => hasAnswer(active, field.id))) return false
    const controls = new Map(active.fields.map((field) => [field.id, field.el]))
    const refilled = new Set(start.summary.fields.flatMap((field) => (field.status === "filled" ? [field.id] : [])))
    const asksAgain = start.fields.some(
      (field) =>
        (active.answered.has(field.id) || hasAnswer(active, field.id)) &&
        (anotherJob === undefined || controls.get(field.id) !== field.el) &&
        (refilled.has(field.id) || readField(field) === ""),
    )
    if (asksAgain) return true
    const roots = active.roots.includes(start.root) ? active.roots : [...active.roots, start.root]
    return !liveFields(roots, active.fields).some(
      (entry) =>
        !refilled.has(entry.field.id) &&
        !entry.gone &&
        !entry.blank &&
        entry.value !== "" &&
        hasAnswer(active, entry.field.id),
    )
  }

  function leave(active: Active): void {
    const entries = leftFields(active.roots, active.fields)
    end(active)
    void Promise.all([active.run, active.retiring]).then(async () => {
      if (active.batches > 0 && !active.dirty) return
      const built = build(active, entries)
      if (built && !(await deliver(built.message))) unsent.push(built.message)
    })
  }

  function resend(): void {
    for (const message of unsent.splice(0)) {
      void deliver(message).then((ok) => {
        if (!ok) unsent.push(message)
      })
    }
  }

  return {
    begin(start) {
      if (current && isAnotherForm(current, start)) leave(current)
      const active = current ?? open(start)
      active.url = url()
      current = active
      absorb(active, start)
      onFilled?.({ fillId: active.fillId, fields: active.fields.length })
    },
    stop() {
      if (current) end(current)
    },
  }
}
