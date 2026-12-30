import { displayText, matchAts } from "@skiffr/common"
import { siteKey } from "./detect/ats"

export type Posting = { title: string; company: string }

const TEXT_MAX = 200
const HEADINGS_MAX = 5
/** "Apply for", "Job application for", "Application to": what boards put in front of the job. */
const LEAD =
  /^(?:(?:job )?application|apply(?: now)?|applying)(?:\s+(?:for|to)\b|\s*:)(?: the)?(?: (?:position|role)(?: of)?\b)?[:\s]*/i
/** A heading that names the page or a step of the form, not the job. */
const GENERIC =
  /^(?:(?:my|your|the|our|this|an?|personal|basic|contact|additional|voluntary|general|submit|start|complete|begin|continue|finish|review|easy|application|screening)\s+)*(?:careers?|jobs?|job openings?|open (?:positions|roles)|current openings|vacancies|position|role|opportunity|(?:job )?application(?: form)?|apply|information|info|details|disclosures?|experience|education|questions?|resume|cv|resume\/cv|review|submit|sign in|sign up|log in|login|register|create (?:an )?account|home|welcome|join (?:us|(?:the|our) team)|thank(?:s| you)|now|here)(?:\s+(?:at|page|for this (?:job|position|role)|now|here|with us|form))*[.!]?$/i
const AGGREGATORS = /(?:^|\.)(?:linkedin|indeed|glassdoor|wellfound)\.[a-z.]+$/

const tidy = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim().slice(0, TEXT_MAX)
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")
const isJob = (text: string) => text !== "" && !GENERIC.test(text)

/** The company's name in the address of a board: a path segment, the `for` of an embed, or the subdomain. */
function boardSlug(url: URL): string {
  if (!matchAts(url.href)) return ""
  const [host = "", tenant = ""] = (siteKey(url.href) ?? "").split("/")
  if (tenant && tenant !== "embed") return tenant
  const embedded = url.searchParams.get("for")
  if (embedded) return embedded
  const [first = "", ...rest] = host.split(".")
  return rest.length > 1 && !/^(?:www|jobs?|careers?|apply|boards|job-boards)$/.test(first) ? first : ""
}

/** What a company adds to its name in one place and not in another. */
const SUFFIX =
  /^(?:inc|ltd|llc|technolog(?:y|ies)|tech|software|systems|solutions|global|international|holdings|gmbh|corp|corporation|co|company|group|limited|sa|sas|ag|bv|plc|hq|labs?|careers?|jobs?|io|ai|com|\d+)+$/
const SECOND_LEVEL = new Set(["co", "com", "org", "net", "ac", "gov"])
const SEPARATOR = /(\s+(?:[-–—|·•@]|at)\s+)/i

/** The site's own name: `acme` in careers.acme.dev and in careers.acme.co.uk. */
function ownerOf(hostname: string): string {
  const labels = hostname.split(".")
  const at = labels.length > 2 && SECOND_LEVEL.has(labels.at(-2) ?? "") ? -3 : -2
  return labels.at(at) ?? ""
}

const words = (slug: string) =>
  slug
    .split(/[-_+]+|%20/)
    .filter(Boolean)
    .map((word) => word[0]?.toUpperCase() + word.slice(1))
    .join(" ")

/**
 * What the page says it is about, for a prompt the person reads before anything is saved. An empty title means the page
 * names no job (a step of a form): the worker then uses what an earlier step said.
 */
export function readPosting(doc: Document, href: string): Posting {
  const url = new URL(href)
  const slug = boardSlug(url)
  const site = AGGREGATORS.test(url.hostname)
    ? ""
    : tidy(doc.querySelector<HTMLMetaElement>('meta[property="og:site_name"]')?.content)
  const owner = AGGREGATORS.test(url.hostname) || matchAts(href) ? "" : ownerOf(url.hostname)
  const known = [plain(slug), plain(site), plain(owner)].filter((name) => name.length > 1)
  const isCompany = (text: string) => {
    const name = plain(text)
    return known.some(
      (own) =>
        name === own ||
        (name.length > 2 && own.startsWith(name) && SUFFIX.test(own.slice(name.length))) ||
        (name.startsWith(own) && SUFFIX.test(name.slice(own.length))),
    )
  }
  const isNoise = (text: string) => !isJob(text) || AGGREGATORS.test(`${text.toLowerCase()}.com`)

  // odd places hold the separators
  const pieces = tidy(doc.title).replace(LEAD, "").split(SEPARATOR)
  const isLever = /(?:^|\.)lever\.co$/.test(url.hostname)
  const parts = pieces.flatMap((text, i) =>
    i % 2 === 0 && (isLever ? tidy(text) !== "" : !isNoise(tidy(text)))
      ? [{ text: tidy(text), before: pieces[i - 1] ?? "" }]
      : [],
  )
  // Lever always writes "Company - Role"
  const first = parts.length > 1 && isLever ? parts[0] : undefined
  const named = first ?? parts.find((part) => isCompany(part.text))
  const employer = named ?? parts.findLast((part) => /at|@/i.test(part.before))
  const role = parts
    .filter((part) => part !== employer)
    .map((part, i) => (i === 0 ? part.text : `${part.before}${part.text}`))
    .join("")
  const heading = [...doc.querySelectorAll<HTMLElement>("h1")]
    .slice(0, HEADINGS_MAX)
    .filter((el) => el.checkVisibility?.() !== false)
    .map((el) => tidy(el.textContent).replace(LEAD, ""))
    .find((text) => isJob(text) && !isCompany(text))
  const company =
    employer?.text.replace(/\s+(?:careers?|jobs?)$/i, "") ||
    words(slug) ||
    site ||
    url.hostname.replace(/^(?:www|jobs?|careers?|apply)\./, "")
  // a page title that names the company names the role too, and a job description has headings of its own
  const title = heading && (!named || !role || plain(role).includes(plain(heading))) ? heading : role
  return { title: displayText(title, TEXT_MAX), company: displayText(company, TEXT_MAX) }
}
