"use client"

import type { GmailRecent, GmailStatus } from "@skiffr/common/schemas"
import { errorMessage } from "@skiffr/orpc/errors"
import { orpc } from "@skiffr/orpc/react"
import { Alert, AlertDescription } from "@skiffr/ui/components/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@skiffr/ui/components/alert-dialog"
import { Button, buttonVariants } from "@skiffr/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@skiffr/ui/components/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@skiffr/ui/components/empty"
import { Field, FieldLabel } from "@skiffr/ui/components/field"
import { Input } from "@skiffr/ui/components/input"
import { Section } from "@skiffr/ui/components/section"
import { StatusBadge } from "@skiffr/ui/components/status-badge"
import { cn } from "@skiffr/ui/lib/utils"
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import { MailIcon, RefreshCwIcon, TriangleAlertIcon, XIcon } from "lucide-react"
import { type FormEvent, type ReactNode, useEffect, useState } from "react"
import { toast } from "sonner"
import { Disclosure } from "@/components/settings/disclosure"
import { RelativeTime } from "@/components/time"
import { errorFor, noticeFor } from "@/lib/gmail-copy"

const CONNECT_URL = "/api/gmail/connect"

const SOURCES: Record<string, string> = {
  "gmail:linkedin": "LinkedIn",
  "gmail:indeed": "Indeed",
  "gmail:glassdoor": "Glassdoor",
  "gmail:wellfound": "Wellfound",
  "gmail:ziprecruiter": "ZipRecruiter",
  "gmail:other": "Other sender",
}

const OUTCOMES: Record<GmailRecent[number]["outcome"], string> = {
  imported: "Added",
  duplicate: "Already queued",
  no_jobs: "No jobs found",
  skipped: "Skipped",
  failed: "Could not read",
}

const STATES = {
  active: { tone: "success", label: "Connected" },
  needs_reconnect: { tone: "warning", label: "Needs reconnecting" },
  disabled: { tone: "neutral", label: "Off" },
} as const

