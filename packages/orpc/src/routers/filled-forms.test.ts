import { afterAll, beforeAll, expect, test } from "bun:test"
import { PGlite } from "@electric-sql/pglite"
import { vector } from "@electric-sql/pglite-pgvector"
import { call } from "@orpc/server"
import { SENSITIVE_POLICY_VERSION } from "@skiffr/ai"
import type { Session } from "@skiffr/auth"
import { type Db, fieldEvent, sensitiveVerdict, user } from "@skiffr/db"
import * as schema from "@skiffr/db/schema"
import { createTestDb, strictDateSerializers } from "@skiffr/db/test-db"
import { eq, sql } from "drizzle-orm"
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
  const values = (await me.forms()).forms.flatMap((form) => form.fields.map((field) => field.finalValue))
  expect(values).toContain("Bob")
  expect(values).toContain("Caroline")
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
