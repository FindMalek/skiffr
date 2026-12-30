import { isLearnableQuestion, isSensitiveValue } from "@skiffr/ai"
import {
  FIELD_EVENT_RETENTION_DAYS,
  FILL_EVENTS_MAX,
  FILL_GAP_MINUTES,
  LEARNING_AUTOFILL_VALUE_MAX,
} from "@skiffr/common/constants"
import type { FilledField, FilledForms } from "@skiffr/common/schemas"
import { type Db, fieldEvent } from "@skiffr/db"
import { and, desc, eq, gte, isNull, type SQL } from "drizzle-orm"
import { flaggedKeys, verdictKey } from "./sensitive-verdicts"

type Row = Awaited<ReturnType<typeof readRows>>[number]
type Form = { id: string; siteKey: string; rows: Row[]; all: Row[]; last: number }

const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS

type Reader = Pick<Db, "select">

const readRows = (db: Reader, userId: string, only: SQL | undefined) =>
  db
    .select({
      id: fieldEvent.id,
      applicationId: fieldEvent.applicationId,
      siteKey: fieldEvent.siteKey,
      label: fieldEvent.rawLabel,
      type: fieldEvent.fieldType,
      fingerprint: fieldEvent.fingerprint,
      filledValue: fieldEvent.filledValue,
      finalValue: fieldEvent.finalValue,
      source: fieldEvent.source,
      outcome: fieldEvent.outcome,
      fillId: fieldEvent.fillId,
      createdAt: fieldEvent.createdAt,
    })
    .from(fieldEvent)
    .where(and(eq(fieldEvent.userId, userId), only))
    .orderBy(desc(fieldEvent.createdAt), desc(fieldEvent.id))
    .$dynamic()

/**
 * Events of one fill share its id. An extension that sends none leaves it to be guessed: one request writes all its
 * events at the same instant. Later requests for the same form send only the fields that changed, each with the value
 * skiffr first filled, so that value finds the form they belong to. A form whose fields come back with the same final
 * values was filled again: that is a new form.
 */
function continues(form: Form, batch: Row[], at: number): boolean {
  const age = at - form.last
  const known = batch.filter((row) => form.rows.some((old) => old.fingerprint === row.fingerprint))
  if (known.length === 0) return age <= FILL_GAP_MINUTES * MINUTE_MS
  if (batch[0]?.fillId || form.rows.some((row) => row.fillId)) return false
  if (age > DAY_MS || !known.every((row) => form.rows.some((old) => sameField(old, row)))) return false
  // an edit past the cut, or of spaces only, comes back with the value already stored: one such field is not a new fill
  const again = known.filter(
    (row) =>
      !isCut(row.finalValue) && form.rows.some((old) => sameField(old, row) && old.finalValue === row.finalValue),
  ).length
  return again <= 1 && again * 2 < form.rows.length
}

const sameField = (a: Row, b: Row) => a.fingerprint === b.fingerprint && a.filledValue === b.filledValue

/** The newest value of a field wins. When several fields share a question and only some came back, nobody can tell which, so all are kept. */
function addBatch(form: Form, batch: Row[], at: number): void {
  const earlier = [...form.rows]
  for (const row of batch) {
    const places = earlier.flatMap((old, i) => (sameField(old, row) ? [i] : []))
    const twins = batch.filter((other) => sameField(other, row))
    const place = places.length === twins.length ? places[twins.indexOf(row)] : undefined
    if (place === undefined) form.rows.push(row)
    else form.rows[place] = row
  }
  form.all.push(...batch)
  form.last = at
}

function groupForms(newestFirst: Row[]): Form[] {
  const batches = new Map<string, Row[]>()
  for (const row of [...newestFirst].reverse()) {
    const key = `${row.applicationId ?? row.siteKey} ${row.fillId ?? row.createdAt.getTime()}`
    const batch = batches.get(key)
    if (batch) batch.push(row)
    else batches.set(key, [row])
  }
  const formsAt = new Map<string, Form[]>()
  const dated = [...batches.values()].map((batch) => ({
    batch,
    at: Math.max(...batch.map((row) => row.createdAt.getTime())),
  }))
  for (const { batch, at } of dated.sort((a, b) => a.at - b.at)) {
    const [first] = batch
    if (!first) continue
    const place = first.applicationId ?? first.siteKey
    const here = formsAt.get(place) ?? []
    formsAt.set(place, here)
    let form = first.applicationId ? here[0] : here.find((candidate) => continues(candidate, batch, at))
    if (!form) {
      form = { id: first.id, siteKey: first.siteKey, rows: [], all: [], last: at }
      here.unshift(form)
    }
    addBatch(form, batch, at)
  }
  return [...formsAt.values()].flat().sort((a, b) => b.last - a.last)
}

