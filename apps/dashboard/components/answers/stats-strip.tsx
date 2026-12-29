"use client"

import { errorMessage } from "@skiffr/orpc/errors"
import { Button } from "@skiffr/ui/components/button"
import { Time } from "@/components/time"
import { percent, trendSentence } from "@/lib/answers"
import { useStats } from "./use-answers"

export function StatsStrip() {
  const stats = useStats()
  const points = stats.data?.applications ?? []

  if (stats.error) {
    return (
      <p role="alert" className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
        Could not load how often you edit. {errorMessage(stats.error)}
        <Button size="sm" variant="outline" disabled={stats.isFetching} onClick={() => stats.refetch()}>
          Try again
        </Button>
      </p>
    )
  }
  if (points.length === 0) return null

  return (
    <section aria-label="How often you edit" className="flex flex-col gap-2 border-t pt-4 text-sm">
      <p>{trendSentence(points)}</p>
      <details>
        <summary className="w-fit cursor-pointer text-muted-foreground hover:text-foreground">Form by form</summary>
        <ol
          className="mt-2 flex max-w-xs flex-col gap-1"
          aria-label="Share of filled fields you edited, oldest form first"
        >
          {points.map((point) => (
            <li key={point.applicationId} className="flex justify-between gap-4">
              <Time value={point.appliedAt} mode="absolute" time={false} className="text-muted-foreground" />
              <span className="tabular-nums">{percent(point.correctionsPerField)}</span>
            </li>
          ))}
        </ol>
      </details>
    </section>
  )
}
