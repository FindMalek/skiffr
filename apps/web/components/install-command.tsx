"use client"

import { CheckIcon, CopyIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { SITE } from "@/lib/site"

export function InstallCommand() {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = () =>
    navigator.clipboard.writeText(SITE.install).then(
      () => setCopied(true),
      () => setCopied(false),
    )
  return (
    <div className="flex w-full min-w-0 max-w-3xl items-stretch border bg-background text-left">
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap px-4 py-3 font-mono text-sm">
        {SITE.install}
      </code>
      <button
        type="button"
        onClick={copy}
        aria-label="Copy the install command"
        className="grid w-12 shrink-0 cursor-pointer place-items-center border-l transition-colors hover:bg-muted"
      >
        {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
      </button>
      <span role="status" className="sr-only">
        {copied ? "Copied" : ""}
      </span>
    </div>
  )
}
