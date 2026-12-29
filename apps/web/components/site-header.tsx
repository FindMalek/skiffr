import { docsHref, repoUrl, signInHref } from "@/lib/seo"
import { SITE } from "@/lib/site"
import { ThemeToggle } from "./theme-toggle"

const CELL = "flex h-full items-center border-l px-5 transition-colors hover:bg-muted max-sm:px-2"

function Mark() {
  return (
    <span
      aria-hidden
      className="grid size-5 place-items-center bg-primary font-heading font-semibold text-primary-foreground text-xs"
    >
      s
    </span>
  )
}

export function SiteHeader() {
  const signIn = signInHref()
  return (
    <header className="sticky top-0 z-bar border-b bg-background">
      <nav
        aria-label="Main"
        className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between border-x text-sm"
      >
        <a
          href="/"
          className="flex h-full items-center gap-2.5 px-6 font-heading font-semibold text-base max-sm:px-4 lg:px-12"
        >
          <Mark />
          {SITE.name}
        </a>
        <span className="flex h-full items-center">
          <a href={docsHref()} className={CELL}>
            Docs
          </a>
          <a href={repoUrl()} className={CELL}>
            GitHub
          </a>
          {signIn && (
            <a href={signIn} className={CELL}>
              Sign in
            </a>
          )}
          <span className="flex h-full items-center border-l px-1 sm:px-3">
            <ThemeToggle />
          </span>
        </span>
      </nav>
    </header>
  )
}
