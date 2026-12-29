"use client"

import type { Job } from "@skiffr/common/schemas"
import { Badge } from "@skiffr/ui/components/badge"
import { Button, buttonVariants } from "@skiffr/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@skiffr/ui/components/dropdown-menu"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@skiffr/ui/components/table"
import { cn } from "@skiffr/ui/lib/utils"
import {
  BanIcon,
  CheckCheckIcon,
  CheckIcon,
  ClockIcon,
  EllipsisIcon,
  FileUserIcon,
  RotateCcwIcon,
  SkipForwardIcon,
  Trash2Icon,
} from "lucide-react"
import { memo, useRef } from "react"
import { RelativeTime } from "@/components/time"
import { type JobStatus, jobName, STATUS_LABEL, type StatusFilter, sourceLabel } from "@/lib/queue"
import { JobHost, JobLink, SafeText } from "./job-text"

export type RowAction = "skip" | "restore" | "applied" | "remove" | "tailor"
export type OnAction = (action: RowAction, job: Job, from?: HTMLElement | null) => void

const STATUS_ICON: Record<JobStatus, typeof ClockIcon> = {
  queued: ClockIcon,
  applied: CheckCheckIcon,
  skipped: BanIcon,
}

/** Status is the word and an icon, never color alone. The common state (queued) is quiet text; applied and skipped are the badges. */
export function StatusBadge({ status }: { status: JobStatus }) {
  const Icon = STATUS_ICON[status]
  if (status === "queued") {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap text-muted-foreground">
        <Icon aria-hidden="true" className="size-3" />
        {STATUS_LABEL[status]}
      </span>
    )
  }
  return (
    <Badge variant={status === "applied" ? "secondary" : "outline"}>
      <Icon aria-hidden="true" />
      {STATUS_LABEL[status]}
    </Badge>
  )
}

const ICON_BUTTON = { variant: "ghost", size: "icon-sm" } as const

