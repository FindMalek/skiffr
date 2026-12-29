/**
 * Who can see each section's values. The claim must match the code: `packages/ai/src/shared-keys.ts` is the allowlist of
 * values a model provider can see, and `apps/docs/content/docs/privacy.mdx` lists it. Change them together.
 */
export const SEEN_BY = {
  identity: "Your AI provider may see your first and last name. Email and phone stay on your server.",
  links: "Your AI provider may see these.",
  workAuth: "Your AI provider may see these.",
  salary: "These stay on your server.",
  location: "Your AI provider may see the city and country. The rest stays on your server.",
} as const

/** Only what the label does not say already. */
export const HELP = {
  otherLinks: "Such as a blog or a design profile. Up to 10.",
  countries: "Separate them with commas, or with semicolons if a name has a comma.",
  sponsorship: "Not specified leaves the question empty.",
  visaStatus: 'Such as "Citizen" or "Work visa".',
  salaryMin: "The lowest pay you would take, in whole numbers.",
  salaryMax: "The top of your range, in whole numbers.",
  relocate: "Not specified leaves the question empty.",
  extras: `Anything else a form asks that the fields above do not cover. Labels ignore case and punctuation. Every label is shown to your AI provider when a field needs mapping. A value is shown only for these labels: preferred name, headline, summary, experience, years of experience, skills, languages, notice period, availability, linkedin, github, portfolio, website.`,
} as const

export const NEVER_FILLED: readonly { title: string; detail: string }[] = [
  {
    title: "Passwords and codes",
    detail: "Password, one-time code and security answer fields. Hidden and file inputs.",
  },
  { title: "Card and bank details", detail: "Card numbers, IBAN, account and routing numbers." },
  { title: "Government and tax ids", detail: "Social security, passport, national id and tax numbers." },
  { title: "Date of birth", detail: "Date of birth and birthday questions." },
  {
    title: "Equal opportunity questions",
    detail: "Gender, race, ethnicity, disability, veteran status and other protected categories.",
  },
  { title: "Pronouns", detail: "Never filled, even if one was saved earlier." },
  { title: "Consent and signatures", detail: "Terms, privacy and marketing consent, certifications and signatures." },
  {
    title: "Current and previous pay",
    detail:
      "Questions about current, previous, last or most recent pay (salary, pay, compensation, wage or package) and salary history. Expected and desired salary are still filled. Rare phrasings can still slip through to the model's check.",
  },
]
