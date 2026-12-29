import { Button } from "@skiffr/ui/components/button"
import { cn } from "@skiffr/ui/lib/utils"
import { docsHref, repoUrl } from "@/lib/seo"
import { FillDemo } from "./fill-demo"
import styles from "./landing.module.css"

const TUNED = ["Greenhouse", "Lever", "Ashby", "Workable"]

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="relative border-b">
      <div aria-hidden className={cn("pointer-events-none absolute inset-x-0 top-0 h-160", styles.grid)} />
      <div className="relative flex flex-col items-center gap-7 px-6 pt-16 pb-12 text-center lg:pt-20">
        <h1
          id="hero-title"
          className="max-w-4xl text-balance font-heading font-semibold text-4xl tracking-tight sm:text-6xl lg:text-7xl"
        >
          Stop retyping your CV into every job form.
        </h1>
        <p className="max-w-xl text-balance text-lg text-muted-foreground leading-relaxed">
          skiffr is a Chrome extension that fills applications from your own profile, learns from what you fix, and
          leaves the submit button to you.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Button size="lg" className="px-6" render={<a href={docsHref("install")} />} nativeButton={false}>
            Install skiffr
          </Button>
          <Button size="lg" variant="outline" className="px-6" render={<a href={repoUrl()} />} nativeButton={false}>
            View the source
          </Button>
        </div>
      </div>
      <div className="relative px-4 pb-16 lg:px-12">
        <FillDemo />
      </div>
      <div className="grid border-t text-sm sm:grid-cols-[1.4fr_repeat(4,1fr)]">
        <p className="px-6 py-5 text-muted-foreground lg:px-12">Tuned for these, and tries any other form</p>
        {TUNED.map((name) => (
          <p key={name} className="grid place-items-center border-l px-4 py-5 font-medium text-base max-sm:border-t">
            {name}
          </p>
        ))}
      </div>
    </section>
  )
}
