"use client"

import { APPLICATION_STATUSES, FORM_JOB_SOURCE, LIST_LIMIT_DEFAULT } from "@skiffr/common/constants"
import type { ApplicationRow } from "@skiffr/common/schemas"
import { errorMessage } from "@skiffr/orpc/errors"
import { orpc } from "@skiffr/orpc/react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@skiffr/ui/components/alert-dialog"
import { Button } from "@skiffr/ui/components/button"
import { ErrorState } from "@skiffr/ui/components/error-state"
import { Section } from "@skiffr/ui/components/section"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@skiffr/ui/components/select"
import { Skeleton } from "@skiffr/ui/components/skeleton"
import { Spinner } from "@skiffr/ui/components/spinner"
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronRightIcon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { SafeText } from "@/components/answers/safe-text"
import { JobLink } from "@/components/queue/job-text"
import { Time } from "@/components/time"
import { jobName } from "@/lib/queue"
import { Answers } from "./filled-forms"

const STAGE_LABEL: Record<ApplicationRow["status"], string> = {
  applied: "Applied",
  responded: "Replied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
}
const STAGES = APPLICATION_STATUSES.map((value) => ({ value, label: STAGE_LABEL[value] }))

export function SavedApplications() {
  const queryClient = useQueryClient()
  const [removing, setRemoving] = useState<ApplicationRow | null>(null)
  const [movingBack, setMovingBack] = useState<{ row: ApplicationRow; status: ApplicationRow["status"] } | null>(null)
  const list = useInfiniteQuery({
    ...orpc.applications.list.infiniteOptions({
      input: (offset: number) => ({ limit: LIST_LIMIT_DEFAULT, offset }),
      initialPageParam: 0,
      getNextPageParam: (last, pages) =>
        last.length === LIST_LIMIT_DEFAULT ? pages.length * LIST_LIMIT_DEFAULT : undefined,
    }),
    retry: 1,
  })
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: orpc.applications.list.key() })
    void queryClient.invalidateQueries({ queryKey: orpc.applications.filledForms.key() })
    void queryClient.invalidateQueries({ queryKey: orpc.jobs.key() })
  }
  const update = useMutation({
    ...orpc.applications.update.mutationOptions(),
    onError: (error) => void toast.error("Could not change the stage", { description: errorMessage(error) }),
    onSettled: refresh,
  })
  const remove = useMutation({
    ...orpc.applications.remove.mutationOptions(),
    onSuccess: () => void toast.success("Application removed"),
    onError: (error) => void toast.error("Could not remove it", { description: errorMessage(error) }),
    onSettled: refresh,
  })

  if (list.error && !list.data) {
    return (
      <ErrorState
        title="Could not load your applications"
        description={errorMessage(list.error)}
        action={
          <Button variant="outline" disabled={list.isFetching} onClick={() => list.refetch()}>
            Try again
          </Button>
        }
      />
    )
  }
  const rows = [...new Map(list.data?.pages.flat().map((row) => [row.id, row])).values()]
  if (rows.length === 0) return null
  return (
    <Section title="Saved">
      <ul className="divide-y rounded-lg border">
        {rows.map((row) => (
          <li key={row.id}>
            <Row
              row={row}
              busy={update.isPending || remove.isPending}
              onStage={(status) =>
                APPLICATION_STATUSES.indexOf(status) < APPLICATION_STATUSES.indexOf(row.status)
                  ? setMovingBack({ row, status })
                  : update.mutate({ id: row.id, status })
              }
              onRemove={() => setRemoving(row)}
            />
          </li>
        ))}
      </ul>
      {list.hasNextPage && (
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
          <p role="status">Showing the newest {rows.length}.</p>
          <Button variant="outline" disabled={list.isFetching} onClick={() => list.fetchNextPage()}>
            {list.isFetching && <Spinner data-icon="inline-start" />}
            {list.isFetchNextPageError ? "Try again" : "Show more"}
          </Button>
        </div>
      )}
      <AlertDialog open={movingBack !== null} onOpenChange={(open) => !open && setMovingBack(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Move back to {movingBack && STAGE_LABEL[movingBack.status]}?</AlertDialogTitle>
            <AlertDialogDescription>
              The later stages of {movingBack && <span dir="auto">{jobName(movingBack.row.job)}</span>} and their dates
              are cleared, and no longer count in your stats.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (movingBack) update.mutate({ id: movingBack.row.id, status: movingBack.status })
                setMovingBack(null)
              }}
            >
              Move back
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this application?</AlertDialogTitle>
            <AlertDialogDescription>
              {removing && <span dir="auto">{jobName(removing.job)}</span>} no longer counts
              {removing?.job.source === FORM_JOB_SOURCE ? "." : " and goes back to your queue."} Its stage is lost, and
              so are answers older than 90 days. Newer ones go back to the forms below.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (removing) remove.mutate({ id: removing.id })
                setRemoving(null)
              }}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  )
}

function Row({
  row,
  busy,
  onStage,
  onRemove,
}: {
  row: ApplicationRow
  busy: boolean
  onStage: (status: ApplicationRow["status"]) => void
  onRemove: () => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <details className="group" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-muted [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-open:rotate-90" />
        <span className="min-w-0 flex-1">
          <SafeText text={row.job.title} max={120} lines={1} className="font-medium" />
          <SafeText text={row.job.company} max={120} lines={1} className="text-muted-foreground text-sm" />
        </span>
        <span className="flex shrink-0 flex-col items-end text-muted-foreground text-sm">
          <Time value={row.appliedAt} className="text-right" />
          <span>{STAGE_LABEL[row.status]}</span>
        </span>
      </summary>
      <div className="flex flex-col gap-4 border-t px-4 py-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            items={STAGES}
            value={row.status}
            disabled={busy}
            onValueChange={(status) => status && status !== row.status && onStage(status)}
          >
            <SelectTrigger aria-label={`Stage of ${jobName(row.job)}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="w-auto">
              {STAGES.map((stage) => (
                <SelectItem key={stage.value} value={stage.value}>
                  {stage.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" disabled={busy} onClick={onRemove}>
            Remove
          </Button>
          <JobLink
            url={row.job.url}
            label={jobName(row.job)}
            className="inline-flex min-h-(--control-h) items-center gap-1 underline underline-offset-4 [&_svg]:size-4"
          >
            {row.job.source === FORM_JOB_SOURCE ? "Open the site" : "Open the job"}
          </JobLink>
        </div>
        {open && <SavedAnswers id={row.id} />}
      </div>
    </details>
  )
}

function SavedAnswers({ id }: { id: string }) {
  const answers = useQuery({ ...orpc.applications.answers.queryOptions({ input: { id } }), retry: 1 })
  if (answers.error && !answers.data) {
    return (
      <ErrorState
        title="Could not load the answers"
        description={errorMessage(answers.error)}
        action={
          <Button variant="outline" disabled={answers.isFetching} onClick={() => answers.refetch()}>
            {answers.isFetching && <Spinner data-icon="inline-start" />}
            Try again
          </Button>
        }
      />
    )
  }
  if (!answers.data) return <Skeleton className="h-24 w-full" />
  const { fields, hidden } = answers.data
  if (fields.length === 0 && hidden === 0) {
    return (
      <p className="text-muted-foreground">
        No answers are tied to this application. If its form is in the list below, save it and pick this job.
      </p>
    )
  }
  return <Answers fields={fields} hidden={hidden} />
}
