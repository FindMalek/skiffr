"use client"

import { cn } from "@skiffr/ui/lib/utils"
import { useEffect, useState } from "react"

const SECTIONS = [
  { id: "identity", label: "Identity and contact" },
  { id: "links", label: "Links" },
  { id: "work-authorization", label: "Work authorization" },
  { id: "salary", label: "Salary" },
  { id: "location", label: "Location" },
  { id: "extra-fields", label: "Extra fields" },
  { id: "never-filled", label: "Never filled" },
] as const

export type ProfileSectionId = (typeof SECTIONS)[number]["id"]

/** The section that crosses a line a quarter down the window. At the bottom it is the last one, which may never reach it. */
function useCurrentSection(): ProfileSectionId {
  const [current, setCurrent] = useState<ProfileSectionId>("identity")
  useEffect(() => {
    const last: ProfileSectionId = "never-filled"
    const atBottom = () =>
      window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
    const onScroll = () => {
      if (atBottom()) setCurrent(last)
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    const observer = new IntersectionObserver(
      (entries) => {
        if (atBottom()) return
        const entry = entries.find((item) => item.isIntersecting)
        if (entry) setCurrent(entry.target.id as ProfileSectionId)
      },
      { rootMargin: "-25% 0px -75% 0px" },
    )
    for (const { id } of SECTIONS) {
      const element = document.getElementById(id)
      if (element) observer.observe(element)
    }
    return () => {
      window.removeEventListener("scroll", onScroll)
      observer.disconnect()
    }
  }, [])
  return current
}

export function SectionNav() {
  const current = useCurrentSection()
  return (
    <nav aria-label="Profile sections" className="@3xl:sticky @3xl:top-20 @3xl:w-44 @3xl:shrink-0 @3xl:self-start">
      <p className="mb-2 font-medium text-muted-foreground text-xs">On this page</p>
      <ul className="flex flex-wrap gap-x-4 @3xl:flex-col @3xl:border-l">
        {SECTIONS.map((section) => {
          const active = section.id === current
          return (
            <li key={section.id}>
              <a
                href={`#${section.id}`}
                aria-current={active ? "location" : undefined}
                className={cn(
                  "flex min-h-8 items-center text-sm hover:text-foreground coarse:min-h-11 @3xl:-ml-px @3xl:border-transparent @3xl:border-l @3xl:pl-4",
                  active ? "font-medium text-foreground @3xl:border-foreground" : "text-muted-foreground",
                )}
              >
                {section.label}
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
