import { STATS_MIN_SAMPLE } from "@skiffr/common/constants"
import type { StatsGroup, StatsOverview } from "@skiffr/common/schemas"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@skiffr/ui/components/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@skiffr/ui/components/table"
import { cn } from "@skiffr/ui/lib/utils"
import { SafeText } from "@/components/queue/job-text"
import { formatCount } from "@/lib/format"
import { sourceLabel } from "@/lib/queue"
import { applicationBars, dayText, hoursText, matchText, percentText, rate } from "@/lib/stats"
import { ColumnChart, HBars, Legend, type Part, SegmentedBar, StackedRows, TableView } from "./charts"

const JOB_PARTS = {
  applied: { label: "Applied", color: "var(--viz-1)" },
  queued: { label: "Still queued", color: "var(--viz-2)" },
  skipped: { label: "Skipped", color: "var(--viz-3)" },
}

const FILL_PARTS = {
  accepted: { label: "Left as filled", color: "var(--viz-1)" },
  corrected: { label: "Corrected", color: "var(--viz-2)" },
  cleared: { label: "Cleared", color: "var(--viz-3)" },
}

const FILL_SOURCES: Record<string, string> = {
  profile: "Your profile",
  answer: "Saved answers",
  ai: "AI drafts",
  site: "Saved for that site",
}

const ORDINAL = ["var(--viz-o1)", "var(--viz-o2)", "var(--viz-o3)", "var(--viz-o4)"]

function Section({
  title,
  as = "h2",
  figure,
  description,
  className,
  children,
}: {
  title: string
  as?: "h2" | "h3"
  figure?: string
  description: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <Card size="sm" className={className}>
      <CardHeader>
        <CardTitle as={as}>{title}</CardTitle>
        {figure && <p className="font-heading font-semibold text-3xl tracking-tight">{figure}</p>}
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-1 flex-col gap-4">{children}</CardContent>
    </Card>
  )
}

