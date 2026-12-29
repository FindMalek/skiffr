import { useSyncExternalStore } from "react"

let open = false
const listeners = new Set<() => void>()

/** Outside the queue page, so the command palette can open the form before that page is on screen. */
export function setAddJobOpen(next: boolean): void {
  open = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useAddJobOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => open,
    () => false,
  )
}
