import { expect, mock, test } from "bun:test"
import { renderToReadableStream } from "react-dom/server"

const pending = new Promise<never>(() => {})
mock.module("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }))
mock.module("@/lib/api", () => ({
  call: (fn: (client: unknown) => Promise<unknown>) =>
    fn({
      me: { get: () => pending },
      jobs: { next: async () => null, counts: () => pending },
      activity: { list: async () => ({ items: [] }) },
    }),
}))

const { default: TodayPage } = await import("./page")

test("a pending account request does not hold back the sections", async () => {
  const page = await Promise.race([TodayPage(), Bun.sleep(100).then(() => null)])
  expect(page).not.toBeNull()

  const controller = new AbortController()
  const stream = await renderToReadableStream(page, { signal: controller.signal, onError: () => {} })
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let html = ""
  while (!html.includes("Nothing yet")) {
    const chunk = await reader.read()
    if (chunk.done) break
    html += decoder.decode(chunk.value, { stream: true })
  }
  controller.abort()
  expect(html).toContain("What to do next.")
  expect(html).toContain("Nothing yet")
})