/** An href from an email is only ever followed if it is a plain web link. */
const safeHref = (url: string) => (/^https?:\/\//i.test(url) ? url : undefined)

function ConnectLink({ children }: { children: ReactNode }) {
  return (
    <a href={CONNECT_URL} className={cn(buttonVariants({ className: "self-start" }))}>
      <MailIcon data-icon="inline-start" />
      {children}
    </a>
  )
}

function PrivacyNote({ open }: { open: boolean }) {
  return (
    <Disclosure title="What skiffr does with your mail" open={open}>
      <ul className="flex list-disc flex-col gap-2 pl-5 text-sm">
        <li>
          <strong>Reads</strong> only unread inbox emails from the last 14 days that Gmail matches to the senders you
          watch. A match on a display name is opened too, and skipped when the address is not one you watch.
        </li>
        <li>
          <strong>Stores</strong> the job title, company, link and Gmail's message id. Not the email body, the subject
          or the sender. The refresh token is encrypted on this server.
        </li>
        <li>
          <strong>Changes</strong> an email only when it held jobs: marks it read, takes it out of the inbox and adds
          the <code className="font-mono">skiffr/jobs</code> label. It never deletes or sends anything. Emails with no
          jobs stay exactly where they are.
        </li>
        <li>
          <strong>Revoke</strong> any time with Disconnect here, or at{" "}
          <a
            className="underline underline-offset-4"
            href="https://myaccount.google.com/permissions"
            target="_blank"
            rel="noopener noreferrer"
          >
            myaccount.google.com/permissions
          </a>
          . Your queued jobs and emails stay as they are.
        </li>
      </ul>
    </Disclosure>
  )
}

function Senders() {
  const queryClient = useQueryClient()
  const { data } = useSuspenseQuery(orpc.gmail.senders.list.queryOptions())
  const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.gmail.key() })
  const add = useMutation(
    orpc.gmail.senders.add.mutationOptions({
      onSuccess: refresh,
      onError: (error) => toast.error(errorMessage(error)),
    }),
  )
  const remove = useMutation(
    orpc.gmail.senders.remove.mutationOptions({
      onSuccess: refresh,
      onError: (error) => toast.error(errorMessage(error)),
    }),
  )
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const sender = String(new FormData(form).get("sender") ?? "")
    add.mutate({ sender }, { onSuccess: () => form.reset() })
  }
  return (
    <Section
      title="Watched senders"
      description="Only mail from these is read. An address like jobs@site.com, or a whole domain like site.com."
    >
      {data.senders.length === 0 ? (
        <p className="text-muted-foreground text-sm">No senders: nothing is read until you add one.</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {data.senders.map((sender) => (
            <li
              key={sender}
              className="flex max-w-full items-center gap-1 rounded-md border py-0.5 pr-0.5 pl-2 text-xs"
            >
              <span className="truncate font-mono" dir="auto">
                {sender}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Stop reading ${sender}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate({ sender })}
              >
                <XIcon />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="flex max-w-md flex-wrap items-end gap-2">
        <Field className="min-w-48 flex-1">
          <FieldLabel htmlFor="sender">Add a sender</FieldLabel>
          <Input id="sender" name="sender" required maxLength={120} placeholder="jobs@company.com or company.com" />
        </Field>
        <Button type="submit" variant="outline" disabled={add.isPending || data.senders.length >= data.max}>
          Add
        </Button>
      </form>
      {data.senders.length >= data.max && (
        <p className="text-muted-foreground text-xs">You have {data.max} senders. Remove one to add another.</p>
      )}
    </Section>
  )
}

function Recent() {
  const { data } = useSuspenseQuery(orpc.gmail.recent.queryOptions({ input: {} }))
  return (
    <Section title="Recent imports" description="The latest emails skiffr read and the jobs it took from them.">
      {data.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Nothing imported yet</EmptyTitle>
            <EmptyDescription>Job alert emails show up here after the next sync.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul aria-label="Recent imports" className="divide-y rounded-xl border">
          {data.map((message) => (
            <ImportRow key={message.id} message={message} />
          ))}
        </ul>
      )}
    </Section>
  )
}

function ImportRow({ message }: { message: GmailRecent[number] }) {
  const tidied = message.tidied ? "moved out of your inbox" : "still in your inbox, tidied on the next sync"
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 px-4 py-3 text-sm @3xl:grid-cols-[minmax(0,1fr)_9rem_7rem]">
      <div className="flex min-w-0 flex-col gap-1 @max-3xl:col-span-2">
        {message.jobs.length > 0 && (
          <ul className="flex flex-col gap-1">
            {message.jobs.map((job) => {
              const href = safeHref(job.url)
              return (
                <li key={job.id} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      dir="auto"
                      className="max-w-full truncate font-medium underline-offset-4 hover:underline"
                    >
                      {job.title}
                    </a>
                  ) : (
                    <span dir="auto" className="max-w-full truncate font-medium">
                      {job.title}
                    </span>
                  )}
                  <span dir="auto" className="max-w-full truncate text-muted-foreground">
                    {job.company}
                  </span>
                  {job.unresolved && <span className="text-muted-foreground text-xs">Tracking link</span>}
                </li>
              )
            })}
          </ul>
        )}
        {message.outcome === "failed" ? (
          <StatusBadge tone="danger">{OUTCOMES.failed}</StatusBadge>
        ) : (
          <p className="text-muted-foreground text-xs">
            {OUTCOMES[message.outcome]}
            {(message.outcome === "imported" || message.outcome === "duplicate") && `, ${tidied}`}
          </p>
        )}
      </div>
      <span className="text-muted-foreground">{SOURCES[message.source] ?? "Other sender"}</span>
      <RelativeTime value={message.processedAt} className="text-end text-muted-foreground" />
    </li>
  )
}

