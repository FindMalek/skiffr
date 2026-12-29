import { buttonVariants } from "@skiffr/ui/components/button"
import { cn } from "@skiffr/ui/lib/utils"
import { docsHref, signInHref } from "@/lib/seo"
import { InstallCommand } from "./install-command"
import styles from "./landing.module.css"

export function Closing() {
  const signIn = signInHref()
  return (
    <section aria-labelledby="install" className="relative">
      <div aria-hidden className={cn("pointer-events-none absolute inset-0", styles.grid)} />
      <div className="relative flex flex-col items-center gap-7 px-6 py-24 text-center lg:py-32">
        <h2
          id="install"
          className="max-w-3xl text-balance font-heading font-semibold text-4xl tracking-tight lg:text-6xl/[1.05]"
        >
          Set it up before your next application.
        </h2>
        <p className="max-w-xl text-balance text-lg text-muted-foreground leading-relaxed">
          One command starts the database, the api and the dashboard with Docker. Then add an AI key, load the extension
          and connect it.
        </p>
        <InstallCommand />
        <a href={docsHref("install")} className={cn(buttonVariants({ variant: "link" }))}>
          Read the install guide
        </a>
        {signIn && (
          <p className="max-w-xl text-balance text-muted-foreground text-sm">
            There is also a{" "}
            <a href={signIn} className="text-foreground underline underline-offset-4">
              hosted instance
            </a>{" "}
            to try it on. It is the maintainer&apos;s own server, so what you enter is stored there. For your real
            search, run your own.
          </p>
        )}
      </div>
    </section>
  )
}
