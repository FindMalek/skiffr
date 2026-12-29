import { ChevronRightIcon } from "lucide-react"
import type { ReactNode } from "react"

/** A closed-by-default block for background reading ("What skiffr does with ..."), so it does not compete with the controls. */
export function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group rounded-xl border text-sm">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-4 font-medium hover:bg-muted md:px-6 [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
        />
        {title}
      </summary>
      <div className="flex flex-col gap-4 px-4 pt-2 pb-4 md:px-6 md:pb-6">{children}</div>
    </details>
  )
}