/** The extension cuts at one character over the limit and the api trims, so a value this long may be missing its end. */
const isCut = (value: string) => value.length >= LEARNING_AUTOFILL_VALUE_MAX

const toField = (row: Row): FilledField => ({
  id: row.id,
  label: row.label,
  filledValue: row.filledValue,
  finalValue: row.finalValue,
  source: row.source,
  outcome: row.outcome === "accepted" && isCut(row.finalValue) ? null : row.outcome,
})

const unsaved = (now: Date) =>
  and(
    isNull(fieldEvent.applicationId),
    gte(fieldEvent.createdAt, new Date(now.getTime() - FIELD_EVENT_RETENTION_DAYS * DAY_MS)),
  )

async function visibleIn(db: Reader, now: Date, rows: Row[]): Promise<(row: Row) => boolean> {
  const flagged = await flaggedKeys(
    db,
    now,
    rows.map((row) => ({ label: row.label })),
  )
  return (row) =>
    isLearnableQuestion({ label: row.label, type: row.type }) &&
    !flagged.has(verdictKey({ label: row.label }) ?? "") &&
    !isSensitiveValue(row.filledValue) &&
    !isSensitiveValue(row.finalValue)
}

function answersOf(rows: Row[], visible: (row: Row) => boolean) {
  const fields = rows.filter(visible)
  return {
    hidden: rows.length - fields.length,
    fields: fields.map(toField).sort((a, b) => a.label.localeCompare(b.label, "en")),
  }
}

export async function filledForms(
  db: Db,
  userId: string,
  now: Date,
  page: { limit: number; offset: number },
): Promise<FilledForms> {
  const rows = await readRows(db, userId, unsaved(now)).limit(FILL_EVENTS_MAX + 1)
  const forms = groupForms(rows.slice(0, FILL_EVENTS_MAX))
  const shown = forms.slice(page.offset, page.offset + page.limit)
  const visible = await visibleIn(
    db,
    now,
    shown.flatMap((form) => form.rows),
  )
  return {
    total: forms.length,
    capped: rows.length > FILL_EVENTS_MAX,
    forms: shown.map((form) => ({
      // an event that saving keeps, so saving twice still finds it
      id: (form.rows.find(visible) ?? form).id,
      siteKey: form.siteKey,
      filledAt: new Date(form.last),
      ...answersOf(form.rows, visible),
    })),
  }
}

/**
 * The unsaved form an event belongs to, or null when it is gone. Reads the whole site, not the capped list, so a form is
 * never saved in half. `keep` is the newest value of every field that may be shown, `drop` the replaced and private ones.
 */
export async function findForm(db: Reader, userId: string, now: Date, event: { id: string; siteKey: string }) {
  const rows = await readRows(db, userId, and(unsaved(now), eq(fieldEvent.siteKey, event.siteKey)))
  const form = groupForms(rows).find((candidate) => candidate.all.some((row) => row.id === event.id))
  if (!form) return null
  const keep = new Set(form.rows.filter(await visibleIn(db, now, form.rows)).map((row) => row.id))
  return {
    siteKey: form.siteKey,
    filledAt: new Date(form.last),
    keep: [...keep],
    drop: form.all.filter((row) => !keep.has(row.id)).map((row) => row.id),
  }
}

export async function applicationAnswers(db: Db, userId: string, now: Date, applicationId: string) {
  const rows = await readRows(db, userId, eq(fieldEvent.applicationId, applicationId))
  const merged = groupForms(rows).flatMap((form) => form.rows)
  return answersOf(merged, await visibleIn(db, now, merged))
}
