import type { FilledField } from "@skiffr/common/schemas"

export const FORMS_PAGE = 20

const SHARED_PATHS = new Set(["embed", "oneclick-ui"])

/** The employer named by a site key: the path on shared hosts, the subdomain on hosts that give each employer one. */
export function employerOf(siteKey: string): string | null {
  const [host = "", tenant] = siteKey.split("/")
  if (tenant) return SHARED_PATHS.has(tenant) ? null : tenant
  return (
    /^([^.]+)\.(?:[^.]+\.)?(?:bamboohr\.com|recruitee\.com|teamtailor\.com|personio\.(?:de|com)|myworkdayjobs\.com|applytojob\.com|peopleforce\.io|factorial\.com)$/.exec(
      host,
    )?.[1] ?? null
  )
}

export const FILLED_FROM: Record<FilledField["source"], string> = {
  profile: "Your profile",
  answer: "Saved answer",
  site: "Your last answers on this site",
  ai: "AI",
}

export function outcomeText({ filledValue, outcome, source }: FilledField): string {
  if (filledValue === "") return "Not filled by skiffr"
  const from = FILLED_FROM[source]
  if (outcome === null) return `${from}. Long answer, the end may be missing`
  return `${from}, ${{ accepted: "not changed", corrected: "changed by you", cleared: "cleared by you" }[outcome]}`
}
