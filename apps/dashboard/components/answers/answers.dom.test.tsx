import { afterEach, expect, test } from "bun:test"
import type { Answer } from "@skiffr/common/schemas"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { installDom, rpc } from "./test-dom"

installDom()
const { orpc } = await import("@skiffr/orpc/react")
const { bankKey } = await import("@/lib/answers")
const { AnswerBank } = await import("./answer-bank")
const { SuggestionsPanel } = await import("./suggestions-panel")

const LABEL = "<img src=x onerror=alert(1)>"
const VALUE = '"><script>alert(2)</script> javascript:alert(3)'

function answer(over: Partial<Answer> = {}): Answer {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    normalizedLabel: "salary",
    rawLabel: "Salary",
    value: "100",
    source: "autofill",
    timesUsed: 1,
    timesCorrected: 2,
    status: "learned",
    lastCorrectedAt: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-02-02T00:00:00Z"),
    ...over,
  }
}

let root: Root | undefined
let host: HTMLElement
afterEach(async () => {
  await act(async () => root?.unmount())
  host.remove()
  rpc.calls.length = 0
})

async function mount(node: React.ReactNode, seed: (client: QueryClient) => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
  seed(client)
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root?.render(<QueryClientProvider client={client}>{node}</QueryClientProvider>))
}

const wait = (ms: number) => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))))

test("a label and a value from a web page become text nodes, never elements or attributes", async () => {
  const evil = answer({ rawLabel: LABEL, value: VALUE, normalizedLabel: "img src x onerror alert 1" })
  await mount(
    <>
      <AnswerBank />
      <SuggestionsPanel />
    </>,
    (client) => {
      client.setQueryData(bankKey(orpc.answers.key()), [evil])
      client.setQueryData(orpc.learning.suggestions.queryKey(), [{ kind: "keep", answer: evil, count: 2 }])
    },
  )
  expect(host.textContent).toContain(LABEL)
  expect(host.textContent).toContain(VALUE)
  expect(host.querySelectorAll("img, script, iframe, style, svg[onload], a")).toHaveLength(0)
  for (const element of host.querySelectorAll("*")) {
    for (const name of element.getAttributeNames()) expect(name.startsWith("on")).toBe(false)
  }
  expect(host.querySelectorAll('[dir="auto"]').length).toBeGreaterThan(0)
})

test("two quick clicks on Stop filling send one request and the answer ends rejected, not toggled back", async () => {
  const row = answer()
  const server = { status: row.status as Answer["status"] }
  rpc.handler = async ({ path, input }) => {
    if (path === "learning/resolveSuggestion") {
      await new Promise((resolve) => setTimeout(resolve, 100))
      server.status = (input as { decision: string }).decision === "reject" ? "rejected" : "confirmed"
      return row
    }
    if (path === "answers/list") return [{ ...row, status: server.status }]
    return []
  }
  await mount(<AnswerBank />, (client) => client.setQueryData(bankKey(orpc.answers.key()), [row]))

  const stop = () => host.querySelector<HTMLButtonElement>('[aria-label^="Stop filling"]')
  const button = stop()
  expect(button).not.toBeNull()
  await act(async () => button?.click())
  await wait(20)
  // the optimistic update has already swapped the button for Restore: the next click must not turn into a keep
  const restore = host.querySelector<HTMLButtonElement>('[aria-label^="Restore"]')
  expect(restore).not.toBeNull()
  expect(restore?.getAttribute("aria-disabled")).toBe("true")
  await act(async () => restore?.click())
  await act(async () => restore?.click())
  await wait(250)

  const sent = rpc.calls.filter((call) => call.path === "learning/resolveSuggestion")
  expect(sent).toHaveLength(1)
  expect(sent[0]?.input).toEqual({ answerId: row.id, decision: "reject" })
  expect(server.status).toBe("rejected")
  expect(host.textContent).toContain("Rejected")

  // once the request is done the row takes a new click again, as an explicit restore
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label^="Restore"]')?.click())
  await wait(250)
  expect(rpc.calls.filter((call) => call.path === "learning/resolveSuggestion").map((c) => c.input)).toEqual([
    { answerId: row.id, decision: "reject" },
    { answerId: row.id, decision: "keep" },
  ])
  expect(server.status).toBe("confirmed")
})

test("a saved answer whose question is now private stays listed with a note and can still be deleted", async () => {
  const sensitive = answer({
    id: "00000000-0000-4000-8000-000000000002",
    rawLabel: "Do you consent to us keeping your data?",
    normalizedLabel: "do you consent to us keeping your data",
    value: "Yes",
    sensitive: true,
  })
  const ordinary = answer({ id: "00000000-0000-4000-8000-000000000003", rawLabel: "Notice period" })
  await mount(<AnswerBank />, (client) => client.setQueryData(bankKey(orpc.answers.key()), [sensitive, ordinary]))

  const notes = Array.from(host.querySelectorAll("span")).filter((node) =>
    node.textContent?.includes("Not filled any more: sensitive question"),
  )
  expect(notes).toHaveLength(1)
  for (const note of notes) expect(note.closest("tr")?.textContent).toContain("Do you consent")
  expect(host.textContent).toContain("Notice period")
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label^="More actions: Do you consent"]')?.click())
  await wait(20)
  expect(document.querySelector('[aria-label^="Delete: Do you consent"]')).not.toBeNull()
})

test("every suggestion offers Keep and Stop filling, a long list is cut, and an empty one leaves nothing behind", async () => {
  const kinds = ["keep", "flip_flop", "cleared", "stale"] as const
  const suggestions = kinds.map((kind, i) => ({
    kind,
    answer: answer({ id: `00000000-0000-4000-8000-00000000001${i}`, rawLabel: `Question ${i}` }),
    count: 3,
  }))
  const key = orpc.learning.suggestions.queryKey()
  await mount(<SuggestionsPanel />, (client) => client.setQueryData(key, suggestions))
  const labels = (li: Element) => Array.from(li.querySelectorAll("button"), (button) => button.textContent)
  const rows = Array.from(host.querySelectorAll("li"))
  expect(rows).toHaveLength(3)
  for (const row of rows) expect(labels(row).slice(-2)).toEqual(["Keep", "Stop filling"])
  expect(host.textContent).toContain("Show 1 more")

  await act(async () => root?.unmount())
  host.remove()
  await mount(<SuggestionsPanel />, (client) => client.setQueryData(key, []))
  expect(host.innerHTML).toBe("")
})

test("each suggestion button sends its own decision and Dismiss only hides the card", async () => {
  const suggestion = { kind: "keep" as const, answer: answer(), count: 3 }
  const sent: unknown[] = []
  rpc.handler = async ({ path, input }) => {
    if (path === "learning/resolveSuggestion") sent.push((input as { decision: string }).decision)
    return path === "learning/suggestions" ? [suggestion] : suggestion.answer
  }
  const press = async (label: string) => {
    await mount(<SuggestionsPanel />, (client) =>
      client.setQueryData(orpc.learning.suggestions.queryKey(), [suggestion]),
    )
    await act(async () => host.querySelector<HTMLButtonElement>(`[aria-label^="${label}: "]`)?.click())
    await wait(20)
    const left = host.querySelectorAll("li").length
    await act(async () => root?.unmount())
    host.remove()
    return left
  }
  await press("Keep")
  await press("Stop filling")
  expect(sent).toEqual(["keep", "reject"])
  expect(await press("Dismiss")).toBe(0)
  expect(sent).toHaveLength(2)
})
