"use client"

import { cn } from "@skiffr/ui/lib/utils"
import { RotateCcwIcon } from "lucide-react"
import { useState } from "react"
import styles from "./landing.module.css"

type DemoField = { label: string; value: string; at: number; check?: boolean; wide?: boolean }

const FIELDS: DemoField[] = [
  { label: "First name", value: "Jordan", at: 2.6 },
  { label: "Last name", value: "Ellis", at: 2.8 },
  { label: "Email", value: "jordan@ellis.dev", at: 3 },
  { label: "Phone", value: "+1 303 555 0142", at: 3.2 },
  { label: "Are you open to working from Denver two days a week?", value: "Yes", at: 3.5, check: true, wide: true },
]

const TOAST =
  "absolute right-5 bottom-5 w-72 rounded-lg border bg-popover p-4 text-popover-foreground text-sm shadow-lg"

/** A drawing of the extension on an application form, with the toast's own words. Decorative: the caption says it in text. */
export function FillDemo() {
  const [run, setRun] = useState(0)
  return (
    <figure className="flex flex-col">
      <div className="border bg-card text-left">
        <div className="flex h-10 items-center justify-between border-b px-4 text-muted-foreground text-xs">
          <span>Senior Frontend Engineer, Inkwell Media</span>
          <button
            type="button"
            onClick={() => setRun((n) => n + 1)}
            className="flex cursor-pointer items-center gap-1.5 hover:text-foreground"
          >
            <RotateCcwIcon className="size-3.5" />
            Play again
          </button>
        </div>
        <div key={run} aria-hidden className="relative px-6 pt-8 pb-32 sm:px-12 sm:pb-10 lg:px-20">
          <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
            {FIELDS.map((field) => (
              <div key={field.label} className={cn("flex flex-col gap-2 text-sm", field.wide && "sm:col-span-2")}>
                <span>{field.label}</span>
                <span
                  style={{ "--at": `${field.at}s` } as React.CSSProperties}
                  className={cn(
                    "flex h-10 items-center border border-input bg-background px-3",
                    field.check && styles.check,
                  )}
                >
                  <span className={styles.type}>{field.value}</span>
                </span>
              </div>
            ))}
          </div>
          <span className="mt-8 inline-flex h-10 items-center border border-input px-5 text-muted-foreground text-sm">
            Submit application
          </span>
          <div className={cn(TOAST, styles.ask)}>
            <p className="font-medium">Autofill this application?</p>
            <p className="mt-3 flex gap-2">
              <span className={cn("rounded-md bg-primary px-3 py-1.5 text-primary-foreground", styles.press)}>Yes</span>
              <span className="rounded-md border px-3 py-1.5">No</span>
            </p>
          </div>
          <div className={cn(TOAST, styles.result)}>
            <p>Filled 5 fields. 1 outlined in amber for you to check.</p>
          </div>
        </div>
      </div>
      <figcaption className="sr-only">
        skiffr asks before it fills a form, fills five fields, outlines the one it is unsure about in amber and leaves
        the submit button alone.
      </figcaption>
    </figure>
  )
}
