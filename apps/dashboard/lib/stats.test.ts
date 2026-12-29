import { expect, test } from "bun:test"
import { applicationBars, hoursText, niceMax, parseDays, rate } from "./stats"

test("only the listed ranges are used, anything else is 30 days", () => {
  expect([parseDays("7"), parseDays(["90", "7"]), parseDays("8"), parseDays(undefined), parseDays("1e1")]).toEqual([
    7, 90, 30, 30, 30,
  ])
})

test("a rate needs enough applications, and the axis tops out on a round number", () => {
  expect(rate(2, 4)).toBeNull()
  expect(rate(2, 5)).toBe(0.4)
  expect([niceMax(0), niceMax(3), niceMax(11), niceMax(70), niceMax(500)]).toEqual([1, 5, 20, 100, 500])
  expect([0.4, 1.2, 12, 23.8, 29.1, 72, 220].map(hoursText)).toEqual([
    "under 1 hour",
    "1 hour",
    "12 hours",
    "1 day",
    "1 day 5 h",
    "3 days",
    "9 days",
  ])
})

test("bars are days up to 30 days, then weeks labelled with only the days in range", () => {
  const stats = {
    from: "2026-11-05",
    to: "2026-11-16",
    perDay: [{ day: "2026-11-05", count: 2 }],
    perWeek: [
      { week: "2026-11-02", count: 2 },
      { week: "2026-11-09", count: 1 },
      { week: "2026-11-16", count: 3 },
    ],
  }
  expect(applicationBars({ ...stats, days: 30 }).points.map((p) => p.label)).toEqual(["Nov 5"])
  expect(applicationBars({ ...stats, days: 90 }).points.map((p) => p.label)).toEqual([
    "Nov 5 to Nov 8",
    "Nov 9 to Nov 15",
    "Nov 16",
  ])
})
