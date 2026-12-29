import { useSyncExternalStore } from "react"

const noSubscription = () => () => {}

/** False on the server and while hydrating, so what depends on the browser first renders after both agree. */
export function useMounted(): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  )
}
