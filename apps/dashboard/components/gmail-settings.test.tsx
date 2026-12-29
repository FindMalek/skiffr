import { expect, test } from "bun:test"
import type { GmailStatus } from "@skiffr/common/schemas"
import { orpc } from "@skiffr/orpc/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { renderToString } from "react-dom/server"
import { GmailSettings } from "./gmail-settings"

function render(patch: Partial<GmailStatus>): string {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } } })
  client.setQueryData(orpc.gmail.status.queryKey(), {
    configured: true,
    connected: true,
    email: "ana@test.dev",
    status: "needs_reconnect",
    lastSyncAt: null,
    lastError: "auth",
    label: "skiffr/jobs",
    syncEveryMinutes: 15,
    counts: { emails: 2, jobs: 1 },
    ...patch,
  })
  client.setQueryData(orpc.gmail.senders.list.queryKey(), { senders: [], defaults: [], max: 20 })
  client.setQueryData(orpc.gmail.recent.queryKey({ input: {} }), [])
  return renderToString(
    <QueryClientProvider client={client}>
      <GmailSettings notice={null} docsUrl="/docs/gmail" />
    </QueryClientProvider>,
  ).replaceAll("<!-- -->", "")
}

test("a broken connection offers Reconnect instead of Sync now, and neither when the server has no Google sign-in", () => {
  const broken = render({})
  expect(broken).toContain('href="/api/gmail/connect"')
  expect(broken).not.toContain("Sync now")

  const working = render({ status: "active", lastError: null })
  expect(working).toContain("Sync now")
  expect(working).toContain("every 15 minutes")

  const unconfigured = render({ configured: false, syncEveryMinutes: 0 })
  expect(unconfigured).not.toContain("/api/gmail/connect")
  expect(unconfigured).not.toContain("Sync now")
  expect(unconfigured).not.toContain("every 0")
  expect(unconfigured).toContain("not set up on this server")
})
