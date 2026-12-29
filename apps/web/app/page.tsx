import { connection } from "next/server"
import { Closing } from "@/components/closing"
import { Hero } from "@/components/hero"
import { JsonLd } from "@/components/json-ld"
import { Learning } from "@/components/learning"
import { PrivacySection } from "@/components/privacy-section"
import { QueueSection } from "@/components/queue-section"
import { SiteFooter } from "@/components/site-footer"
import { SiteHeader } from "@/components/site-header"
import { websiteJsonLd } from "@/lib/seo"

/** Rendered per request: env (urls) comes from the running container, not the build. */
export default async function HomePage() {
  await connection()
  return (
    <div className="flex min-h-dvh flex-col">
      <JsonLd data={websiteJsonLd()} />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-skip focus:bg-background focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to content
      </a>
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 border-x">
        <Hero />
        <Learning />
        <QueueSection />
        <PrivacySection />
        <Closing />
      </main>
      <SiteFooter />
    </div>
  )
}
