import { expect, test } from "bun:test"
import { offerMessage } from "./offer"

/** The isolates keep a title in another script in order inside the sentence and show nothing. */
const plain = (text: string | undefined): string | undefined => text?.replace(/[\u2068\u2069]/g, "")

const current = { title: "Backend Engineer", company: "Acme" }
const next = { title: "Staff Engineer", company: "Globex" }
const saved = (answers: number) => ({ kind: "saved", answers }) as const

test("both parts are offered with the not now and don't ask choices", () => {
  const message = offerMessage({ current, next })
  expect(plain(message?.text)).toBe(
    "Applied to Backend Engineer at Acme? Next in your queue: Staff Engineer at Globex.",
  )
  expect(message?.actions).toEqual(["save-application", "open-next", "not-now", "stop-next"])
  expect(message?.size).toBe("offer")
})

test("only what is there is offered", () => {
  expect(plain(offerMessage({ current: null, next })?.text)).toBe("Next in your queue: Staff Engineer at Globex.")
  expect(offerMessage({ current: null, next })?.actions).toEqual(["open-next", "not-now", "stop-next"])
  expect(plain(offerMessage({ current, next: null })?.text)).toBe("Applied to Backend Engineer at Acme?")
  expect(offerMessage({ current, next: null })?.actions).toEqual(["save-application", "not-now", "stop-next"])
  expect(offerMessage({ current: null, next: null })).toBeNull()
})

test("what was done is not offered again, and a failure says so", () => {
  expect(plain(offerMessage({ current: null, next }, saved(12))?.text)).toBe(
    "Application saved with 12 answers. Next in your queue: Staff Engineer at Globex.",
  )
  expect(offerMessage({ current: null, next: null }, saved(1))).toEqual({ text: "Application saved with 1 answer." })
  expect(offerMessage({ current: null, next: null }, saved(0))?.text).toContain("will be added when they arrive")
  expect(plain(offerMessage({ current, next: null }, { kind: "save-failed" })?.text)).toBe(
    "Could not save the application. Try again. Applied to Backend Engineer at Acme?",
  )
  expect(offerMessage({ current, next: null }, { kind: "opened" })?.actions).toContain("save-application")
})

test("each job text is isolated, so a title in another script keeps its order in the sentence", () => {
  const text = offerMessage({ current: null, next: { title: "مهندس برمجيات", company: "Globex" } })?.text ?? ""
  expect(text).toContain("\u2068مهندس برمجيات\u2069 at \u2068Globex\u2069")
})
