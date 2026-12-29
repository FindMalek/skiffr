"use client"

import { WATCH_LABEL_MAX, WATCH_SOURCES_MAX } from "@skiffr/common/constants"
import { type JobSource, jobUrlSchema } from "@skiffr/common/schemas"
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
import { Button, buttonVariants } from "@skiffr/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@skiffr/ui/components/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@skiffr/ui/components/empty"
import { Field, FieldLabel } from "@skiffr/ui/components/field"
import { Input } from "@skiffr/ui/components/input"
import { Section } from "@skiffr/ui/components/section"
import { StatusBadge } from "@skiffr/ui/components/status-badge"
import { Switch } from "@skiffr/ui/components/switch"
import { cn } from "@skiffr/ui/lib/utils"
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import { EllipsisIcon, PlusIcon, RefreshCwIcon, Trash2Icon } from "lucide-react"
import { type FormEvent, useRef, useState } from "react"
import { toast } from "sonner"
import { JobHost, SafeText } from "@/components/queue/job-text"
import { Disclosure } from "@/components/settings/disclosure"
import { RelativeTime } from "@/components/time"
import { errorFor, kindLabel } from "@/lib/watch-copy"

function useRefresh() {
  const queryClient = useQueryClient()
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: orpc.jobSources.key() }),
      queryClient.invalidateQueries({ queryKey: orpc.jobs.key() }),
    ])
  }
}

const STATES = {
  paused: { tone: "neutral", label: "Paused" },
  error: { tone: "danger", label: "Problem" },
  ok: { tone: "success", label: "Watching" },
  new: { tone: "neutral", label: "Not checked yet" },
} as const

function stateOf(source: JobSource) {
  if (!source.enabled) return STATES.paused
  return source.status === "error" || source.status === "ok" ? STATES[source.status] : STATES.new
}

function AddSource({ count }: { count: number }) {
  const refresh = useRefresh()
  const add = useMutation(
    orpc.jobSources.create.mutationOptions({
      onSuccess: refresh,
      onError: (error) => toast.error(errorMessage(error)),
    }),
  )
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const url = String(data.get("url") ?? "")
    if (!jobUrlSchema.safeParse(url).success) {
      toast.error("Use a public address that starts with http:// or https://.")
      return
    }
    add.mutate(
      { url, label: String(data.get("label") ?? "") },
      {
        onSuccess: () => {
          form.reset()
          toast.success("Source added. It is fetched within a few minutes, or press Run now.")
        },
      },
    )
  }
  const full = count >= WATCH_SOURCES_MAX
  return (
    <Section
      title="Add a source"
      description="A careers page, an RSS or Atom feed, a JSON feed, or a Greenhouse, Lever, Ashby or Workable board."
    >
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <Field className="min-w-64 flex-2">
          <FieldLabel htmlFor="source-url">Address</FieldLabel>
          <Input
            id="source-url"
            name="url"
            type="url"
            required
            maxLength={2048}
            placeholder="https://company.com/careers"
            autoComplete="off"
          />
        </Field>
        <Field className="min-w-40 flex-1">
          <FieldLabel htmlFor="source-label">Name</FieldLabel>
          <Input
            id="source-label"
            name="label"
            required
            maxLength={WATCH_LABEL_MAX}
            placeholder="Company"
            autoComplete="off"
          />
        </Field>
        <Button type="submit" disabled={add.isPending || full}>
          <PlusIcon data-icon="inline-start" />
          Add source
        </Button>
      </form>
      {full && (
        <p className="text-muted-foreground text-xs">
          You watch {WATCH_SOURCES_MAX} sources. Remove one to add another.
        </p>
      )}
    </Section>
  )
}

