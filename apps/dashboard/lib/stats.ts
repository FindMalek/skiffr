import { STATS_DEFAULT_DAYS, STATS_MIN_SAMPLE, STATS_RANGES } from "@skiffr/common/constants"
import type { StatsOverview } from "@skiffr/common/schemas"
import { formatCount, NA } from "./format"

export type StatsDays = (typeof STATS_RANGES)[number]

/** `?days=` is anything the visitor typed, so anything but a listed range is the default. */
export function parseDays(value: string | string[] | undefined): StatsDays {
  const days = Number(Array.isArray(value) ? value[0] : value)
  return STATS_RANGES.find((range) => range === days) ?? STATS_DEFAULT_DAYS
}

/** A share, or null while the group is too small for a share to mean anything. */
export function rate(part: number, whole: number): number | null {
  return whole >= STATS_MIN_SAMPLE ? part / whole : null
}

export const percentText = (value: number | null): string => (value === null ? "n/a" : `${Math.round(value * 100)}%`)

/** "under 1 hour", "5 hours", "1 day 5 h", and whole days from a week on. */
export function hoursText(hours: number | null): string {
  if (hours === null) return NA
  if (hours < 1) return "under 1 hour"
  const total = Math.round(hours)
  if (total < 24) return formatCount(total, "hour")
  if (total >= 7 * 24) return formatCount(Math.round(total / 24), "day")
  const rest = total % 24
  return `${formatCount(Math.floor(total / 24), "day")}${rest ? ` ${rest} h` : ""}`
}

/** `2026-11-10` as "Nov 10", always in UTC: the stats days are UTC days. */
export const dayText = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })

/** One bar per day up to a month, one per week beyond. A week cut off by the range is labelled with the days it holds. */
export function applicationBars(stats: Pick<StatsOverview, "days" | "from" | "to" | "perDay" | "perWeek">) {
  if (stats.days <= 30)
    return {
      bucket: "day",
      points: stats.perDay.map((p) => ({ key: p.day, label: dayText(p.day), value: p.count })),
    }
  return {
    bucket: "week",
    points: stats.perWeek.map(({ week, count }) => {
      const sunday = new Date(Date.parse(`${week}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10)
      const first = week < stats.from ? stats.from : week
      const last = sunday > stats.to ? stats.to : sunday
      return {
        key: week,
        label: first === last ? dayText(first) : `${dayText(first)} to ${dayText(last)}`,
        value: count,
      }
    }),
  }
}

/** The top of a value axis: 1, 2, 5 or 10 times a power of ten, never below 1. */
export function niceMax(max: number): number {
  if (max <= 1) return 1
  const power = 10 ** Math.floor(Math.log10(max))
  const step = [1, 2, 5, 10].find((s) => s * power >= max) ?? 10
  return step * power
}

export const matchText = (key: string): string => (key === "none" ? "No score" : key.replace("-", " to "))

export function hasActivity(stats: StatsOverview): boolean {
  return stats.jobs.queued + stats.jobs.applied + stats.jobs.skipped + stats.stages.applied + stats.autofill.fields > 0
}
