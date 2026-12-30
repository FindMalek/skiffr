import { canonicalizeJob, displayText, safeHref } from "@skiffr/common"
import { UNNAMED_JOB } from "@skiffr/common/constants"
import { z } from "zod"
import { offerScope, siteKey } from "./detect/ats"
import type { FrameStorage } from "./detect/frames"
import { createRateLimiter } from "./detect/rate-limit"
import { NEXT_JOBS_MAX, NEXT_LIMIT, NEXT_OFFER_MAX_MS, NEXT_REPLAY_MS, NEXT_TIMEOUT_MS } from "./fill-config"
import { type FillRequestDeps, type FillSender, isActiveContentSender, isContentSender } from "./fill-request"
import { type ApiCall, classify } from "./fill-service"
import {
  applicationSubmittedMessageSchema,
  fillNotedMessageSchema,
  type JobBrief,
  type NextJobResponse,
  type NextOfferMessage,
  nextDecisionMessageSchema,
} from "./messages"

const apiCode = (error: unknown) => {
  const code = classify(error)
  return code === "invalid" ? "failed" : code
}

const BRIEF_MAX = 60
const CURRENT_MAX = 120
const STORAGE_KEY = "nextJobOffers"
const PER_TAB_MAX = 20

/** The few fields read off a job. The api is trusted to be ours, not to send only what the toast may show. */
const queuedJobSchema = z.object({
  id: z.uuid(),
  url: z.string(),
  canonicalId: z.string(),
  title: z.string(),
  company: z.string(),
})
type QueuedJob = z.infer<typeof queuedJobSchema>

export type NextJobDeps = Pick<FillRequestDeps, "extensionId" | "extensionUrl" | "isTrustedFrame" | "now"> & {
  call: ApiCall
  /** The url the top frame of the tab reported, for a submit that happened in a child frame. */
  topUrl: (tabId: number) => Promise<string | null>
  /** Session storage of the worker: offers must outlive a worker that was stopped while the toast was open. */
  storage: FrameStorage
  isMuted: (siteKey: string) => Promise<boolean>
  mute: (siteKey: string) => Promise<void>
  open: (url: string, windowId: number | undefined) => Promise<void>
  /** Shows an offer in the top frame of the tab. */
  offer: (tabId: number, message: NextOfferMessage) => void
  nothingToSave: (tabId: number) => void
  newId?: () => string
}

export type NextJobHandler = {
  /** Undefined when the message is not for this handler or does not come from a content script of the active tab. */
  handle: (message: unknown, sender: FillSender) => Promise<NextJobResponse> | undefined
  /** The person clicked the toolbar icon to save. */
  offerSave: (tabId: number) => Promise<void>
  forgetTab: (tabId: number) => Promise<void>
}

/** What is sent to the api on a save, word for word what the toast shows. */
const currentSchema = z.object({ fillId: z.uuid(), title: z.string(), company: z.string(), url: z.string() })
type Current = z.infer<typeof currentSchema>

const noteSchema = currentSchema.extend({
  fields: z.number(),
  /** The page of the tab at the fill. */
  pageId: z.string(),
  saved: z.boolean(),
})
type Note = z.infer<typeof noteSchema>

const offerSchema = z.object({
  id: z.uuid(),
  tabId: z.number().int(),
  at: z.number(),
  expiresAt: z.number(),
  /** The site key of the submit, for "don't ask on this site". */
  site: z.string(),
  /** Where the submit happened (`offerScope`): the only place this offer may be shown or answered. */
  scope: z.string(),
  current: currentSchema.nullable(),
  next: queuedJobSchema.nullable(),
  /** Checked when the offer was made: the only address this offer can open. */
  href: z.string().nullable(),
  replayed: z.boolean(),
})
type Offer = z.infer<typeof offerSchema>

const savedSchema = z.object({ answers: z.number().int().min(0) })

const storedSchema = z.object({
  offers: z.array(offerSchema),
  notes: z.record(z.string(), z.array(noteSchema)),
})

const brief = (job: QueuedJob | null): JobBrief | null =>
  job ? { title: displayText(job.title, BRIEF_MAX), company: displayText(job.company, BRIEF_MAX) } : null

