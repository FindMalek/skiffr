"use client"

import type { Answer } from "@skiffr/common/schemas"
import { errorMessage } from "@skiffr/orpc/errors"
import { Alert, AlertDescription, AlertTitle } from "@skiffr/ui/components/alert"
import { Badge } from "@skiffr/ui/components/badge"
import { Button } from "@skiffr/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@skiffr/ui/components/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@skiffr/ui/components/empty"
import { Input } from "@skiffr/ui/components/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@skiffr/ui/components/select"
import { Skeleton } from "@skiffr/ui/components/skeleton"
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
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EllipsisIcon,
  EyeOffIcon,
  PencilIcon,
  RotateCcwIcon,
  SparklesIcon,
  Trash2Icon,
} from "lucide-react"
import { useRef, useState } from "react"
import { RelativeTime } from "@/components/time"
import {
  countByStatus,
  filterAnswers,
  PAGE_SIZE,
  paginate,
  resultsSentence,
  SORTS,
  SOURCE_TEXT,
  type SortKey,
  STATUS_FILTERS,
  STATUS_MEANING,
  STATUS_TEXT,
  type StatusFilter,
  sortAnswers,
} from "@/lib/answers"
import { DeleteAnswerDialog, EditAnswerDialog } from "./answer-dialogs"
import { plainLabel, SafeText } from "./safe-text"
import { useBank, useRowActions } from "./use-answers"

const STATUS_BADGE = {
  confirmed: { variant: "secondary", icon: CheckIcon },
  rejected: { variant: "destructive", icon: BanIcon },
} as const

/** Learned is the common state, so it is quiet text; the two a person decided are badges. */
function StatusBadge({ status }: { status: Answer["status"] }) {
  if (status === "learned") {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap text-muted-foreground">
        <SparklesIcon aria-hidden="true" className="size-3" />
        {STATUS_TEXT[status]}
      </span>
    )
  }
  const { variant, icon: Icon } = STATUS_BADGE[status]
  return (
    <Badge variant={variant}>
      <Icon aria-hidden="true" />
      {STATUS_TEXT[status]}
    </Badge>
  )
}

interface Actions {
  onEdit: (answer: Answer) => void
  onDelete: (answer: Answer) => void
  onStop: (answer: Answer) => void
  onRestore: (answer: Answer) => void
}