function Breakdown({
  title,
  description,
  keyHeader,
  rows,
  name,
}: {
  title: string
  description: string
  keyHeader: string
  rows: StatsGroup[]
  name: (key: string) => React.ReactNode
}) {
  return (
    <Section title={title} as="h3" description={description}>
      {rows.every((row) => row.applied === 0) ? (
        <p className="text-muted-foreground text-sm">No applications in this range.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="md:px-2">{keyHeader}</TableHead>
              <TableHead className="px-1.5 md:px-1.5 text-right text-xs sm:text-sm">Applied</TableHead>
              <TableHead className="px-1.5 md:px-1.5 text-right text-xs sm:text-sm">Replied</TableHead>
              <TableHead className="px-1.5 md:px-1.5 text-right text-xs sm:text-sm">Interview</TableHead>
              <TableHead className="px-1.5 md:px-1.5 text-right text-xs sm:text-sm">Offer</TableHead>
              <TableHead className="hidden px-1.5 md:px-1.5 text-right sm:table-cell">Reply %</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows
              .filter((row) => row.applied > 0)
              .map((row) => (
                <TableRow key={row.key}>
                  <TableCell className="w-full whitespace-normal md:px-2">{name(row.key)}</TableCell>
                  <TableCell className="px-1.5 md:px-1.5 text-right tabular-nums">{row.applied}</TableCell>
                  <TableCell className="px-1.5 md:px-1.5 text-right tabular-nums">{row.responded}</TableCell>
                  <TableCell className="px-1.5 md:px-1.5 text-right tabular-nums">{row.interview}</TableCell>
                  <TableCell className="px-1.5 md:px-1.5 text-right tabular-nums">{row.offer}</TableCell>
                  <TableCell className="hidden px-1.5 md:px-1.5 text-right tabular-nums sm:table-cell">
                    {percentText(rate(row.responded, row.applied))}
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
      )}
    </Section>
  )
}

export function StatsView({ stats }: { stats: StatsOverview }) {
  const { stages, jobs, timeToApply, autofill } = stats
  const replyRate = rate(stages.responded, stages.applied)
  const acceptRate = rate(autofill.accepted, autofill.fields)
  const bars = applicationBars(stats)
  const jobRows = (["applied", "queued", "skipped"] as const).map((key) => ({
    key,
    name: JOB_PARTS[key].label,
    value: jobs[key],
  }))
  const jobTotal = jobs.applied + jobs.queued + jobs.skipped
  const fillParts: Part[] = (["accepted", "corrected", "cleared"] as const).map((key) => ({
    key,
    value: autofill[key],
    ...FILL_PARTS[key],
  }))
  const sourceKeys = [JOB_PARTS.applied, JOB_PARTS.queued, JOB_PARTS.skipped]
  const sourceRows = [
    ...stats.bySource.map((row) => ({
      key: `s:${row.source}`,
      name: <SafeText value={sourceLabel(row.source)} max={40} />,
      counts: [row.applied, row.queued, row.skipped],
    })),
    ...(stats.otherSources
      ? [
          {
            key: "other",
            name: <span className="text-muted-foreground">Other sources</span>,
            counts: [stats.otherSources.applied, stats.otherSources.queued, stats.otherSources.skipped],
          },
        ]
      : []),
  ]
  const stageRows = [
    ["Applied", stages.applied],
    ["Replied", stages.responded],
    ["Interview", stages.interview],
    ["Offer", stages.offer],
  ] as const

  return (
    <div className="viz grid min-w-0 gap-4 p-4 md:p-6">
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Section
          title="Autofill accuracy"
          figure={percentText(acceptRate)}
          description={
            acceptRate === null
              ? `Shown once skiffr has filled ${STATS_MIN_SAMPLE} fields.`
              : `You kept ${autofill.accepted} of the ${formatCount(autofill.fields, "field")} skiffr filled.`
          }
        >
          {autofill.fields === 0 ? (
            <p className="text-muted-foreground text-sm">No filled fields were recorded in this range.</p>
          ) : (
            <>
              <SegmentedBar label="Filled fields" parts={fillParts} />
              <Legend parts={fillParts} />
              <HBars
                label="Share left as filled, by where the value came from"
                color="var(--viz-seq)"
                max={1}
                rows={autofill.bySource.map((row) => {
                  const share = rate(row.accepted, row.fields)
                  return {
                    key: row.source,
                    name: FILL_SOURCES[row.source] ?? row.source,
                    value: row.accepted / row.fields,
                    text: share === null ? `${row.accepted} of ${row.fields}` : percentText(share),
                  }
                })}
              />
              <TableView
                caption="Filled fields by source and outcome"
                head={["Filled from", "Fields", "Left as filled", "Corrected", "Cleared"]}
                rows={autofill.bySource.map((row) => [
                  FILL_SOURCES[row.source] ?? row.source,
                  row.fields,
                  row.accepted,
                  row.corrected,
                  row.cleared,
                ])}
              />
            </>
          )}
        </Section>
        <Section
          title="Applications"
          figure={String(stages.applied)}
          description={`Sent per ${bars.bucket}, ${dayText(stats.from)} to ${dayText(stats.to)}.`}
        >
          <ColumnChart
            label={`Applications per ${bars.bucket}`}
            unit="applications"
            points={bars.points}
            firstLabel={dayText(stats.from)}
            lastLabel={dayText(stats.to)}
          />
        </Section>
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-3">
        <Section
          title="Reply rate"
          figure={percentText(replyRate)}
          description={
            replyRate === null
              ? `Shown from ${STATS_MIN_SAMPLE} applications.`
              : `${stages.responded} of ${stages.applied} heard back, rejections included.`
          }
        >
          {stages.applied === 0 ? (
            <p className="text-muted-foreground text-sm">No applications in this range.</p>
          ) : (
            <HBars
              label="Applications by stage"
              color="var(--viz-o3)"
              max={stages.applied}
              rows={stageRows.map(([name, value], i) => ({
                key: name,
                name,
                value,
                color: ORDINAL[i],
                text:
                  rate(value, stages.applied) === null
                    ? String(value)
                    : `${value} · ${percentText(rate(value, stages.applied))}`,
              }))}
            />
          )}
        </Section>
        <Section
          title="Time to apply"
          figure={hoursText(timeToApply.medianHours)}
          description="Median wait from queued to applied."
        >
          {timeToApply.count === 0 ? (
            <p className="text-muted-foreground text-sm">No applications in this range.</p>
          ) : (
            <HBars
              label="Applications by time in the queue"
              color="var(--viz-seq)"
              rows={timeToApply.buckets.map((bucket) => ({ key: bucket.key, name: bucket.key, value: bucket.count }))}
            />
          )}
        </Section>
        <Section
          title="Jobs added to the queue"
          figure={String(jobTotal)}
          description={`Last ${stats.days} days, by where they are now.`}
        >
          {jobTotal === 0 ? (
            <p className="text-muted-foreground text-sm">No jobs were queued in this range.</p>
          ) : (
            <>
              <HBars label="Jobs queued by status" color="var(--viz-seq)" rows={jobRows} />
              <TableView
                caption="Jobs queued by status"
                head={["Status", "Jobs"]}
                rows={jobRows.map((row) => [row.name, row.value])}
              />
            </>
          )}
        </Section>
      </div>

      <div className="mt-4 flex flex-col gap-1">
        <h2 className="font-heading font-semibold text-lg">Breakdown</h2>
        <p className="text-muted-foreground text-sm">
          Reply % shows once a row has {STATS_MIN_SAMPLE} applications, fewer would only be noise.
        </p>
      </div>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
        <div className="grid min-w-0 gap-4">
          <Section title="By source" as="h3" description="Where the jobs you queued came from, and where they are now.">
            {sourceRows.length === 0 ? (
              <p className="text-muted-foreground text-sm">No jobs were queued in this range.</p>
            ) : (
              <>
                <Legend parts={sourceKeys.map((key) => ({ key: key.label, ...key }))} />
                <StackedRows label="Jobs by source" rows={sourceRows} keys={sourceKeys} />
              </>
            )}
          </Section>
          <Breakdown
            title="By application system"
            description="The site that hosted the form, such as Greenhouse or Lever."
            keyHeader="System"
            rows={stats.byAts}
            name={(key) => <SafeText value={key} max={40} />}
          />
        </div>
        <div className="grid min-w-0 gap-4">
          <Breakdown
            title="By match score"
            description="The match score recorded with the application."
            keyHeader="Score"
            rows={stats.byMatch}
            name={matchText}
          />
          <Breakdown
            title="By role"
            description="Your most applied job titles, capitalisation ignored."
            keyHeader="Role"
            rows={stats.byRole}
            name={(key) => <SafeText value={key} max={60} />}
          />
        </div>
      </div>
      <p className="text-muted-foreground text-xs">Days run midnight to midnight UTC, and weeks start on Monday.</p>
    </div>
  )
}

export function StatsSkeleton() {
  const block = "animate-pulse rounded-xl bg-muted motion-reduce:animate-none"
  return (
    <div aria-hidden="true" className="grid gap-4 p-4 md:p-6">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className={cn(block, "h-88")} />
        <div className={cn(block, "h-88")} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className={cn(block, "h-60")} />
        <div className={cn(block, "h-60")} />
        <div className={cn(block, "h-60")} />
      </div>
    </div>
  )
}
