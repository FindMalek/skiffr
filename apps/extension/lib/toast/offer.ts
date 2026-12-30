import { NEXT_TOAST_MS } from "../fill-config"
import type { JobBrief } from "../messages"
import type { ToastAction, ToastMessage } from "./view"

export type NextOffer = { current: JobBrief | null; next: JobBrief | null }
export const EXPIRED_MESSAGE: ToastMessage = { text: "This offer has expired." }
export const NOTHING_TO_SAVE_MESSAGE: ToastMessage = {
  text: "Nothing new to save. Fill an application on this page first.",
}
export type OfferNote =
  | { kind: "open-failed" }
  | { kind: "save-failed" }
  | { kind: "opened" }
  | { kind: "saved"; answers: number }

/** First strong isolate to pop directional isolate: a title in another script keeps its own order inside the sentence. The worker already turned any such character in a title into a visible code. */
const isolate = (text: string): string => `\u2068${text}\u2069`
const label = (job: JobBrief): string => `${isolate(job.title)} at ${isolate(job.company)}`

function told(note: OfferNote): string {
  if (note.kind === "open-failed") return "Could not open the next job."
  if (note.kind === "save-failed") return "Could not save the application. Try again."
  if (note.kind === "opened") return "Opened in a new tab."
  if (note.answers === 0) return "Application saved. Its answers will be added when they arrive."
  return `Application saved with ${note.answers} ${note.answers === 1 ? "answer" : "answers"}.`
}

/** What the toast says for the parts of the offer that are still open. `note` is how the last choice went. */
export function offerMessage({ current, next }: NextOffer, note?: OfferNote): ToastMessage | null {
  if (!current && !next) return note ? { text: told(note) } : null
  const actions: ToastAction[] = []
  if (current) actions.push("save-application")
  if (next) actions.push("open-next")
  actions.push("not-now", "stop-next")
  const text = [
    note ? told(note) : "",
    current ? `Applied to ${label(current)}?` : "",
    next ? `Next in your queue: ${label(next)}.` : "",
  ]
  return { text: text.filter(Boolean).join(" "), actions, size: "offer", dismissMs: NEXT_TOAST_MS }
}