/** Each button asks for one thing: Stop filling and Restore are separate intents, never one toggle that reads the cached status. */
function RowActions({ answer, actions, busy }: { answer: Answer; actions: Actions; busy: boolean }) {
  const name = plainLabel(answer.rawLabel)
  const main =
    answer.status === "rejected"
      ? { text: "Restore", icon: <RotateCcwIcon data-icon="inline-start" />, run: actions.onRestore }
      : { text: "Stop filling", icon: <BanIcon data-icon="inline-start" />, run: actions.onStop }
  return (
    <div className="flex items-center justify-end gap-1">
      <Button
        variant="ghost"
        size="sm"
        disabled={busy}
        focusableWhenDisabled
        aria-label={`${main.text}: ${name}`}
        onClick={() => main.run(answer)}
      >
        {main.icon}
        {main.text}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={busy}
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              focusableWhenDisabled
              aria-label={`More actions: ${name}`}
              title="More"
            />
          }
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem aria-label={`Edit: ${name}`} onClick={() => actions.onEdit(answer)}>
            <PencilIcon />
            Edit
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            aria-label={`Delete: ${name}`}
            onClick={() => actions.onDelete(answer)}
          >
            <Trash2Icon />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

const CELL = "whitespace-normal max-xl:p-0 md:max-xl:px-0"

/** One set of rows: a table from `xl` up, stacked blocks below it. The roles keep the table semantics in both layouts. */
function AnswerRow({
  answer,
  actions,
  busy,
  viewStatus,
}: {
  answer: Answer
  actions: Actions
  busy: boolean
  viewStatus: StatusFilter
}) {
  return (
    <TableRow
      role="row"
      aria-busy={busy}
      className="max-xl:grid max-xl:grid-cols-[minmax(0,1fr)_auto] max-xl:gap-x-3 max-xl:gap-y-1 max-xl:rounded-lg max-xl:border! max-xl:p-3"
    >
      <TableHead role="rowheader" scope="row" className={cn(CELL, "h-auto font-normal xl:px-3 xl:py-2")}>
        <SafeText text={answer.rawLabel} lines={2} className="font-medium" />
        <span className="block text-muted-foreground text-xs">{SOURCE_TEXT[answer.source]}</span>
        {answer.sensitive === true && (
          <span className="mt-0.5 flex items-center gap-1 text-muted-foreground text-xs">
            <EyeOffIcon className="size-3 shrink-0" aria-hidden="true" />
            Not filled any more: sensitive question
          </span>
        )}
      </TableHead>
      <TableCell role="cell" className={cn(CELL, "max-xl:col-span-2 max-xl:row-start-2")}>
        <SafeText
          text={answer.value}
          lines={2}
          max={300}
          className={cn(answer.status === "rejected" && "text-muted-foreground line-through")}
        />
      </TableCell>
      <TableCell role="cell" className={cn(CELL, "max-xl:col-start-2 max-xl:row-start-1 max-xl:justify-self-end")}>
        {answer.status !== viewStatus && <StatusBadge status={answer.status} />}
      </TableCell>
      <TableCell
        role="cell"
        className={cn(CELL, "text-muted-foreground tabular-nums max-xl:row-start-3 max-xl:self-end xl:text-right")}
      >
        <span className="xl:hidden">Used </span>
        {answer.timesUsed}
        <span className="xl:hidden">{answer.timesUsed === 1 ? " time" : " times"}</span>
      </TableCell>
      <TableCell role="cell" className={cn(CELL, "text-muted-foreground tabular-nums max-xl:row-start-4")}>
        {answer.timesCorrected === 0 ? (
          <>
            Never<span className="xl:hidden"> corrected</span>
          </>
        ) : (
          <>
            <span className="xl:hidden">Corrected </span>
            {answer.timesCorrected} {answer.timesCorrected === 1 ? "time" : "times"}
            {answer.lastCorrectedAt && (
              <span className="text-xs xl:block">
                <span className="xl:sr-only">, last </span>
                <RelativeTime value={answer.lastCorrectedAt} />
              </span>
            )}
          </>
        )}
      </TableCell>
      <TableCell
        role="cell"
        className={cn(CELL, "max-xl:col-start-2 max-xl:row-span-2 max-xl:row-start-3 max-xl:self-end")}
      >
        <RowActions answer={answer} actions={actions} busy={busy} />
      </TableCell>
    </TableRow>
  )
}

function AnswersTable({
  rows,
  actions,
  pending,
  viewStatus,
}: {
  rows: Answer[]
  actions: Actions
  pending: ReadonlySet<string>
  viewStatus: StatusFilter
}) {
  return (
    <div className="min-w-0 overflow-hidden xl:rounded-xl xl:border">
      <Table role="table" className="max-xl:block xl:table-fixed">
        <TableCaption className="sr-only">Saved answers</TableCaption>
        <TableHeader role="rowgroup" className="max-xl:sr-only">
          <TableRow role="row" className="bg-muted/50 hover:bg-muted/50 [&_th]:text-muted-foreground">
            <TableHead role="columnheader" scope="col" className="w-7/25">
              Question
            </TableHead>
            <TableHead role="columnheader" scope="col">
              Answer
            </TableHead>
            <TableHead role="columnheader" scope="col" className={viewStatus === "all" ? "w-28" : "w-0"}>
              <span className={viewStatus === "all" ? undefined : "sr-only"}>Status</span>
            </TableHead>
            <TableHead role="columnheader" scope="col" className="w-16 text-right">
              Used
            </TableHead>
            <TableHead role="columnheader" scope="col" className="w-28">
              Corrected
            </TableHead>
            <TableHead role="columnheader" scope="col" className="w-42">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody role="rowgroup" className="max-xl:grid max-xl:gap-2">
          {rows.map((answer) => (
            <AnswerRow
              key={answer.id}
              answer={answer}
              actions={actions}
              busy={pending.has(answer.id)}
              viewStatus={viewStatus}
            />
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

export function AnswerBank() {
  const bank = useBank()
  const rows = useRowActions()
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState<StatusFilter>("all")
  const [sort, setSort] = useState<SortKey>("recent")
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<Answer | null>(null)
  const [deleting, setDeleting] = useState<Answer | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  const all = bank.data ?? []
  const filtered = sortAnswers(filterAnswers(all, query, status), sort)
  const view = paginate(filtered, page)
  const first = (view.page - 1) * PAGE_SIZE + 1
  const filtering = query.trim() !== "" || status !== "all"
  const counts = countByStatus(all)
  const controls = !bank.isSuccess

  const actions: Actions = {
    onEdit: setEditing,
    onDelete: setDeleting,
    onStop: (answer) => rows.stop(answer.id),
    onRestore: (answer) => rows.restore(answer.id),
  }
  const reset = () => {
    setQuery("")
    setStatus("all")
    setPage(1)
  }

  return (
    <section aria-labelledby="answers-heading" className="grid min-w-0 grid-cols-1 gap-3 text-sm">
      <h2 ref={heading} tabIndex={-1} id="answers-heading" className="sr-only outline-none">
        Saved answers
      </h2>
      <search className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-1 rounded-lg border-0 bg-muted p-1">
          <legend className="sr-only">Filter by status</legend>
          {STATUS_FILTERS.map((option) => {
            const current = status === option.value
            const count = option.value === "all" ? all.length : counts[option.value]
            return (
              <Button
                key={option.value}
                variant="ghost"
                size="sm"
                className={current ? "border-border-strong bg-background hover:bg-background" : "text-muted-foreground"}
                aria-pressed={current}
                disabled={controls}
                onClick={() => {
                  setStatus(option.value)
                  setPage(1)
                }}
              >
                {option.label}
                <span className="font-normal text-muted-foreground tabular-nums">{bank.data ? count : "–"}</span>
              </Button>
            )
          })}
        </fieldset>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          <Input
            type="search"
            aria-label="Search questions"
            className="w-full sm:w-64"
            placeholder="Search questions"
            disabled={controls}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setPage(1)
            }}
          />
          <Select
            items={SORTS}
            value={sort}
            disabled={controls}
            onValueChange={(value) => {
              if (value) setSort(value)
              setPage(1)
            }}
          >
            <SelectTrigger aria-label="Sort by" className="max-w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end" className="w-auto">
              {SORTS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </search>
      {status !== "all" && <p className="text-muted-foreground">{STATUS_MEANING[status]}</p>}

      <p role="status" className="sr-only">
        {bank.isSuccess ? resultsSentence(filtered.length, all.length, sort) : ""}
      </p>

      {bank.isPending ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : bank.error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load your answers</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-2">
            {errorMessage(bank.error)}
            <Button size="sm" variant="outline" disabled={bank.isFetching} onClick={() => bank.refetch()}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      ) : all.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No answers yet</EmptyTitle>
            <EmptyDescription>
              skiffr saves an answer when you correct a filled field. You can also add one yourself.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : filtered.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No answers match</EmptyTitle>
            <EmptyDescription>Try another search or status.</EmptyDescription>
          </EmptyHeader>
          {filtering && (
            <Button variant="outline" size="sm" onClick={reset}>
              Clear filters
            </Button>
          )}
        </Empty>
      ) : (
        <>
          <AnswersTable rows={view.rows} actions={actions} pending={rows.pending} viewStatus={status} />
          <nav aria-label="Answer pages" className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-foreground tabular-nums">
              {first}-{first + view.rows.length - 1} of {filtered.length}
            </p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={view.page <= 1} onClick={() => setPage(view.page - 1)}>
                <ChevronLeftIcon data-icon="inline-start" />
                Previous
              </Button>
              <span className="text-muted-foreground tabular-nums">
                Page {view.page} of {view.pages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={view.page >= view.pages}
                onClick={() => setPage(view.page + 1)}
              >
                Next
                <ChevronRightIcon data-icon="inline-end" />
              </Button>
            </div>
          </nav>
        </>
      )}
      <EditAnswerDialog answer={editing} onClose={() => setEditing(null)} />
      <DeleteAnswerDialog
        answer={deleting}
        onClose={() => setDeleting(null)}
        onConfirm={(answer) => {
          rows.remove(answer.id)
          setDeleting(null)
          requestAnimationFrame(() => heading.current?.focus())
        }}
      />
    </section>
  )
}