function Connection({ status, docsUrl }: { status: GmailStatus; docsUrl: string }) {
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.gmail.key() })
  const [open, setOpen] = useState(false)
  const sync = useMutation(
    orpc.gmail.syncNow.mutationOptions({
      onSuccess: (result) => {
        if (result.state === "busy") toast.message("A sync is already running.")
        else if (result.state === "stopped") toast.error("The sync stopped early. See the message above.")
        else toast.success(result.jobsAdded > 0 ? `Added ${result.jobsAdded} jobs` : "Nothing new")
        return refresh()
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  )
  const disconnect = useMutation(
    orpc.gmail.disconnect.mutationOptions({
      onSuccess: (result) => {
        if (result.revoked) toast.success("Gmail disconnected")
        else
          toast.message(
            "Disconnected here. Google could not be reached, so also remove skiffr in your Google account permissions.",
          )
        setOpen(false)
        return refresh()
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  )
  const needsReconnect = status.status === "needs_reconnect"
  const state = needsReconnect ? STATES.needs_reconnect : status.status === "disabled" ? STATES.disabled : STATES.active
  const reason = needsReconnect
    ? `${errorFor(status.lastError ?? "auth")} skiffr stopped reading your mail until you connect again.`
    : status.lastError && errorFor(status.lastError)
  return (
    <Card className={needsReconnect ? "border-warning" : undefined}>
      <CardHeader>
        <CardTitle as="h2" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="min-w-0 truncate" dir="auto">
            {status.email}
          </span>
          <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
        </CardTitle>
        <CardDescription>
          {status.counts.jobs} jobs from {status.counts.emails} emails
          {status.configured && !needsReconnect && `, checked about every ${status.syncEveryMinutes} minutes`}
          {" · "}
          {status.lastSyncAt ? (
            <>
              Last synced <RelativeTime value={status.lastSyncAt} />
            </>
          ) : (
            "Not synced yet"
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {reason && (
          <p role="status" className="max-w-prose text-sm">
            {reason}
          </p>
        )}
        {!status.configured && (
          <p className="max-w-prose text-muted-foreground text-sm">
            Google sign-in is not set up on this server, so skiffr can't check or reconnect this mailbox. Whoever runs
            it can follow the{" "}
            <a
              href={docsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-foreground underline underline-offset-4"
            >
              setup guide
            </a>
            .
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {status.configured &&
            (needsReconnect ? (
              <ConnectLink>Reconnect Gmail</ConnectLink>
            ) : (
              <Button onClick={() => sync.mutate(undefined)} disabled={sync.isPending}>
                <RefreshCwIcon data-icon="inline-start" className={sync.isPending ? "animate-spin" : undefined} />
                {sync.isPending ? "Syncing…" : "Sync now"}
              </Button>
            ))}
          <AlertDialog open={open} onOpenChange={(next) => !disconnect.isPending && setOpen(next)}>
            <AlertDialogTrigger render={<Button variant="outline" />}>Disconnect</AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Disconnect Gmail?</AlertDialogTitle>
                <AlertDialogDescription>
                  skiffr revokes its access at Google and deletes the saved connection, the watched senders and the list
                  of emails it read. Jobs already in your queue stay, and so do your emails and the{" "}
                  <code className="font-mono">skiffr/jobs</code> label. You can connect again any time.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={disconnect.isPending}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  disabled={disconnect.isPending}
                  onClick={() => disconnect.mutate(undefined)}
                >
                  {disconnect.isPending ? "Disconnecting…" : "Disconnect"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </CardContent>
    </Card>
  )
}

export function GmailSettings({ notice, docsUrl }: { notice: string | null; docsUrl: string }) {
  const { data: status } = useSuspenseQuery(orpc.gmail.status.queryOptions())
  const message = noticeFor(notice)
  useEffect(() => {
    if (!notice) return
    const url = new URL(window.location.href)
    url.searchParams.delete("gmail")
    window.history.replaceState(window.history.state, "", url)
  }, [notice])

  return (
    <div className="flex flex-col gap-8 p-4 md:p-6">
      {message && (
        <Alert variant={message.ok ? "default" : "destructive"} role="status">
          {message.ok ? <MailIcon /> : <TriangleAlertIcon />}
          <AlertDescription>{message.text}</AlertDescription>
        </Alert>
      )}

      {!status.configured && !status.connected && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Not set up on this server</CardTitle>
            <CardDescription>
              Whoever runs skiffr has to create a Google Cloud OAuth client and set GOOGLE_CLIENT_ID,
              GOOGLE_CLIENT_SECRET and GMAIL_ENCRYPTION_KEY. Until then Gmail can't be connected.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <a
              href={docsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ variant: "outline", className: "self-start" }))}
            >
              Read the setup guide
            </a>
          </CardContent>
        </Card>
      )}

      {status.configured && !status.connected && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Connect Gmail</CardTitle>
            <CardDescription>
              Let skiffr read your LinkedIn, Indeed and Glassdoor job alerts and put the jobs in your queue. Google's
              consent screen says skiffr can read, compose and send email from your Gmail account: that is how Google
              words the one permission needed to mark an email read and label it. skiffr never sends or deletes
              anything. Until the app is verified, Google may first show "Google hasn't verified this app": choose
              Advanced, then continue.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ConnectLink>Connect Gmail</ConnectLink>
          </CardContent>
        </Card>
      )}

      {status.connected && <Connection status={status} docsUrl={docsUrl} />}
      {status.connected && <Senders />}
      {status.connected && <Recent />}
      <PrivacyNote open={!status.connected} />
    </div>
  )
}
