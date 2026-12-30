import { isLearnableQuestion, isSensitiveValue } from "@skiffr/ai"
import {
  FIELD_EVENT_RETENTION_DAYS,
  FILL_EVENTS_MAX,
  FILL_GAP_MINUTES,
  LEARNING_AUTOFILL_VALUE_MAX,
} from "@skiffr/common/constants"
import type { FilledField, FilledForms } from "@skiffr/common/schemas"
import { type Db, fieldEvent } from "@skiffr/db"
import { and, desc, eq, gte } from "drizzle-orm"
import { flaggedKeys, verdictKey } from "./sensitive-verdicts"

type Row = Awaited<ReturnType<typeof readRows>>[number]
type Form = { id: string; siteKey: string; rows: Row[]; last: number }

const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS

const readRows = (db: Db, userId: string, since: Date) =>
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
      createdAt: fieldEvent.createdAt,
    })
    .from(fieldEvent)
    .where(and(eq(fieldEvent.userId, userId), gte(fieldEvent.createdAt, since)))
    .orderBy(desc(fieldEvent.createdAt), desc(fieldEvent.id))
    .limit(FILL_EVENTS_MAX + 1)

/**
 * Events carry no form id. One request writes all its events at the same instant. Later requests for the same form send
 * only the fields that changed, each with the value skiffr first filled, so that value finds the form they belong to. A
 * form whose fields come back with the same final values was filled again: that is a new form.
 */
function continues(form: Form, batch: Row[], at: number): boolean {
  const age = at - form.last
  const known = batch.filter((row) => form.rows.some((old) => old.fingerprint === row.fingerprint))
  if (known.length === 0) return age <= FILL_GAP_MINUTES * MINUTE_MS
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
  form.last = at
}

function groupForms(newestFirst: Row[]): Form[] {
  const batches = new Map<string, Row[]>()
  for (const row of [...newestFirst].reverse()) {
    const key = `${row.applicationId ?? row.siteKey} ${row.createdAt.getTime()}`
    const batch = batches.get(key)
    if (batch) batch.push(row)
    else batches.set(key, [row])
  }
  const formsAt = new Map<string, Form[]>()
  for (const batch of batches.values()) {
    const [first] = batch
    if (!first) continue
    const at = first.createdAt.getTime()
    const place = first.applicationId ?? first.siteKey
    const here = formsAt.get(place) ?? []
    formsAt.set(place, here)
    let form = first.applicationId ? here[0] : here.find((candidate) => continues(candidate, batch, at))
    if (!form) {
      form = { id: first.id, siteKey: first.siteKey, rows: [], last: at }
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

export async function filledForms(
  db: Db,
  userId: string,
  now: Date,
  page: { limit: number; offset: number },
): Promise<FilledForms> {
  const rows = await readRows(db, userId, new Date(now.getTime() - FIELD_EVENT_RETENTION_DAYS * DAY_MS))
  const capped = rows.length > FILL_EVENTS_MAX
  const forms = groupForms(rows.slice(0, FILL_EVENTS_MAX))
  // the oldest form may have lost fields to the limit
  if (capped) forms.pop()
  const shown = forms.slice(page.offset, page.offset + page.limit)
  const flagged = await flaggedKeys(
    db,
    now,
    shown.flatMap((form) => form.rows.map((row) => ({ label: row.label }))),
  )
  const visible = (row: Row) =>
    isLearnableQuestion({ label: row.label, type: row.type }) &&
    !flagged.has(verdictKey({ label: row.label }) ?? "") &&
    !isSensitiveValue(row.filledValue) &&
    !isSensitiveValue(row.finalValue)
  return {
    total: forms.length,
    capped,
    forms: shown.map((form) => {
      const fields = form.rows.filter(visible)
      return {
        id: form.id,
        siteKey: form.siteKey,
        filledAt: new Date(form.last),
        hidden: form.rows.length - fields.length,
        fields: fields.map(toField).sort((a, b) => a.label.localeCompare(b.label, "en")),
      }
    }),
  }
}
