import { afterEach, expect, test } from "bun:test"
import type { FilledForm } from "@skiffr/common/schemas"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { installDom, rpc } from "../answers/test-dom"

installDom("http://localhost:3002/applications")
const { SavedApplications } = await import("./saved-applications")
const { SaveFormDialog } = await import("./save-form-dialog")
const { FilledForms } = await import("./filled-forms")

const ID = "00000000-0000-4000-8000-000000000001"
const JOB = "00000000-0000-4000-8000-000000000002"

let root: Root | undefined
let host: HTMLElement
afterEach(async () => {
  await act(async () => root?.unmount())
  host.remove()
  rpc.calls.length = 0
})

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 80))))
async function show(node: ReactNode) {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => root?.render(<QueryClientProvider client={client}>{node}</QueryClientProvider>))
  await settle()
}
const click = async (name: string, within: ParentNode = document) => {
  const target = [...within.querySelectorAll<HTMLElement>("button, [role=option]")].find(
    (el) => el.textContent === name,
  )
  expect(target).toBeDefined()
  await act(async () => {
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
      target?.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0 }))
    }
    target?.click()
  })
  await settle()
}
const type = (selector: string, value: string) =>
  act(async () => {
    const input = document.querySelector(selector) as HTMLInputElement
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set?.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
const send = async () => {
  await act(async () => {
    const event = new Event("submit", { bubbles: true, cancelable: true })
    document.querySelector("#save-title")?.closest("form")?.dispatchEvent(event)
  })
  await settle()
}
const sent = (path: string) => rpc.calls.filter((call) => call.path === path).map((call) => call.input)

const application = {
  id: ID,
  jobId: JOB,
  ats: "lever",
  resumeId: null,
  matchScore: null,
  status: "offer",
  appliedAt: "2026-12-29T10:00:00.000Z",
  job: { title: "Engineer", company: "Acme", url: "https://acme.dev", source: "form" },
}

test("removing an application asks first, then removes that one", async () => {
  rpc.handler = ({ path }) => (path === "applications/list" ? [application] : { ok: true })
  await show(<SavedApplications />)
  await click("Remove", host)
  expect(sent("applications/remove")).toEqual([])
  await click("Remove", document.querySelector('[role="alertdialog"]') as Element)
  expect(sent("applications/remove")).toEqual([{ id: ID }])
})

test("moving a stage back asks first, because later dates are lost", async () => {
  rpc.handler = ({ path }) => (path === "applications/list" ? [application] : application)
  await show(<SavedApplications />)
  await act(async () => host.querySelector<HTMLElement>('[role="combobox"]')?.click())
  await settle()
  await click("Applied")
  expect(sent("applications/update")).toEqual([])
  await click("Move back")
  expect(sent("applications/update")).toEqual([{ id: ID, status: "applied" }])
})

test("a link that is already a job offers that job, whatever company was typed", async () => {
  const job = { id: JOB, title: "Engineer", company: "Globex Corporation" }
  const clash = { defined: false, code: "CONFLICT", status: 409, message: "You already have it.", data: { job } }
  rpc.handler = ({ path }) => (path === "applications/save" ? Response.json({ json: clash }, { status: 409 }) : [])
  const form: FilledForm = {
    id: ID,
    siteKey: "boards.greenhouse.io/embed",
    filledAt: new Date(),
    hidden: 0,
    fields: [],
  }
  await show(<SaveFormDialog form={form} onClose={() => {}} />)
  for (const [selector, value] of [
    ["#save-company", "Zzz"],
    ["#save-title", "Engineer"],
    ["#save-url", "https://globex.dev/1"],
  ] as const) {
    await type(selector, value)
  }
  await send()
  const offered = () => [...document.querySelectorAll("button")].some((el) => el.textContent?.includes("Globex Corp"))
  expect(offered()).toBe(true)
  await type("#save-url", "https://globex.dev/2")
  expect(offered()).toBe(false)
  await send()
  await click("Engineer at Globex Corporation")
  expect(sent("applications/save").at(-1)).toEqual({ formId: ID, jobId: JOB })
})

test("a role of only spaces is named and focused, and nothing is sent", async () => {
  rpc.handler = () => []
  const form: FilledForm = { id: ID, siteKey: "jobs.lever.co/acme", filledAt: new Date(), hidden: 0, fields: [] }
  await show(<SaveFormDialog form={form} onClose={() => {}} />)
  await type("#save-title", "   ")
  await send()
  expect(document.querySelector("#save-title-error")?.textContent).toBe("Enter the role.")
  expect(document.activeElement?.id).toBe("save-title")
  expect(sent("applications/save")).toEqual([])
})

test("applications past the first page can be reached", async () => {
  const many = Array.from({ length: 100 }, (_, i) => ({ ...application, id: `a${i}` }))
  const last = { ...application, id: "last", job: { ...application.job, title: "Oldest role" } }
  rpc.handler = ({ input }) => ((input as { offset?: number }).offset === 100 ? [last] : many)
  await show(<SavedApplications />)
  expect(host.textContent).not.toContain("Oldest role")
  await click("Show more", host)
  expect(host.textContent).toContain("Oldest role")
  expect(host.textContent).not.toContain("Show more")
})

test("a save that ends late leaves the dialog of another form open", async () => {
  const form = { siteKey: "jobs.lever.co/acme", filledAt: "2026-12-29T10:00:00.000Z", hidden: 0, fields: [] }
  let finish = (_: unknown) => {}
  rpc.handler = ({ path }) => {
    if (path === "applications/save") return new Promise((resolve) => (finish = resolve))
    if (path === "applications/filledForms") {
      return { total: 2, capped: false, forms: [ID, JOB].map((id) => ({ ...form, id })) }
    }
    return []
  }
  await show(<FilledForms />)
  const [first, second] = host.querySelectorAll("li")
  await click("Save as application", first)
  await type("#save-title", "Designer")
  await send()
  await click("Close")
  await click("Save as application", second)
  await type("#save-title", "Engineer")
  finish(application)
  await settle()
  expect((document.querySelector("#save-title") as HTMLInputElement | null)?.value).toBe("Engineer")
})

test("a company longer than the search allows still looks for its job", async () => {
  rpc.handler = () => []
  const form: FilledForm = { id: ID, siteKey: "jobs.lever.co/acme", filledAt: new Date(), hidden: 0, fields: [] }
  await show(<SaveFormDialog form={form} onClose={() => {}} />)
  await type("#save-company", "a".repeat(101))
  await settle()
  expect(sent("jobs/list").at(-1)).toMatchObject({ q: "a".repeat(100) })
})
