import { nextEnv } from "@skiffr/env/next"

const PRIVACY_FALLBACK = "https://github.com/FindMalek/skiffr/blob/main/apps/docs/content/docs/privacy.mdx"

const POINTS = [
  { title: "You press submit", detail: "skiffr fills the form and stops. You check it and send it yourself." },
  { title: "Nothing made up", detail: "A profile field you leave empty stays empty on the form." },
  { title: "It learns from you", detail: "When you correct an answer, skiffr can use yours on the next form." },
]

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const { WEB_URL, DOCS_URL } = nextEnv()
  const link =
    "inline-flex min-h-6 items-center underline underline-offset-4 hover:text-foreground pointer-coarse:min-h-11"
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr_auto] bg-sidebar lg:grid-cols-2 lg:grid-rows-[1fr_auto]">
      <header className="flex flex-col gap-8 px-4 py-6 md:px-6 lg:justify-between lg:p-10">
        <p className="flex items-center gap-2 font-heading font-semibold text-lg">
          <span
            aria-hidden="true"
            className="grid size-6 place-items-center bg-primary text-primary-foreground text-sm"
          >
            s
          </span>
          skiffr
        </p>
        <div className="flex max-w-md flex-col gap-8">
          <p className="text-pretty font-heading font-semibold text-xl tracking-tight lg:text-3xl">
            Fills job applications from your own data.
          </p>
          <ul className="hidden flex-col gap-5 lg:flex">
            {POINTS.map((point) => (
              <li key={point.title} className="flex flex-col gap-1 text-sm">
                <span className="font-medium">{point.title}</span>
                <span className="text-muted-foreground">{point.detail}</span>
              </li>
            ))}
          </ul>
        </div>
        <div aria-hidden="true" className="hidden lg:block" />
      </header>
      <main
        id="main"
        className="flex flex-col px-4 lg:row-span-2 lg:my-2 lg:mr-2 lg:items-center lg:justify-center lg:rounded-xl lg:border lg:bg-background lg:py-10"
      >
        <div className="mx-auto w-full max-w-sm">
          <noscript>
            <p className="mb-4 rounded-lg border p-3 text-sm">These forms need JavaScript. Turn it on to continue.</p>
          </noscript>
          {children}
        </div>
      </main>
      <footer className="flex gap-4 px-4 py-6 text-muted-foreground text-xs md:px-6 lg:col-start-1 lg:row-start-2 lg:px-10">
        <a href={WEB_URL} className={link}>
          Website
        </a>
        <a href={DOCS_URL ? `${DOCS_URL}/docs/privacy` : PRIVACY_FALLBACK} className={link}>
          Privacy
        </a>
      </footer>
    </div>
  )
}
