import { afterEach, expect, test } from "bun:test"
import type { FilledForm } from "@skiffr/common/schemas"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { installDom, rpc } from "../answers/test-dom"

installDom("http://localhost:3002/applications")
const { SavedApplications } = await import("./saved-applications")
const { SaveFormDialog } = await import("./save-form-dialog")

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
    await act(async () => {
      const input = document.querySelector(selector) as HTMLInputElement
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set?.call(input, value)
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
  }
  await act(async () => {
    const event = new Event("submit", { bubbles: true, cancelable: true })
    document.querySelector("#save-title")?.closest("form")?.dispatchEvent(event)
  })
  await settle()
  await click("Engineer at Globex Corporation")
  expect(sent("applications/save").at(-1)).toEqual({ formId: ID, jobId: JOB })
})
