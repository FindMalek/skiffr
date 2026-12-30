import { afterEach, expect, test } from "bun:test"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { installDom, rpc } from "../answers/test-dom"

installDom("http://localhost:3002/applications")
const { FilledForms } = await import("./filled-forms")

let root: Root | undefined
let host: HTMLElement
afterEach(async () => {
  await act(async () => root?.unmount())
  host.remove()
  rpc.calls.length = 0
})

async function show(data: unknown) {
  rpc.handler = () => data
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () =>
    root?.render(
      <QueryClientProvider client={client}>
        <FilledForms />
      </QueryClientProvider>,
    ),
  )
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))))
}

const field = (over: object) => ({
  id: "a",
  label: "City",
  filledValue: "Paris",
  finalValue: "Paris",
  source: "profile",
  outcome: "accepted",
  ...over,
})

test("a filled form shows its employer, each answer and what became of it, as text", async () => {
  await show({
    total: 1,
    capped: false,
    forms: [
      {
        id: "f",
        siteKey: "jobs.lever.co/acme",
        filledAt: "2026-12-29T10:00:00.000Z",
        hidden: 1,
        fields: [
          field({}),
          field({ id: "b", label: "<img src=x>", finalValue: "Rome", outcome: "corrected", source: "ai" }),
          field({ id: "c", label: "Website", finalValue: "", outcome: "cleared" }),
        ],
      },
    ],
  })
  const text = host.textContent ?? ""
  expect(host.querySelector("summary")?.textContent).toContain("acme")
  expect(host.querySelector("summary")?.textContent).toContain("2 answers")
  expect(text).toContain("Your profile, not changed")
  expect(text).toContain("AI, changed by you")
  expect(text).toContain("skiffr had filled: Paris")
  expect(text).toContain("Your profile, cleared by you")
  expect(text).toContain("1 private field is not shown.")
  expect(host.querySelector("img")).toBeNull()
})

test("a failed Show more keeps the forms already there", async () => {
  const form = { id: "f", siteKey: "jobs.lever.co/acme", filledAt: "2026-12-29T10:00:00.000Z", hidden: 0, fields: [] }
  await show({ total: 21, capped: false, forms: [form] })
  rpc.handler = () => Promise.reject(new Error("down"))
  const more = [...host.querySelectorAll("button")].find((el) => el.textContent === "Show more")
  await act(async () => more?.click())
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 1_300))))
  expect(host.querySelector('[role="alert"]')).not.toBeNull()
  expect(host.querySelectorAll("details")).toHaveLength(1)
})

test("when a form moved between pages, Show more asks again and finds it", async () => {
  const form = (id: string) => ({
    id,
    siteKey: `${id}.dev`,
    filledAt: "2026-12-29T10:00:00.000Z",
    hidden: 0,
    fields: [],
  })
  const page = (ids: string[]) => ({ total: 21, capped: false, forms: ids.map(form) })
  const ids = Array.from({ length: 20 }, (_, i) => `s${i}`)
  await show(page(ids))
  const more = async () => {
    await act(async () => [...host.querySelectorAll("button")].find((el) => el.textContent === "Show more")?.click())
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 60))))
  }
  rpc.handler = () => page(["s19"])
  await more()
  expect(host.querySelectorAll("details")).toHaveLength(20)
  let asked = 0
  rpc.handler = () => page(asked++ === 0 ? ["moved", ...ids.slice(0, 19)] : ["s19"])
  await more()
  expect(host.querySelectorAll("details")).toHaveLength(21)
})

test("no forms explains how one gets here", async () => {
  await show({ total: 0, capped: false, forms: [] })
  expect(host.textContent).toContain("No forms yet")
})
