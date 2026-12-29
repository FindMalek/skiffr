"use client"

import { errorMessage } from "@skiffr/orpc/errors"
import { Alert, AlertDescription, AlertTitle } from "@skiffr/ui/components/alert"
import { Button } from "@skiffr/ui/components/button"
import { useState } from "react"
import { dismissalKey, suggestionText } from "@/lib/answers"
import { plainLabel, SafeText } from "./safe-text"
import { type Suggestion, useRowActions, useSuggestions } from "./use-answers"
import { useDismissed } from "./use-dismissed"

const VISIBLE = 3

function SuggestionRow({
  suggestion,
  busy,
  onDecide,
  onDismiss,
}: {
  suggestion: Suggestion
  busy: boolean
  onDecide: (id: string, decision: "keep" | "reject") => void
  onDismiss: (key: string) => void
}) {
  const { answer, kind, count } = suggestion
  const name = plainLabel(answer.rawLabel)
  return (
    <li className="grid gap-x-6 gap-y-2 px-3 py-2.5 md:grid-cols-[minmax(0,1fr)_auto] md:items-center xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_15rem]">
      <div className="min-w-0">
        <SafeText text={answer.rawLabel} lines={1} className="font-medium" />
        <SafeText text={answer.value} lines={1} max={160} className="text-muted-foreground" />
      </div>
      <p className="text-muted-foreground md:max-xl:col-start-1">{suggestionText(kind, count)}</p>
      <div className="flex flex-wrap items-center gap-2 md:col-start-2 md:row-span-2 md:row-start-1 md:justify-end xl:col-start-3 xl:row-span-1">
        {kind === "keep" && (
          <Button
            size="sm"
            variant="ghost"
            className="text-muted-foreground max-md:order-last"
            disabled={busy}
            aria-label={`Dismiss: ${name}`}
            onClick={() => onDismiss(dismissalKey(suggestion))}
          >
            Dismiss
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          aria-label={`Keep: ${name}`}
          onClick={() => onDecide(answer.id, "keep")}
        >
          Keep
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          aria-label={`Stop filling: ${name}`}
          onClick={() => onDecide(answer.id, "reject")}
        >
          Stop filling
        </Button>
      </div>
    </li>
  )
}

export function SuggestionsPanel() {
  const { data, error, refetch, isFetching } = useSuggestions()
  const { dismissed, dismiss } = useDismissed()
  const rows = useRowActions()
  const [all, setAll] = useState(false)

  const open = (data ?? []).filter((s) => !(s.kind === "keep" && dismissed.has(dismissalKey(s))))
  const shown = all ? open : open.slice(0, VISIBLE)

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load suggestions</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center gap-2">
          {errorMessage(error)}
          <Button size="sm" variant="outline" disabled={isFetching} onClick={() => refetch()}>
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    )
  }
  if (open.length === 0) return null

  return (
    <section aria-labelledby="needs-review" className="min-w-0 overflow-hidden rounded-xl border text-sm">
      <div className="flex min-h-10 items-center justify-between gap-2 border-b bg-muted/50 px-3">
        <h2 id="needs-review" className="font-medium">
          Needs review <span className="font-normal text-muted-foreground tabular-nums">{open.length}</span>
        </h2>
        {open.length > VISIBLE && (
          <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show ${open.length - VISIBLE} more`}
          </Button>
        )}
      </div>
      <ul className="divide-y" aria-label="Suggestions">
        {shown.map((suggestion) => (
          <SuggestionRow
            key={`${suggestion.kind}:${suggestion.answer.id}`}
            suggestion={suggestion}
            busy={rows.pending.has(suggestion.answer.id)}
            onDecide={(id, decision) => (decision === "keep" ? rows.keep(id) : rows.stop(id))}
            onDismiss={dismiss}
          />
        ))}
      </ul>
    </section>
  )
}
