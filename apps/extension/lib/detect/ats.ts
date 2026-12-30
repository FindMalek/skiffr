import { type AtsId, matchAts } from "@skiffr/common/utils"

export { type AtsId, matchAts }

const MULTI_TENANT: readonly AtsId[] = ["greenhouse", "lever", "ashby", "workable", "smartrecruiters"]

export function isTrustedFrameUrl(topUrl: string, frameUrl: string): boolean {
  try {
    const top = new URL(topUrl)
    const frame = new URL(frameUrl)
    if (top.origin !== "null" && top.origin === frame.origin) return true
  } catch {
    return false
  }
  return matchAts(frameUrl) !== null
}

export function siteKey(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  const host = parsed.hostname.toLowerCase()
  if (!host) return null
  const ats = matchAts(url)
  const tenant = parsed.pathname.split("/")[1]?.toLowerCase()
  return ats && MULTI_TENANT.includes(ats) && tenant ? `${host}/${tenant}` : host
}

/** Shared hosts where each tenant is a path (not a subdomain) and which `MULTI_TENANT` does not cover: how many path segments name the tenant. */
const PATH_TENANT_SEGMENTS: Readonly<Record<string, number>> = {
  "sites.google.com": 2,
  "www.notion.so": 1,
  "airtable.com": 2,
}

/**
 * Where a next job offer may be shown or answered: the site key, and on a known shared host the tenant's path too,
 * so a page of another tenant on the same host never gets an offer made for this one.
 */
export function offerScope(url: string): string | null {
  const key = siteKey(url)
  if (!key) return null
  const host = new URL(url).hostname.toLowerCase()
  const count = PATH_TENANT_SEGMENTS[host]
  if (!count) return key
  const segments = new URL(url).pathname.toLowerCase().split("/").filter(Boolean).slice(0, count)
  return segments.length > 0 ? `${host}/${segments.join("/")}` : host
}