function RowActions({ job, busy, onAction }: { job: Job; busy: boolean; onAction: OnAction }) {
  const name = jobName(job)
  const more = useRef<HTMLButtonElement>(null)
  return (
    <div className="flex items-center justify-end gap-1">
      <JobLink
        url={job.url}
        label={`Open ${name}`}
        disabled={busy}
        className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
      />
      {job.status !== "applied" && (
        <Button
          {...ICON_BUTTON}
          disabled={busy}
          focusableWhenDisabled
          aria-label={`Mark applied: ${name}`}
          title="Mark applied"
          onClick={() => onAction("applied", job)}
        >
          <CheckIcon />
        </Button>
      )}
      {job.status === "queued" && (
        <Button
          {...ICON_BUTTON}
          disabled={busy}
          focusableWhenDisabled
          aria-label={`Skip: ${name}`}
          title="Skip"
          onClick={() => onAction("skip", job)}
        >
          <SkipForwardIcon />
        </Button>
      )}
      {job.status === "skipped" && (
        <Button
          {...ICON_BUTTON}
          disabled={busy}
          focusableWhenDisabled
          aria-label={`Restore to the queue: ${name}`}
          title="Restore to the queue"
          onClick={() => onAction("restore", job)}
        >
          <RotateCcwIcon />
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={busy}
          ref={more}
          render={<Button {...ICON_BUTTON} focusableWhenDisabled aria-label={`More actions: ${name}`} title="More" />}
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem onClick={() => onAction("tailor", job, more.current)}>
            <FileUserIcon />
            Tailor CV
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => onAction("remove", job, more.current)}>
            <Trash2Icon />
            Remove
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

type RowProps = {
  job: Job
  selected: boolean
  busy: boolean
  /** The view already says the status, so only a row that differs from it shows one. */
  viewStatus: StatusFilter
  onSelect: (id: string, selected: boolean) => void
  onAction: OnAction
}

function Check({ job, selected, busy, onSelect }: Omit<RowProps, "onAction" | "viewStatus">) {
  return (
    <input
      type="checkbox"
      className="size-4 accent-primary"
      checked={selected}
      disabled={busy}
      aria-label={`Select ${jobName(job)}`}
      onChange={(event) => onSelect(job.id, event.target.checked)}
    />
  )
}

/**
 * One row per job: a table from `xl` up, and below it a two line card (title, site and status, with the actions on the
 * first line from `md` up; company, source and time on the second). Native table elements keep an explicit ARIA role
 * so the table semantics survive the card layout.
 */
const JobRow = memo(function JobRow(props: RowProps) {
  const { job, selected, busy } = props
  return (
    <TableRow
      role="row"
      data-state={selected ? "selected" : undefined}
      aria-busy={busy}
      className={`max-xl:flex max-xl:flex-wrap max-xl:items-center max-xl:gap-x-3 max-xl:gap-y-1 max-xl:rounded-lg max-xl:border max-xl:px-3 max-xl:py-2 ${busy ? "opacity-60" : ""}`}
    >
      <TableCell role="cell" className="w-8 max-xl:order-1 max-xl:p-0">
        <Check {...props} />
      </TableCell>
      <TableHead
        role="rowheader"
        scope="row"
        className="h-auto truncate p-2 font-medium max-xl:order-6 max-xl:max-w-48 max-xl:p-0 max-xl:font-normal max-xl:text-muted-foreground"
      >
        <SafeText value={job.company} max={40} hint />
      </TableHead>
      <TableCell role="cell" className="max-xl:order-2 max-xl:min-w-0 max-xl:flex-1 max-xl:p-0 max-xl:font-medium">
        <SafeText
          hint
          value={job.title}
          max={90}
          className="block truncate max-xl:whitespace-normal max-xl:break-words"
        />
        <JobHost url={job.url} className="block truncate text-muted-foreground text-xs" />
      </TableCell>
      <TableCell role="cell" className="max-xl:max-w-40 text-muted-foreground max-xl:order-7 max-xl:p-0">
        <SafeText value={sourceLabel(job.source)} max={24} className="block truncate" />
      </TableCell>
      <TableCell role="cell" className="text-muted-foreground max-xl:order-8 max-xl:p-0">
        <RelativeTime value={job.queuedAt} />
      </TableCell>
      <TableCell role="cell" className="max-xl:order-3 max-xl:p-0">
        {job.status !== props.viewStatus && (
          <span className={props.viewStatus === "all" ? undefined : "xl:sr-only"}>
            <StatusBadge status={job.status} />
          </span>
        )}
      </TableCell>
      <TableCell
        role="cell"
        className="max-md:order-9 max-md:basis-full max-xl:p-0 md:max-xl:order-4 md:max-xl:ml-auto"
      >
        <RowActions job={job} busy={busy} onAction={props.onAction} />
      </TableCell>
      <TableCell
        role="presentation"
        aria-hidden="true"
        className="hidden max-xl:order-5 max-xl:block max-xl:h-0 max-xl:basis-full max-xl:p-0"
      />
    </TableRow>
  )
})

type ListProps = {
  rows: readonly Job[]
  selected: ReadonlySet<string>
  busy: ReadonlySet<string>
  onSelect: (id: string, selected: boolean) => void
  onAction: OnAction
  caption: string
  viewStatus: StatusFilter
  onSelectAll: (all: boolean) => void
}

export function JobList({ rows, selected, busy, onSelect, onAction, caption, viewStatus, onSelectAll }: ListProps) {
  const all = rows.length > 0 && rows.every((row) => selected.has(row.id))
  return (
    <div className="min-w-0 overflow-hidden xl:rounded-xl xl:border" data-view="jobs">
      <Table role="table" className="max-xl:block xl:table-fixed">
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader role="rowgroup" className="max-xl:sr-only">
          <TableRow role="row" className="bg-muted/50 hover:bg-muted/50 [&_th]:text-muted-foreground">
            <TableHead role="columnheader" scope="col" className="w-10">
              <input
                type="checkbox"
                className="size-4 accent-primary max-xl:hidden"
                aria-label="Select all"
                checked={all}
                onChange={() => onSelectAll(!all)}
              />
            </TableHead>
            <TableHead role="columnheader" scope="col" className="w-40">
              Company
            </TableHead>
            <TableHead role="columnheader" scope="col">
              Role and site
            </TableHead>
            <TableHead role="columnheader" scope="col" className="w-36">
              Source
            </TableHead>
            <TableHead role="columnheader" scope="col" className="w-24">
              Queued
            </TableHead>
            <TableHead role="columnheader" scope="col" className={viewStatus === "all" ? "w-32" : "w-4"}>
              <span className={viewStatus === "all" ? undefined : "sr-only"}>Status</span>
            </TableHead>
            <TableHead role="columnheader" scope="col" className="w-52 text-right pointer-coarse:w-64">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody role="rowgroup" className="max-xl:grid max-xl:gap-2">
          {rows.map((job) => (
            <JobRow
              key={job.id}
              job={job}
              selected={selected.has(job.id)}
              busy={busy.has(job.id)}
              viewStatus={viewStatus}
              onSelect={onSelect}
              onAction={onAction}
            />
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