function isType(message: unknown, ...types: string[]): boolean {
  const type = typeof message === "object" && message !== null ? (message as { type?: unknown }).type : undefined
  return typeof type === "string" && types.includes(type)
}

/**
 * The queued job may link to the board or to the company's page that shows the board's form. One address can list
 * several jobs, so without the job id of a board it is this one only if the page names it the same.
 */
function isSamePosting(job: QueuedJob, note: Note): boolean {
  const { canonicalId, vendor } = canonicalizeJob(note.url)
  if (vendor && job.canonicalId === canonicalId) return true
  const plain = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim()
  return [canonicalId, note.pageId].includes(job.canonicalId) && plain(job.title) === plain(note.title)
}

/**
 * After a submit in a tab skiffr filled, offers to save the application and to open the next queued job. The save can
 * also be asked for with the toolbar icon. Nothing happens without the person: a job opens in a new tab and an
 * application is saved only when they choose it in the toast, which shows the title and company that are sent. The page
 * never sees a url or a job id, and every decision is checked against the offer the worker made for that tab, on the
 * site it was made for. Offers are kept in session storage (closed to content scripts like the token), so a worker that
 * was stopped meanwhile still answers. The answer is ok or a failure class, never an error text.
 */
export function createNextJobHandler(deps: NextJobDeps): NextJobHandler {
  const now = deps.now ?? Date.now
  const newId = deps.newId ?? (() => crypto.randomUUID())
  const limits = new Map<number, () => boolean>()
  const busy = new Set<number>()
  /** The latest fills of each tab, newest last. */
  const notes = new Map<number, Note[]>()
  const offers = new Map<number, Offer>()
  let ready: Promise<void> | null = null

  function load(): Promise<void> {
    ready ??= deps.storage
      .get(STORAGE_KEY)
      .then((stored) => {
        const parsed = storedSchema.safeParse(stored[STORAGE_KEY])
        if (!parsed.success) return
        for (const offer of parsed.data.offers) if (offer.expiresAt > now()) offers.set(offer.tabId, offer)
        for (const [tab, kept] of Object.entries(parsed.data.notes)) notes.set(Number(tab), kept)
      })
      .catch(() => {})
    return ready
  }

  async function save(): Promise<void> {
    const state = {
      offers: [...offers.values()],
      notes: Object.fromEntries([...notes].map(([tab, kept]) => [String(tab), kept])),
    }
    await deps.storage.set({ [STORAGE_KEY]: state }).catch(() => {})
  }

  const allowed = (tabId: number): boolean => {
    const allow = limits.get(tabId) ?? createRateLimiter(NEXT_LIMIT.max, NEXT_LIMIT.windowMs, deps.now)
    limits.set(tabId, allow)
    return allow()
  }

  function show(offer: Offer): void {
    deps.offer(offer.tabId, {
      type: "next-offer",
      offerId: offer.id,
      scope: offer.scope,
      current: offer.current && { title: offer.current.title, company: offer.current.company },
      next: brief(offer.next),
    })
  }

  async function drop(tabId: number): Promise<void> {
    offers.delete(tabId)
    await save()
  }

  async function pageUrlOf(tabId: number, sender: FillSender): Promise<string | null> {
    return sender.frameId === 0 ? (sender.url ?? null) : deps.topUrl(tabId)
  }

  /** The url of the tab, when the message is about the sender's own site and comes from a frame that may speak for the page. */
  async function pageOf(site: string, tabId: number, sender: FillSender): Promise<string | null> {
    if (!sender.url || siteKey(sender.url) !== site) return null
    if (sender.frameId !== 0 && !(await deps.isTrustedFrame(tabId, sender.frameId as number, sender.documentId))) {
      return null
    }
    return pageUrlOf(tabId, sender)
  }

  async function noted(message: unknown, tabId: number, sender: FillSender): Promise<NextJobResponse> {
    const parsed = fillNotedMessageSchema.safeParse(message)
    const pageUrl = parsed.success ? await pageOf(parsed.data.siteKey, tabId, sender) : null
    if (!parsed.success || !pageUrl) return { ok: false, code: "invalid" }
    await load()
    const { fillId, fields } = parsed.data
    const pageId = canonicalizeJob(pageUrl).canonicalId
    const kept = notes.get(tabId) ?? []
    const before =
      kept.find((note) => note.fillId === fillId) ?? kept.findLast((note) => note.pageId === pageId && !note.saved)
    const framed = canonicalizeJob(sender.url as string)
    const title = displayText(parsed.data.title, CURRENT_MAX) || before?.title || UNNAMED_JOB
    const company = displayText(parsed.data.company, CURRENT_MAX) || before?.company || new URL(pageUrl).hostname
    const url = framed.vendor ? framed.url : pageUrl
    const saved = kept.some((note) => note.fillId === fillId && note.saved)
    const note = { fillId, fields, title, company, url, pageId, saved }
    notes.set(tabId, [...kept.filter((other) => other.fillId !== fillId), note].slice(-PER_TAB_MAX))
    await save()
    return { ok: true }
  }

  async function makeOffer(
    tabId: number,
    place: { site: string; scope: string },
    current: Current | null,
    next: QueuedJob | null,
  ) {
    const offer: Offer = {
      ...place,
      id: newId(),
      tabId,
      at: now(),
      expiresAt: now() + NEXT_OFFER_MAX_MS,
      current: current && {
        fillId: current.fillId,
        title: current.title,
        company: current.company,
        url: current.url,
      },
      next,
      href: next ? safeHref(next.url) : null,
      replayed: false,
    }
    offers.set(tabId, offer)
    await save()
    show(offer)
  }

  /** With the link of the queued job it is for, if there is one, so the save does not make a second job. */
  function currentOf(note: Note, jobs: QueuedJob[]): { current: Current; matched: QueuedJob | undefined } {
    const matched = jobs.find((job) => isSamePosting(job, note))
    return { current: matched ? { ...note, url: matched.url } : note, matched }
  }

  /** The queue can take a while to load: no offer is made for a page the person left. */
  async function hasLeft(tabId: number, scope: string): Promise<boolean> {
    const url = await deps.topUrl(tabId)
    return url !== null && offerScope(url) !== scope
  }

  async function submitted(message: unknown, tabId: number, sender: FillSender): Promise<NextJobResponse> {
    const parsed = applicationSubmittedMessageSchema.safeParse(message)
    const pageUrl = parsed.success ? await pageOf(parsed.data.siteKey, tabId, sender) : null
    const site = pageUrl ? siteKey(pageUrl) : null
    const scope = pageUrl ? offerScope(pageUrl) : null
    if (!parsed.success || !site || !scope) return { ok: false, code: "invalid" }
    await load()
    const note = notes.get(tabId)?.find((known) => known.fillId === parsed.data.fillId)
    if (!note || note.saved || busy.has(tabId)) return { ok: true }
    busy.add(tabId)
    try {
      if (await deps.isMuted(site)) return { ok: true }
      const jobs = await queued().catch(() => [])
      const { current, matched } = currentOf(note, jobs)
      const next = jobs.find((job) => job.id !== matched?.id && safeHref(job.url) !== null) ?? null
      if (await hasLeft(tabId, scope)) return { ok: true }
      await makeOffer(tabId, { site, scope }, current, next)
      return { ok: true }
    } finally {
      busy.delete(tabId)
    }
  }

  async function queued(): Promise<QueuedJob[]> {
    const signal = AbortSignal.timeout(NEXT_TIMEOUT_MS)
    const rows = await deps.call((client) =>
      client.jobs.list({ status: "queued", order: "oldest", limit: NEXT_JOBS_MAX, offset: 0 }, { signal }),
    )
    return z.array(queuedJobSchema).parse(rows)
  }

  async function offerSave(tabId: number): Promise<void> {
    await load()
    const latest = notes.get(tabId)?.at(-1)
    const fresh = (notes.get(tabId) ?? []).filter((note) => note.pageId === latest?.pageId && !note.saved)
    const pageUrl = await deps.topUrl(tabId)
    const site = pageUrl ? siteKey(pageUrl) : null
    const scope = pageUrl ? offerScope(pageUrl) : null
    // a page can also have a newsletter or job alert form: the application is the biggest one, the newest of equals
    const biggest = fresh.reduce<Note | null>((best, note) => (best && best.fields > note.fields ? best : note), null)
    if (!biggest || !site || !scope) return deps.nothingToSave(tabId)
    const { current } = currentOf(biggest, await queued().catch(() => []))
    if (await hasLeft(tabId, scope)) return
    await makeOffer(tabId, { site, scope }, current, null)
  }

  async function saveCurrent(tabId: number, current: Current): Promise<number> {
    const signal = AbortSignal.timeout(NEXT_TIMEOUT_MS)
    const { answers } = savedSchema.parse(
      await deps.call((client) => client.applications.saveFill(current, { signal })),
    )
    const kept = notes.get(tabId) ?? []
    notes.set(
      tabId,
      kept.map((note) => (note.fillId === current.fillId ? { ...note, saved: true } : note)),
    )
    return answers
  }

  async function decided(message: unknown, tabId: number, sender: FillSender): Promise<NextJobResponse> {
    const parsed = nextDecisionMessageSchema.safeParse(message)
    await load()
    const offer = offers.get(tabId)
    if (!parsed.success || sender.frameId !== 0 || !offer || offer.id !== parsed.data.offerId) {
      return { ok: false, code: "invalid" }
    }
    if (now() > offer.expiresAt || offerScope(sender.url as string) !== offer.scope) {
      await drop(tabId)
      return { ok: false, code: "invalid" }
    }
    const { action } = parsed.data
    if (action === "dismiss") {
      await drop(tabId)
      return { ok: true }
    }
    if (action === "never") {
      await drop(tabId)
      await deps.mute(offer.site).catch(() => {})
      return { ok: true }
    }
    if (busy.has(tabId)) return { ok: false, code: "busy" }
    busy.add(tabId)
    let answers: number | undefined
    try {
      if (action === "open") {
        if (!offer.href) return { ok: false, code: "invalid" }
        await deps.open(offer.href, sender.tab?.windowId)
        offer.next = null
        offer.href = null
      } else {
        if (!offer.current) return { ok: false, code: "invalid" }
        answers = await saveCurrent(tabId, offer.current)
        offer.current = null
      }
      if (!offer.current && !offer.next) offers.delete(tabId)
      await save()
      return { ok: true, ...(answers === undefined ? {} : { answers }) }
    } catch (error) {
      return { ok: false, code: apiCode(error) }
    } finally {
      busy.delete(tabId)
    }
  }

  /** A new top document in the tab: if it is the same site, it gets the offer the old document lost. On another site the offer is over. */
  async function replay(tabId: number, url: string): Promise<void> {
    await load()
    const offer = offers.get(tabId)
    if (!offer || offer.replayed) return
    if (offerScope(url) !== offer.scope || now() > offer.expiresAt) return drop(tabId)
    if (now() - offer.at > NEXT_REPLAY_MS) return
    offer.replayed = true
    await save()
    show(offer)
  }

  return {
    handle(message, sender) {
      if (!isType(message, "fill-noted", "application-submitted", "next-decision", "probe-frames")) return undefined
      // a fill goes on while the person looks at another tab
      const isNote = isType(message, "fill-noted")
      const allows = isNote ? isContentSender : isActiveContentSender
      if (!allows(sender, deps.extensionId, deps.extensionUrl)) return undefined
      const tabId = sender.tab?.id as number
      if (isType(message, "probe-frames")) {
        if (sender.frameId === 0) void replay(tabId, sender.url as string)
        return undefined
      }
      if (isNote) return noted(message, tabId, sender)
      if (!allowed(tabId)) return Promise.resolve({ ok: false, code: "busy" })
      return isType(message, "application-submitted")
        ? submitted(message, tabId, sender)
        : decided(message, tabId, sender)
    },
    offerSave,
    async forgetTab(tabId) {
      limits.delete(tabId)
      busy.delete(tabId)
      await load()
      notes.delete(tabId)
      offers.delete(tabId)
      await save()
    },
  }
}
