import { cn } from "@skiffr/ui/lib/utils"

/** One full-width row of the framed column. */
export function Row({ className, ...props }: React.ComponentProps<"section">) {
  return <section className={cn("border-b", className)} {...props} />
}

export function RowIntro({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4 px-6 py-16 lg:px-12 lg:py-20">
      <h2 id={id} className="max-w-3xl text-balance font-heading font-semibold text-3xl tracking-tight lg:text-5xl">
        {title}
      </h2>
      <p className="max-w-xl text-base text-muted-foreground leading-relaxed lg:text-lg">{children}</p>
    </div>
  )
}
