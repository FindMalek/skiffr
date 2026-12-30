import { afterAll, beforeAll, expect, test } from "bun:test"
import { PGlite } from "@electric-sql/pglite"
import { vector } from "@electric-sql/pglite-pgvector"
import { call } from "@orpc/server"
import { SENSITIVE_POLICY_VERSION } from "@skiffr/ai"
import type { Session } from "@skiffr/auth"
import { answer, application, type Db, fieldEvent, job, sensitiveVerdict, user } from "@skiffr/db"
import * as schema from "@skiffr/db/schema"
import { createTestDb, strictDateSerializers } from "@skiffr/db/test-db"
import { and, eq, sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { migrate } from "drizzle-orm/pglite/migrator"
import type { Context } from "../context"
import { verdictKey } from "../lib/sensitive-verdicts"
import { TOKEN_PROCEDURES } from "../procedures"
import { appRouter } from "./index"

let db: Db
let drop: (() => Promise<void>) | undefined

beforeAll(async () => {
  const url = process.env.TEST_DATABASE_URL
  if (url) {
    const made = await createTestDb(url)
    drop = made.drop
    db = made.db
    return
  }
  const pg = drizzle(new PGlite({ extensions: { vector }, serializers: strictDateSerializers }), { schema })
  await migrate(pg, { migrationsFolder: new URL("../../../db/drizzle", import.meta.url).pathname })
  db = pg as unknown as Db
})
afterAll(async () => {
  await drop?.()
})

const SITE = "boards.greenhouse.io/embed"
let users = 0

async function person() {
  const id = `forms${++users}`
  const now = new Date()
  await db
    .insert(user)
    .values({ id, name: id, email: `${id}@test.dev`, emailVerified: true, createdAt: now, updatedAt: now })
  const context = {
    db,
    now: () => new Date(),
    session: { user: { id } } as Session,
    headers: new Headers({ "x-csrf-token": "orpc" }),
  } as unknown as Context
  return {
    id,
    context,
    /** Records through the real endpoint, then moves that batch back in time: the database stamps it with its own clock. */
    async fill(minutesAgo: number, values: Record<string, string | [string, string]>, siteKey = SITE) {
      const before = new Set((await db.select({ id: fieldEvent.id }).from(fieldEvent)).map((row) => row.id))
      const events = Object.entries(values).map(([label, value]) => {
        const [filledValue, finalValue] = Array.isArray(value) ? value : [value, value]
        return { label, type: "text", filledValue, finalValue, source: "profile" as const }
      })
      await call(appRouter.learning.record, { siteKey, events }, { context })
      for (const { id: event } of await db.select({ id: fieldEvent.id }).from(fieldEvent)) {
        if (before.has(event)) continue
        await db
          .update(fieldEvent)
          .set({ createdAt: sql`${fieldEvent.createdAt} - make_interval(mins => ${minutesAgo})` })
          .where(eq(fieldEvent.id, event))
      }
    },
    insert: (row: Partial<typeof fieldEvent.$inferInsert>) =>
      db.insert(fieldEvent).values({
        userId: id,
        siteKey: SITE,
        fingerprint: "f",
        normalizedLabel: "l",
        rawLabel: "City",
        fieldType: "text",
        filledValue: "x",
        finalValue: "x",
        source: "ai",
        outcome: "accepted",
        ...row,
      }),
    forms: (input?: { limit: number; offset: number }) =>
      call(appRouter.applications.filledForms, input ?? {}, { context }),
  }
}

test("a later change replaces the first value, even after a long pause", async () => {
  const me = await person()
  await me.fill(90, { "First name": "Ada", City: "Paris" })
  await me.fill(50, { City: ["Paris", "Berlin"] })
  const { forms, total } = await me.forms()
  expect(total).toBe(1)
  expect(forms[0]?.fields.map((field) => [field.label, field.finalValue, field.outcome])).toEqual([
    ["City", "Berlin", "corrected"],
    ["First name", "Ada", "accepted"],
  ])
})

test("an edit that stores the same text is not a second form, and a change two days later is", async () => {
  const me = await person()
  const long = "a".repeat(301)
  await me.fill(60, { "First name": "Ada", City: "Paris", "Why us": long })
  await me.fill(50, { "Why us": long })
  await me.fill(40, { City: "Paris" })
  expect((await me.forms()).forms.map((form) => form.fields.length)).toEqual([3])
  const late = await person()
  await late.fill(3000, { "First name": "Ada", City: "Paris" })
  await late.fill(5, { City: ["Paris", "Berlin"] })
  expect((await late.forms()).total).toBe(2)
})

test("the same form filled again a few minutes later is a second form", async () => {
  const me = await person()
  for (const minutesAgo of [20, 10]) await me.fill(minutesAgo, { "First name": "Ada", City: "Paris", Phone: "123" })
  expect((await me.forms()).total).toBe(2)
})

test("two fields with one question both stay when only one of them changes", async () => {
  const me = await person()
  const at = new Date(Date.now() - 60_000)
  for (const finalValue of ["Bob", "Carol"])
    await me.insert({ rawLabel: "Name", filledValue: "", finalValue, createdAt: at })
  await me.insert({ rawLabel: "Name", filledValue: "", finalValue: "Caroline" })
  const { forms } = await me.forms()
  expect(forms.map((form) => form.fields.map((field) => field.finalValue).sort())).toEqual([
    ["Bob", "Carol", "Caroline"],
  ])
})

test("a change made in the first of two open forms goes to that form", async () => {
  const me = await person()
  await me.fill(30, { "First name": "Ada", "Why us": "draft a" })
  await me.fill(20, { "First name": "Ada", "Why us": "draft b" })
  await me.fill(10, { "Why us": ["draft a", "better a"] })
  const { forms } = await me.forms()
  expect(forms.map((form) => form.fields.map((field) => field.finalValue))).toEqual([
    ["Ada", "better a"],
    ["Ada", "draft b"],
  ])
})

test("two jobs behind one shared site address stay two forms, newest first", async () => {
  const me = await person()
  await me.fill(60, { "First name": "Ada", City: "Paris" })
  await me.fill(50, { "First name": "Ada", City: "Rome" })
  await me.fill(5, { "Notice period": "1 month" })
  const { forms } = await me.forms()
  expect(forms.map((form) => form.fields.map((field) => field.finalValue))).toEqual([
    ["1 month"],
    ["Rome", "Ada"],
    ["Paris", "Ada"],
  ])
  const page = await me.forms({ limit: 1, offset: 1 })
  expect(page.total).toBe(3)
  expect(page.forms.map((form) => form.id)).toEqual([forms[1]?.id as string])
})

test("private questions and values are left out and counted, and expired rows are gone", async () => {
  const me = await person()
  const now = new Date()
  await me.insert({ createdAt: now })
  await me.insert({ createdAt: now, rawLabel: "Gender", fingerprint: "g" })
  await me.insert({ createdAt: now, rawLabel: "Reference", fingerprint: "r", finalValue: "4111 1111 1111 1111" })
  await me.insert({ createdAt: now, rawLabel: "Reference", fingerprint: "c", filledValue: "4111 1111 1111 1111" })
  await me.insert({ createdAt: now, rawLabel: "Family plans", fingerprint: "v" })
  await db.insert(sensitiveVerdict).values({
    key: verdictKey({ label: "Family plans" }) as string,
    category: "other",
    policyVersion: SENSITIVE_POLICY_VERSION,
  })
  await me.insert({ createdAt: new Date(now.getTime() - 91 * 86_400_000), siteKey: "old.dev" })
  const { forms, total } = await me.forms()
  expect(total).toBe(1)
  expect(forms[0]?.fields.map((field) => field.label)).toEqual(["City"])
  expect(forms[0]?.hidden).toBe(4)
})

test("a cut answer does not claim it was left unchanged", async () => {
  const me = await person()
  await me.insert({ filledValue: "a".repeat(300), finalValue: "a".repeat(300) })
  const field = (await me.forms()).forms[0]?.fields[0]
  expect(field?.outcome).toBeNull()
})

test("another person's forms and an extension token get nothing", async () => {
  const [me, other] = [await person(), await person()]
  await other.fill(5, { City: "Paris" })
  expect(await me.forms()).toEqual({ forms: [], total: 0, capped: false })
  expect(TOKEN_PROCEDURES.has("applications.filledForms")).toBe(false)
})

type Person = Awaited<ReturnType<typeof person>>
const save = (me: Person, input: object) => call(appRouter.applications.save, input as never, { context: me.context })
const formOf = async (me: Person, index = 0) => (await me.forms()).forms[index]?.id as string
const answersOf = async (me: Person, id: string) =>
  (await call(appRouter.applications.answers, { id }, { context: me.context })).fields.map((f) => [
    f.label,
    f.finalValue,
  ])
const eventsOf = (me: Person) => db.select().from(fieldEvent).where(eq(fieldEvent.userId, me.id))
const ROLE = { title: "Engineer", company: "Acme" }

test("a saved form becomes an application on the day it was filled and keeps its merged answers", async () => {
  const me = await person()
  await me.fill(3000, { "First name": "Ada", City: "Paris", Phone: "123" })
  await me.fill(2990, { City: ["Paris", "Lyon"] })
  const formId = await formOf(me)
  const saved = await save(me, { formId, ...ROLE })
  expect(Math.round((Date.now() - saved.appliedAt.getTime()) / 60_000)).toBe(2990)
  expect(await answersOf(me, saved.id)).toEqual([
    ["City", "Lyon"],
    ["First name", "Ada"],
    ["Phone", "123"],
  ])
  expect(saved.ats).toBe("greenhouse")
  expect(await eventsOf(me)).toHaveLength(3)
  const learned = await call(appRouter.learning.stats, {}, { context: me.context })
  expect(learned.applications[0]?.correctionsPerField).toBeCloseTo(1 / 3)
  expect((await me.forms()).total).toBe(0)
  const [row] = await call(appRouter.applications.list, {}, { context: me.context })
  expect(row?.job).toEqual({ ...ROLE, url: `https://${SITE}`, source: "form" })
})

test("saving a form twice, also at the same time, gives one application", async () => {
  const me = await person()
  await me.fill(10, { City: "Paris" })
  const formId = await formOf(me)
  const both = await Promise.all([
    save(me, { formId, ...ROLE }),
    save(me, { formId, ...ROLE, url: "https://acme.dev/jobs/1" }),
  ])
  const again = await save(me, { formId, ...ROLE })
  expect(new Set([...both, again].map((row) => row.id)).size).toBe(1)
  expect(await db.select().from(job).where(eq(job.userId, me.id))).toHaveLength(1)
})

test("nobody can save another person's form or tie a form to another person's job", async () => {
  const [me, other] = [await person(), await person()]
  await me.fill(10, { City: "Paris" })
  await other.fill(10, { City: "Rome" })
  const theirs = await save(other, { formId: await formOf(other), ...ROLE })
  const mine = await formOf(me)
  await expect(save(other, { formId: mine, ...ROLE })).rejects.toMatchObject({ code: "NOT_FOUND" })
  await expect(save(me, { formId: mine, jobId: theirs.jobId })).rejects.toMatchObject({ code: "NOT_FOUND" })
  await expect(answersOf(me, theirs.id)).rejects.toMatchObject({ code: "NOT_FOUND" })
  expect((await me.forms()).total).toBe(1)
  for (const name of ["save", "answers", "list", "remove"])
    expect(TOKEN_PROCEDURES.has(`applications.${name}`)).toBe(false)
})

test("a form is tied to a job that is already applied, and a link that is already a job asks first", async () => {
  const me = await person()
  const url = "https://acme.dev/jobs/7"
  const known = await call(appRouter.jobs.create, { url, ...ROLE, source: "manual" }, { context: me.context })
  const applied = await call(appRouter.applications.create, { jobId: known.id, ats: "other" }, { context: me.context })
  await me.fill(10, { City: "Paris" })
  const formId = await formOf(me)
  await expect(save(me, { formId, title: "Designer", company: "Acme", url })).rejects.toMatchObject({
    code: "CONFLICT",
    data: { job: { id: known.id } },
  })
  expect((await me.forms()).total).toBe(1)
  expect((await save(me, { formId, jobId: known.id })).id).toBe(applied.id)
  expect(await answersOf(me, applied.id)).toEqual([["City", "Paris"]])
  await call(appRouter.applications.remove, { id: applied.id }, { context: me.context })
  const [back] = await db.select().from(job).where(eq(job.id, known.id))
  expect(back?.status).toBe("queued")
})

test("a form past the list limit is saved whole, and saving again finds it when its first field was private", async () => {
  const me = await person()
  const at = new Date(Date.now() - 60 * 60_000)
  for (const label of ["Gender", "City", "Phone", "Website"]) {
    await me.insert({ rawLabel: label, fingerprint: label, siteKey: "a.dev", createdAt: at })
  }
  const filler = Array.from({ length: 4_999 }, (_, i) => ({
    ...{ userId: me.id, siteKey: "b.dev", fingerprint: `f${i}`, normalizedLabel: "l", rawLabel: "City" },
    ...{ filledValue: "x", finalValue: "x", source: "ai" as const, outcome: "accepted" as const, fieldType: "text" },
  }))
  for (let i = 0; i < filler.length; i += 1_000) await db.insert(fieldEvent).values(filler.slice(i, i + 1_000))
  const { forms, capped } = await me.forms()
  expect(capped).toBe(true)
  const formId = forms.at(-1)?.id as string
  const saved = await save(me, { formId, ...ROLE })
  expect((await answersOf(me, saved.id)).map(([label]) => label)).toEqual(["City", "Phone", "Website"])
  expect((await me.forms()).forms.map((form) => form.siteKey)).toEqual(["b.dev"])
  const whole = await person()
  for (const label of ["Gender", "City"]) await whole.insert({ rawLabel: label, fingerprint: label, createdAt: at })
  const id = await formOf(whole)
  expect((await save(whole, { formId: id, ...ROLE })).id).toBe((await save(whole, { formId: id, ...ROLE })).id)
})

test("removing a saved form deletes its job and gives the form back", async () => {
  const me = await person()
  await me.fill(10, { City: "Paris" })
  const saved = await save(me, { formId: await formOf(me), ...ROLE })
  await call(appRouter.applications.remove, { id: saved.id }, { context: me.context })
  expect(await db.select().from(job).where(eq(job.userId, me.id))).toHaveLength(0)
  expect((await me.forms()).total).toBe(1)
})

test("removing gives back one form, also when a field was changed long after the fill", async () => {
  const me = await person()
  await me.fill(200, { "First name": "Ada", City: "Paris", Phone: "123" })
  await me.fill(100, { City: ["Paris", "Lyon"] })
  const saved = await save(me, { formId: await formOf(me), ...ROLE })
  await call(appRouter.applications.remove, { id: saved.id }, { context: me.context })
  expect((await me.forms()).forms.map((form) => form.fields.map((field) => field.finalValue))).toEqual([
    ["Lyon", "Ada", "123"],
  ])
})

test("a question flagged as private after the save is no longer shown", async () => {
  const me = await person()
  await me.fill(10, { City: "Paris", "Holiday plans": "none" })
  const saved = await save(me, { formId: await formOf(me), ...ROLE })
  await db.insert(sensitiveVerdict).values({
    key: verdictKey({ label: "Holiday plans" }) as string,
    category: "other",
    policyVersion: SENSITIVE_POLICY_VERSION,
  })
  expect(await answersOf(me, saved.id)).toEqual([["City", "Paris"]])
})

test("saved answers outlive the 90 days, private and unsaved ones do not", async () => {
  const me = await person()
  await me.fill(10, { City: "Paris" })
  const [event] = await eventsOf(me)
  await me.insert({ createdAt: event?.createdAt, rawLabel: "Gender", fingerprint: "g" })
  const saved = await save(me, { formId: await formOf(me), ...ROLE })
  expect((await eventsOf(me)).map((row) => row.rawLabel)).toEqual(["City"])
  const old = new Date(Date.now() - 100 * 86_400_000)
  await db.update(fieldEvent).set({ createdAt: old }).where(eq(fieldEvent.userId, me.id))
  await me.insert({ createdAt: old, rawLabel: "Phone" })
  await me.fill(0, { Website: "x.dev" }, "elsewhere.dev")
  expect((await eventsOf(me)).map((row) => row.rawLabel).sort()).toEqual(["City", "Website"])
  expect(await answersOf(me, saved.id)).toEqual([["City", "Paris"]])
})

test("a job saved from a form counts as applied but not as queued or as time to apply", async () => {
  const me = await person()
  await me.fill(10, { City: "Paris" })
  await save(me, { formId: await formOf(me), ...ROLE })
  await me.fill(5, { City: "Rome", Phone: "1" })
  const late = await call(
    appRouter.jobs.create,
    { url: "https://acme.dev/jobs/9", ...ROLE, source: "manual" },
    { context: me.context },
  )
  await save(me, { formId: await formOf(me), jobId: late.id })
  const stats = await call(appRouter.stats.overview, { days: 30 }, { context: me.context })
  expect(stats.stages.applied).toBe(2)
  expect(stats.timeToApply.count).toBe(0)
  expect(stats.bySource.map((row) => row.source)).toEqual(["manual"])
  expect(stats.jobs.applied).toBe(1)
  const { items } = await call(appRouter.activity.list, {}, { context: me.context })
  expect(items.filter((e) => e.kind === "jobs_queued").map((e) => "source" in e && e.source)).toEqual(["manual"])
})

test("moving a stage back forgets the later ones, a rejection keeps what came before", async () => {
  const me = await person()
  await me.fill(10, { City: "Paris" })
  const { id } = await save(me, { formId: await formOf(me), ...ROLE })
  const move = (status: "applied" | "interview" | "rejected") =>
    call(appRouter.applications.update, { id, status }, { context: me.context })
  await move("interview")
  const rejected = await move("rejected")
  expect([rejected.interviewAt, rejected.rejectedAt].every(Boolean)).toBe(true)
  const back = await move("applied")
  expect([back.respondedAt, back.interviewAt, back.offerAt, back.rejectedAt]).toEqual([null, null, null, null])
  expect(await db.select().from(application).where(eq(application.userId, me.id))).toHaveLength(1)
})

test("no other client can create a job that looks like it came from a form", async () => {
  const me = await person()
  const input = { url: "https://acme.dev/1", ...ROLE, source: "form" }
  await expect(call(appRouter.jobs.create, input, { context: me.context })).rejects.toThrow()
})

type Answered = { fieldId: string; label: string; filled?: string; final: string }
const batch = (me: Awaited<ReturnType<typeof person>>, fillId: string, fields: Answered[], siteKey = SITE) =>
  call(
    appRouter.learning.record,
    {
      siteKey,
      fillId,
      batchId: crypto.randomUUID(),
      events: fields.map(({ fieldId, label, filled = "", final }) => ({
        ...{ fieldId, label, type: "text", filledValue: filled, finalValue: final, source: "answer" as const },
      })),
    },
    { context: me.context },
  )
const FILL = "00000000-0000-4000-8000-00000000000"

test("a field counts once per fill: an accept, a correction, a second correction and a repeat are one answer", async () => {
  const me = await person()
  const city = { fieldId: "city", label: "City", filled: "Paris" }
  await db.insert(answer).values({ userId: me.id, normalizedLabel: "city", rawLabel: "City", value: "Paris" })
  await batch(me, `${FILL}1`, [{ ...city, final: "Paris" }])
  await batch(me, `${FILL}1`, [{ ...city, final: "Lyonn" }])
  await batch(me, `${FILL}1`, [{ ...city, final: "Lyon" }])
  await batch(me, `${FILL}1`, [{ ...city, final: "Lyon" }])
  const events = await eventsOf(me)
  expect(events.map((row) => [row.finalValue, row.outcome])).toEqual([["Lyon", "corrected"]])
  const [learned] = await db.select().from(answer).where(eq(answer.userId, me.id))
  expect(learned).toMatchObject({ value: "Lyon", timesUsed: 1, timesCorrected: 1 })
  const [site] = await call(appRouter.learning.siteProfiles, {}, { context: me.context })
  expect(site).toMatchObject({ timesUsed: 1, fields: [{ value: "Lyon", timesUsed: 1, timesCorrected: 1 }] })
})

test("a form counts as used once per fill, however many batches it takes", async () => {
  const me = await person()
  const city = { fieldId: "city", label: "City" }
  const phone = { fieldId: "phone", label: "Phone" }
  await batch(me, `${FILL}1`, [
    { ...city, filled: "Paris", final: "Paris" },
    { ...phone, final: "" },
  ])
  await batch(me, `${FILL}1`, [
    { ...city, final: "" },
    { ...phone, filled: "123", final: "123" },
  ])
  const sites = await call(appRouter.learning.siteProfiles, {}, { context: me.context })
  expect(sites.map((site) => site.timesUsed)).toEqual([1])
})

test("each step of a form counts as used, and the provenance counts the fill as one form", async () => {
  const me = await person()
  await db.insert(answer).values({ userId: me.id, normalizedLabel: "city", rawLabel: "City", value: "Paris" })
  await batch(me, `${FILL}1`, [{ fieldId: "a", label: "City", filled: "Paris", final: "Paris" }])
  await batch(me, `${FILL}1`, [{ fieldId: "b", label: "City", filled: "Paris", final: "Paris" }])
  await batch(me, `${FILL}1`, [{ fieldId: "c", label: "Notice", filled: "now", final: "now" }])
  const sites = await call(appRouter.learning.siteProfiles, {}, { context: me.context })
  expect(sites.map((site) => site.fields.map((field) => field.label).join()).sort()).toEqual(["city", "notice"])
  expect(sites.find((site) => site.fields[0]?.label === "notice")?.timesUsed).toBe(1)
  const origins = await call(appRouter.answers.provenance, {}, { context: me.context })
  expect(origins.map((origin) => origin.forms)).toEqual([1])
})

test("a form is dated by its newest answer, whichever fill that came from", async () => {
  const me = await person()
  await batch(me, `${FILL}1`, [{ fieldId: "a", label: "City", final: "Paris" }])
  await batch(me, `${FILL}2`, [{ fieldId: "a", label: "Notice", final: "now" }])
  await batch(me, `${FILL}1`, [{ fieldId: "b", label: "Phone", final: "123" }])
  const newest = Math.max(...(await eventsOf(me)).map((row) => row.createdAt.getTime()))
  const { forms } = await me.forms()
  expect(forms).toHaveLength(1)
  expect(new Date(forms[0]?.filledAt ?? 0).getTime()).toBe(newest)
})

test("a clear that is sent twice counts once", async () => {
  const me = await person()
  await db.insert(answer).values({ userId: me.id, normalizedLabel: "city", rawLabel: "City", value: "Paris" })
  const cleared = [{ fieldId: "city", label: "City", filled: "Paris", final: "" }]
  await batch(me, `${FILL}1`, cleared)
  await batch(me, `${FILL}1`, cleared)
  const [learned] = await db.select().from(answer).where(eq(answer.userId, me.id))
  expect(learned).toMatchObject({ timesUsed: 1, timesCorrected: 1, timesCleared: 1 })
})

test("two fields with the same question are kept apart", async () => {
  const me = await person()
  await batch(me, `${FILL}1`, [{ fieldId: "a", label: "Company", filled: "Acme", final: "Acme" }])
  await batch(me, `${FILL}1`, [{ fieldId: "b", label: "Company", filled: "Acme", final: "Globex" }])
  const { forms } = await me.forms()
  expect(forms).toHaveLength(1)
  expect(forms[0]?.fields.map((field) => field.finalValue).sort()).toEqual(["Acme", "Globex"])
})

test("two fills of one site minutes apart are two forms, also when the same question got the same value", async () => {
  const me = await person()
  await batch(me, `${FILL}1`, [{ fieldId: "a", label: "City", filled: "Paris", final: "Paris" }])
  await batch(me, `${FILL}2`, [{ fieldId: "a", label: "City", filled: "Paris", final: "Lyon" }])
  await batch(me, `${FILL}1`, [{ fieldId: "z", label: "Phone", final: "123" }])
  const { forms } = await me.forms()
  expect(forms.map((form) => form.fields.map((field) => field.finalValue)).sort()).toEqual([["Lyon"], ["Paris", "123"]])
})

test("what is changed after the save stays with the application, with new fields too", async () => {
  const me = await person()
  await batch(me, `${FILL}1`, [{ fieldId: "a", label: "City", filled: "Paris", final: "Paris" }])
  const saved = await save(me, { formId: await formOf(me), ...ROLE })
  await batch(me, `${FILL}1`, [
    { fieldId: "a", label: "City", filled: "Paris", final: "Lyon" },
    { fieldId: "b", label: "Phone", final: "123" },
  ])
  expect((await me.forms()).total).toBe(0)
  expect(await answersOf(me, saved.id)).toEqual([
    ["City", "Lyon"],
    ["Phone", "123"],
  ])
})

test("a fill id of someone else reaches nothing of theirs", async () => {
  const [me, other] = [await person(), await person()]
  await batch(me, `${FILL}1`, [{ fieldId: "a", label: "City", final: "Paris" }])
  await save(me, { formId: await formOf(me), ...ROLE })
  await batch(other, `${FILL}1`, [{ fieldId: "a", label: "City", final: "Lyon" }])
  expect((await eventsOf(me)).map((row) => row.finalValue)).toEqual(["Paris"])
  expect((await eventsOf(other)).map((row) => row.applicationId)).toEqual([null])
})

test("two events that claim the same field are both kept", async () => {
  const me = await person()
  const twice = { fieldId: "a", label: "City" }
  await batch(me, `${FILL}1`, [
    { ...twice, final: "Paris" },
    { ...twice, label: "Phone", final: "123" },
  ])
  expect((await eventsOf(me)).map((row) => row.finalValue).sort()).toEqual(["123", "Paris"])
})

test("a batch recorded while its form is saved ends up in the application, whole", async () => {
  for (let round = 0; round < 10; round++) {
    const me = await person()
    await batch(me, `${FILL}1`, [{ fieldId: "a", label: "City", final: "Paris" }])
    const formId = await formOf(me)
    await Promise.all([
      save(me, { formId, ...ROLE }),
      batch(me, `${FILL}1`, [{ fieldId: "b", label: "Phone", final: "123" }]),
    ])
    expect((await eventsOf(me)).filter((row) => row.applicationId === null)).toEqual([])
  }
})

test("a fill an hour before the last answer of another one stays a form of its own", async () => {
  const me = await person()
  const at = (minutes: number) => db.update(fieldEvent).set({ createdAt: new Date(Date.now() - minutes * 60_000) })
  const mine = eq(fieldEvent.userId, me.id)
  await batch(me, `${FILL}1`, [{ fieldId: "a", label: "City", final: "Paris" }])
  await at(120).where(mine)
  await batch(me, `${FILL}2`, [{ fieldId: "a", label: "Notice", final: "now" }])
  await at(60).where(and(mine, eq(fieldEvent.fillId, `${FILL}2`)))
  await batch(me, `${FILL}1`, [{ fieldId: "b", label: "Phone", final: "123" }])
  const { forms } = await me.forms()
  expect(forms.map((form) => form.fields.length).sort()).toEqual([1, 2])
})

test("the same event twice in one batch counts once", async () => {
  const me = await person()
  await db.insert(answer).values({ userId: me.id, normalizedLabel: "city", rawLabel: "City", value: "Paris" })
  const city = { fieldId: "a", label: "City", filled: "Paris", final: "Paris" }
  await batch(me, `${FILL}1`, [city, city])
  expect(await eventsOf(me)).toHaveLength(1)
  const [learned] = await db.select().from(answer).where(eq(answer.userId, me.id))
  expect(learned?.timesUsed).toBe(1)
})

test("a typed answer that is filled later keeps what was filled", async () => {
  const me = await person()
  await batch(me, `${FILL}1`, [{ fieldId: "a", label: "City", final: "Porto" }])
  await batch(me, `${FILL}1`, [{ fieldId: "a", label: "City", filled: "Lisbon", final: "Porto" }])
  expect((await eventsOf(me)).map((row) => [row.filledValue, row.finalValue])).toEqual([["Lisbon", "Porto"]])
})

test("a form counts as used when its first batch held only corrections", async () => {
  const me = await person()
  const city = { fieldId: "a", label: "City", filled: "Paris" }
  await batch(me, `${FILL}1`, [{ ...city, final: "Lyon" }])
  await batch(me, `${FILL}1`, [{ ...city, final: "Paris" }])
  const [site] = await call(appRouter.learning.siteProfiles, {}, { context: me.context })
  expect(site?.timesUsed).toBe(1)
})

test("a correction too long to save does not hide the shorter one after it", async () => {
  const me = await person()
  const why = { fieldId: "a", label: "Why us", filled: "x" }
  await batch(me, `${FILL}1`, [{ ...why, final: "y".repeat(400) }])
  await batch(me, `${FILL}1`, [{ ...why, final: "short" }])
  const [site] = await call(appRouter.learning.siteProfiles, {}, { context: me.context })
  expect(site?.fields.map((field) => field.timesCorrected)).toEqual([1])
})

const POSTING = { title: "Backend Engineer", company: "Acme", url: "https://careers.acme.dev/apply" }
const saveFill = (me: Awaited<ReturnType<typeof person>>, fillId: string, posting: Partial<typeof POSTING> = {}) =>
  call(appRouter.applications.saveFill, { fillId, ...POSTING, ...posting }, { context: me.context })
const jobsOf = (me: Awaited<ReturnType<typeof person>>) => db.select().from(job).where(eq(job.userId, me.id))
const city = { fieldId: "a", label: "City", final: "Paris" }

test("saving a fill makes the job and the application, with the answers of all its steps", async () => {
  const me = await person()
  await batch(me, `${FILL}1`, [city])
  await batch(me, `${FILL}2`, [{ fieldId: "b", label: "Phone", final: "123" }])
  const saved = await saveFill(me, `${FILL}2`)
  expect(saved.answers).toBe(2)
  expect(await jobsOf(me)).toMatchObject([{ ...POSTING, status: "applied" }])
  expect((await me.forms()).total).toBe(0)
  expect(await saveFill(me, `${FILL}2`)).toEqual(saved)
  expect(await saveFill(me, `${FILL}1`)).toEqual(saved)
})

test("a queued job is used and keeps its own title", async () => {
  const me = await person()
  const url = "https://job-boards.greenhouse.io/acme/jobs/123"
  const queued = await call(
    appRouter.jobs.create,
    { url, title: "Staff Engineer", company: "Acme Inc", source: "manual" },
    { context: me.context },
  )
  await batch(me, `${FILL}1`, [city])
  await saveFill(me, `${FILL}1`, { url: `${url}?gh_src=abc` })
  expect(await jobsOf(me)).toMatchObject([{ id: queued.id, title: "Staff Engineer", status: "applied" }])
})

test("answers that arrive after the save join it, and saving again without any makes no second application", async () => {
  const me = await person()
  const saved = await saveFill(me, `${FILL}1`)
  expect(saved.answers).toBe(0)
  expect(await saveFill(me, `${FILL}1`, { title: "Read differently" })).toEqual(saved)
  await batch(me, `${FILL}1`, [city])
  expect(await answersOf(me, saved.id)).toEqual([["City", "Paris"]])
  expect((await me.forms()).total).toBe(0)
})

test("one address with several jobs: the same title is the same job, another title is another one", async () => {
  const me = await person()
  const first = await saveFill(me, `${FILL}1`)
  const again = await saveFill(me, `${FILL}2`, { title: "backend  engineer" })
  const other = await saveFill(me, `${FILL}3`, { title: "Designer" })
  const otherAgain = await saveFill(me, `${FILL}4`, { title: "Designer" })
  expect(again.id).toBe(first.id)
  expect(other.id).not.toBe(first.id)
  expect(otherAgain.id).toBe(other.id)
  const tracked = await saveFill(me, `${FILL}8`, { title: "Designer", url: `${POSTING.url}?utm_source=mail` })
  expect(tracked.id).toBe(other.id)
  const elsewhere = await saveFill(me, `${FILL}5`, { title: "Designer", company: "Globex" })
  expect(elsewhere.id).not.toBe(other.id)
  const unnamed = [
    await saveFill(me, `${FILL}6`, { title: "Job application" }),
    await saveFill(me, `${FILL}7`, { title: "Job application" }),
  ]
  expect(unnamed[0]?.id).not.toBe(unnamed[1]?.id ?? "")
  expect((await jobsOf(me)).map((row) => [row.title, row.url]).sort()).toEqual([
    ["Backend Engineer", POSTING.url],
    ["Designer", POSTING.url],
    ["Designer", POSTING.url],
    ["Job application", POSTING.url],
    ["Job application", POSTING.url],
  ])
})

test("a fill id of someone else saves an application without their answers", async () => {
  const [me, other] = [await person(), await person()]
  await batch(other, `${FILL}1`, [city])
  await saveFill(other, `${FILL}1`)
  expect((await saveFill(me, `${FILL}1`)).answers).toBe(0)
  expect((await eventsOf(other)).filter((row) => row.applicationId === null)).toEqual([])
})

test("a save while the answers are being recorded leaves none behind", async () => {
  for (let round = 0; round < 10; round++) {
    const me = await person()
    const [saved] = await Promise.all([saveFill(me, `${FILL}1`), batch(me, `${FILL}1`, [city])])
    expect((await eventsOf(me)).map((row) => row.applicationId)).toEqual([saved.id])
  }
})

test("a queued job of a site without job ids is used when the role is the same", async () => {
  const me = await person()
  const queued = await call(appRouter.jobs.create, { ...POSTING, source: "manual" }, { context: me.context })
  await saveFill(me, `${FILL}1`, { title: "backend engineer" })
  expect(await jobsOf(me)).toMatchObject([{ id: queued.id, title: "Backend Engineer", status: "applied" }])
})

test("a queued job with the same address and another title stays queued", async () => {
  const me = await person()
  await call(appRouter.jobs.create, { ...POSTING, source: "manual" }, { context: me.context })
  await saveFill(me, `${FILL}1`, { title: "Designer" })
  expect((await jobsOf(me)).map((row) => [row.title, row.status]).sort()).toEqual([
    ["Backend Engineer", "queued"],
    ["Designer", "applied"],
  ])
})
