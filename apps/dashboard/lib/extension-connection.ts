import { EXTENSION_STALE_HOURS } from "@skiffr/common/constants"
import type { ApiToken } from "@skiffr/common/schemas"

export type TokenState = "Active" | "Revoked" | "Expired"

export function tokenState(token: ApiToken, now: Date): TokenState {
  if (token.revokedAt) return "Revoked"
  return token.expiresAt && token.expiresAt <= now ? "Expired" : "Active"
}

export type Connection =
  | { state: "never" | "expired" }
  /** `unproven`: an active token was used, but by a client that never said it is the extension (a script, say). */
  | { state: "connected" | "stale" | "unproven"; token: ApiToken; at: Date }

/** What the tokens prove, by the same rule as `extension.status` in the api: a check-in from the extension on an active token. */
export function connectionOf(tokens: readonly ApiToken[], now: Date): Connection {
  const used = tokens
    .flatMap((token) =>
      token.lastUsedAt && tokenState(token, now) === "Active" ? [{ token, at: token.lastUsedAt }] : [],
    )
    .sort((a, b) => b.at.getTime() - a.at.getTime())
  const seen = used.find(({ token }) => token.client?.startsWith("extension-"))
  if (seen) {
    const stale = now.getTime() - seen.at.getTime() > EXTENSION_STALE_HOURS * 60 * 60 * 1000
    return { state: stale ? "stale" : "connected", ...seen }
  }
  if (used[0]) return { state: "unproven", ...used[0] }
  const live = tokens.some((token) => tokenState(token, now) === "Active")
  const expired = tokens.some((token) => token.lastUsedAt && tokenState(token, now) === "Expired")
  return { state: expired && !live ? "expired" : "never" }
}