function SourceRow({ source }: { source: JobSource }) {
  const refresh = useRefresh()
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLButtonElement>(null)
  const toggle = useMutation(
    orpc.jobSources.update.mutationOptions({
      onSuccess: refresh,
      onError: (error) => toast.error(errorMessage(error)),
    }),
  )
  const run = useMutation(
    orpc.jobSources.runNow.mutationOptions({
      onSuccess: (result) => {
        if (result.state === "busy") toast.message("This source is already being fetched.")
        else if (result.state === "stopped") toast.error("The fetch failed. The reason is under the source.")
        else toast.success(result.added > 0 ? `Added ${result.added} jobs` : "Nothing new")
        return refresh()
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  )
  const remove = useMutation(
    orpc.jobSources.remove.mutationOptions({
      onSuccess: () => {
        setOpen(false)
        toast.success("Source removed. Jobs already in your queue stay.")
        return refresh()
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  )
  const name = source.label || "this source"
  const state = stateOf(source)
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 text-sm @3xl:grid-cols-[minmax(0,1fr)_8rem_11rem_auto]">
      <div className="flex min-w-0 flex-col">
        <SafeText value={source.label || "Unnamed"} max={60} className="truncate font-medium" />
        <span className="flex min-w-0 gap-x-2 text-muted-foreground text-xs">
          <JobHost url={source.url} className="truncate" />
          {source.kind !== "auto" && <span className="shrink-0">{kindLabel(source.kind)}</span>}
        </span>
      </div>
      <StatusBadge tone={state.tone} className="justify-self-end @3xl:justify-self-start">
        {state.label}
      </StatusBadge>
      <div className="flex flex-col text-muted-foreground">
        {source.lastCheckedAt && (
          <span>
            Checked <RelativeTime value={source.lastCheckedAt} />
          </span>
        )}
        {source.lastCheckedAt && source.status === "ok" && (
          <span className="text-xs">
            {source.lastFound} jobs found, {source.lastAdded} new
          </span>
        )}
      </div>
      <div className="flex items-center justify-end gap-2">
        <Switch
          size="sm"
          checked={source.enabled}
          disabled={toggle.isPending}
          aria-label={`Watch ${name}`}
          onCheckedChange={(enabled) => toggle.mutate({ id: source.id, enabled })}
        />
        <Button
          variant="outline"
          size="sm"
          disabled={run.isPending || !source.enabled}
          onClick={() => run.mutate({ id: source.id })}
        >
          <RefreshCwIcon data-icon="inline-start" className={run.isPending ? "animate-spin" : undefined} />
          {run.isPending ? "Fetching…" : "Run now"}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button ref={menu} variant="ghost" size="icon-sm" aria-label={`More actions: ${name}`} title="More" />
            }
          >
            <EllipsisIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem variant="destructive" onClick={() => setOpen(true)}>
              <Trash2Icon />
              Remove
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {source.lastError && source.enabled && (
        <p role="status" className="col-span-full text-muted-foreground text-xs">
          {errorFor(source.lastError)}
        </p>
      )}
      <AlertDialog open={open} onOpenChange={(next) => !remove.isPending && setOpen(next)}>
        <AlertDialogContent finalFocus={menu}>
          <AlertDialogHeader>
            <AlertDialogTitle>Stop watching {name}?</AlertDialogTitle>
            <AlertDialogDescription>
              skiffr stops fetching it. Jobs it already added stay in your queue.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => remove.mutate({ id: source.id })}
            >
              {remove.isPending ? "Removing…" : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  )
}

function Sources() {
  const { data } = useSuspenseQuery(orpc.jobSources.list.queryOptions({ input: {} }))
  return (
    <>
      <AddSource count={data.length} />
      <Section
        title="Your sources"
        description={`${data.length} of ${WATCH_SOURCES_MAX}. Each one is fetched about once an hour.`}
      >
        {data.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No sources yet</EmptyTitle>
              <EmptyDescription>Add a careers page above. New jobs show up in your queue.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul aria-label="Your sources" className="divide-y rounded-xl border">
            {data.map((source) => (
              <SourceRow key={source.id} source={source} />
            ))}
          </ul>
        )}
      </Section>
    </>
  )
}

function PrivacyNote({ docsUrl }: { docsUrl: string }) {
  return (
    <Disclosure title="What skiffr does with these addresses">
      <ul className="flex list-disc flex-col gap-2 pl-5 text-sm">
        <li>
          <strong>Fetches</strong> only public web pages and feeds, from the server, with a plain request that names
          skiffr. Addresses that point inside a network are refused, and so is every redirect to one.
        </li>
        <li>
          <strong>Stores</strong> the job title, company and link of each posting. Not the page.
        </li>
        <li>
          <strong>Never opens</strong> the job links it finds. You open them yourself from the queue.
        </li>
        <li>
          <strong>Slow down</strong> on its own: about once an hour per source, and longer after a failure.
        </li>
      </ul>
      <a
        href={docsUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(buttonVariants({ variant: "outline", className: "self-start" }))}
      >
        Read the guide
      </a>
    </Disclosure>
  )
}

export function SourceSettings({ docsUrl }: { docsUrl: string }) {
  return (
    <div className="flex flex-col gap-8 p-4 md:p-6">
      <Sources />
      <PrivacyNote docsUrl={docsUrl} />
    </div>
  )
}
