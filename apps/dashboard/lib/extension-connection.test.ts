import { expect, test } from "bun:test"
import type { ApiToken } from "@skiffr/common/schemas"
import { connectionOf } from "./extension-connection"

const NOW = new Date("2026-12-29T12:00:00Z")
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000)
const token = (patch: Partial<ApiToken>): ApiToken => ({
  id: "t",
  name: "Laptop",
  prefix: "skp_abcd",
  last4: "wxyz",
  createdAt: hoursAgo(500),
  lastUsedAt: null,
  client: "extension-chrome",
  clientVersion: "0.0.1",
  expiresAt: null,
  revokedAt: null,
  ...patch,
})

test("only a recent check-in from the extension on an active token counts as connected", () => {
  const state = (...tokens: ApiToken[]) => connectionOf(tokens, NOW).state
  expect(state()).toBe("never")
  expect(state(token({}))).toBe("never")
  expect(state(token({ lastUsedAt: hoursAgo(1) }))).toBe("connected")
  expect(state(token({ lastUsedAt: hoursAgo(25) }))).toBe("stale")
  expect(state(token({ lastUsedAt: hoursAgo(1), revokedAt: hoursAgo(0) }))).toBe("never")
  expect(state(token({ lastUsedAt: hoursAgo(1), expiresAt: hoursAgo(0) }))).toBe("expired")
  expect(state(token({ lastUsedAt: hoursAgo(1), expiresAt: hoursAgo(0) }), token({}))).toBe("never")
  expect(state(token({ lastUsedAt: hoursAgo(1), client: null }))).toBe("unproven")
  expect(state(token({ lastUsedAt: hoursAgo(1), client: null }), token({ lastUsedAt: hoursAgo(30) }))).toBe("stale")
})
