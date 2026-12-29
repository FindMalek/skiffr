"use client"

import { TOKEN_ACTIVE_MAX, TOKEN_HISTORY_DAYS, TOKEN_NAME_MAX } from "@skiffr/common/constants"
import type { ApiToken } from "@skiffr/common/schemas"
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
  AlertDialogTrigger,
} from "@skiffr/ui/components/alert-dialog"
import { Button, buttonVariants } from "@skiffr/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@skiffr/ui/components/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@skiffr/ui/components/empty"
import { Field, FieldLabel } from "@skiffr/ui/components/field"
import { Input } from "@skiffr/ui/components/input"
import { Section } from "@skiffr/ui/components/section"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@skiffr/ui/components/select"
import { StatusBadge, type StatusTone } from "@skiffr/ui/components/status-badge"
import { Textarea } from "@skiffr/ui/components/textarea"
import { cn } from "@skiffr/ui/lib/utils"
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import { BookOpenIcon, CheckIcon, CopyIcon } from "lucide-react"
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { RelativeTime, Time } from "@/components/time"
import { type Connection, connectionOf, type TokenState, tokenState } from "@/lib/extension-connection"

const EXPIRIES = [
  { label: "30 days", value: "30" },
  { label: "90 days", value: "90" },
  { label: "1 year", value: "365" },
  { label: "Never", value: "never" },
]

const DEFAULT_EXPIRY = "90"

const TONE: Record<TokenState, StatusTone> = { Active: "success", Expired: "neutral", Revoked: "danger" }

const LINK = "text-foreground underline underline-offset-4"

function CopyField({ label, value, multiline = false }: { label: string; value: string; multiline?: boolean }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle")
  const field = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const copy = async () => {
    clearTimeout(timer.current)
    try {
      await navigator.clipboard.writeText(value)
      setState("copied")
      timer.current = setTimeout(() => setState("idle"), 2000)
    } catch {
      field.current?.focus()
      field.current?.select()
      setState("failed")
    }
  }
  const props = {
    readOnly: true,
    value,
    "aria-label": label,
    onFocus: (e: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => e.currentTarget.select(),
  }
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <div className="flex gap-2">
        {multiline ? (
          <Textarea {...props} ref={field as never} rows={2} className="font-mono min-w-0 resize-none break-all" />
        ) : (
          <Input {...props} ref={field as never} className="font-mono min-w-0" />
        )}
        <Button type="button" variant="outline" onClick={copy}>
          {state === "copied" ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
          {state === "copied" ? "Copied" : "Copy"}
        </Button>
      </div>
      {state === "failed" && (
        <p role="alert" className="text-destructive text-xs">
          Could not copy automatically. The text is selected, press Ctrl+C (Cmd+C on mac).
        </p>
      )}
    </Field>
  )
}

function RevokeButton({ token }: { token: ApiToken }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const revoke = useMutation(
    orpc.tokens.revoke.mutationOptions({
      onSuccess: () => {
        toast.success("Token revoked")
        setOpen(false)
        return queryClient.invalidateQueries({ queryKey: orpc.tokens.key() })
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  )
  return (
    <AlertDialog open={open} onOpenChange={(next) => !revoke.isPending && setOpen(next)}>
      <AlertDialogTrigger render={<Button variant="outline" size="sm" aria-label={`Revoke ${token.name}`} />}>
        Revoke
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Revoke {token.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            The extension using it stops working right away. You can't undo this.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={revoke.isPending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={revoke.isPending}
            onClick={() => revoke.mutate({ id: token.id })}
          >
            {revoke.isPending ? "Revoking…" : "Revoke"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

const CONNECTION: Record<Connection["state"], { tone: StatusTone; label: string; title: string; help: string }> = {
  connected: {
    tone: "success",
    label: "Connected",
    title: "A browser is connected",
    help: "The extension checks in while you use that browser.",
  },
  stale: {
    tone: "warning",
    label: "Not seen lately",
    title: "No browser has checked in for a day",
    help: "Open that browser. If it stays like this, press Test connection in the extension options.",
  },
  unproven: {
    tone: "neutral",
    label: "Not confirmed",
    title: "A token was used, but not clearly by the extension",
    help: "Press Test connection in the extension options to confirm this browser.",
  },
  expired: {
    tone: "warning",
    label: "Token expired",
    title: "Your extension token expired",
    help: "Create a new token below and paste it in the extension options.",
  },
  never: {
    tone: "neutral",
    label: "Not connected",
    title: "No browser is connected yet",
    help: "Follow the three steps below. After that, the extension can fill forms from your profile.",
  },
}

function ConnectionCard({ connection }: { connection: Connection }) {
  const { tone, label, title, help } = CONNECTION[connection.state]
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {title}
          <StatusBadge tone={tone}>{label}</StatusBadge>
        </CardTitle>
        <CardDescription className="flex flex-col gap-1">
          {"token" in connection && (
            <p>
              <span className="font-medium text-foreground">{connection.token.name}</span>
              {connection.token.clientVersion && `, extension ${connection.token.clientVersion}`}, last seen{" "}
              <RelativeTime value={connection.at} />
            </p>
          )}
          <p>{help}</p>
        </CardDescription>
      </CardHeader>
    </Card>
  )
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3 p-4 md:p-6">
      <span
        aria-hidden="true"
        className="grid size-6 shrink-0 place-items-center rounded-md border font-medium text-xs tabular-nums"
      >
        {number}
      </span>
      <div className="flex min-w-0 flex-col gap-1 text-sm">
        <h3 className="font-medium leading-6">{title}</h3>
        <div className="text-muted-foreground">{children}</div>
      </div>
    </li>
  )
}

function InstallSteps({ apiUrl, docsUrl }: { apiUrl: string; docsUrl: string }) {
  return (
    <Section
      title="Connect a browser"
      description="Works in Chrome and other Chromium browsers, version 142 or newer."
      action={
        <a
          href={docsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonVariants({ variant: "outline" }))}
        >
          <BookOpenIcon data-icon="inline-start" />
          Read the install guide
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      }
    >
      <ol className="grid divide-y rounded-xl border @3xl:grid-cols-3 @3xl:divide-x @3xl:divide-y-0">
        <Step number={1} title="Load the extension">
          <a href={`${apiUrl}/downloads`} target="_blank" rel="noopener noreferrer" className={LINK}>
            Download the zip
          </a>{" "}
          and unzip it. At <code className="font-mono text-xs">chrome://extensions</code> turn on Developer mode, press
          Load unpacked and pick the folder.
        </Step>
        <Step number={2} title="Create a token">
          Name it after this browser. It is shown once. Use one per browser, so you can revoke them separately.
        </Step>
        <Step number={3} title="Paste it in the options">
          Right click the skiffr icon and choose Options. Set API url to{" "}
          <code className="wrap-anywhere font-mono text-xs">{apiUrl}</code>, paste the token and press Test connection.
        </Step>
      </ol>
    </Section>
  )
}

function TokenRow({ token, now }: { token: ApiToken; now: Date }) {
  const state = tokenState(token, now)
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-x-4 gap-y-2 px-4 py-3 text-sm @3xl:grid-cols-[minmax(0,1fr)_6rem_11rem_11rem_5rem]">
      <div className="flex min-w-0 flex-col">
        <span dir="auto" className={cn("truncate font-medium", state !== "Active" && "text-muted-foreground")}>
          {token.name}
        </span>
        <code className="font-mono text-muted-foreground text-xs">
          {token.prefix}…{token.last4}
        </code>
      </div>
      <StatusBadge tone={TONE[state]} className="justify-self-end @3xl:justify-self-start">
        {state}
      </StatusBadge>
      <span className="text-muted-foreground @max-3xl:col-start-1">
        {token.lastUsedAt ? (
          <>
            Used <RelativeTime value={token.lastUsedAt} />
          </>
        ) : (
          "Never used"
        )}
      </span>
      <span className="text-muted-foreground @max-3xl:col-start-1">
        {token.revokedAt ? (
          <>
            Revoked <RelativeTime value={token.revokedAt} />
          </>
        ) : token.expiresAt ? (
          <>
            {state === "Expired" ? "Expired" : "Expires"} <Time value={token.expiresAt} mode="absolute" time={false} />
          </>
        ) : (
          "No expiry"
        )}
      </span>
      {state === "Active" && (
        <div className="justify-self-end @max-3xl:col-start-2 @max-3xl:row-span-2 @max-3xl:row-start-2">
          <RevokeButton token={token} />
        </div>
      )}
    </li>
  )
}

export function ExtensionTokens({ apiUrl, docsUrl }: { apiUrl: string; docsUrl: string }) {
  const queryClient = useQueryClient()
  const { data: tokens } = useSuspenseQuery(orpc.tokens.list.queryOptions())
  const [secret, setSecret] = useState<string | null>(null)
  const [expires, setExpires] = useState(DEFAULT_EXPIRY)
  const [now] = useState(() => new Date())

  // gcTime 0: once this page unmounts the mutation, and the secret in its result, is dropped from the cache.
  const create = useMutation(
    orpc.tokens.create.mutationOptions({
      gcTime: 0,
      onSuccess: (created) => {
        setSecret(created.secret)
        return queryClient.invalidateQueries({ queryKey: orpc.tokens.key() })
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  )
  const dismiss = () => {
    setSecret(null)
    create.reset()
  }
  const activeCount = tokens.filter((token) => tokenState(token, now) === "Active").length
  const atCap = activeCount >= TOKEN_ACTIVE_MAX

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    create.mutate(
      { name: String(data.get("name")), expiresInDays: expires === "never" ? null : Number(expires) },
      {
        onSuccess: () => {
          form.reset()
          setExpires(DEFAULT_EXPIRY)
        },
      },
    )
  }

  return (
    <div className="flex flex-col gap-8 p-4 md:p-6">
      <ConnectionCard connection={connectionOf(tokens, now)} />
      <InstallSteps apiUrl={apiUrl} docsUrl={docsUrl} />
      <Section
        title="Extension tokens"
        description={`Active tokens, and the ones revoked or expired in the last ${TOKEN_HISTORY_DAYS} days.`}
      >
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
          <Field className="min-w-48 flex-1">
            <FieldLabel htmlFor="name">Name</FieldLabel>
            <Input id="name" name="name" required maxLength={TOKEN_NAME_MAX} placeholder="Chrome on my laptop" />
          </Field>
          <Field className="w-36">
            <FieldLabel htmlFor="expires">Expires</FieldLabel>
            <Select items={EXPIRIES} value={expires} onValueChange={(value) => setExpires(value ?? DEFAULT_EXPIRY)}>
              <SelectTrigger id="expires">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EXPIRIES.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Button type="submit" disabled={create.isPending || secret !== null || atCap}>
            Create token
          </Button>
        </form>
        {secret !== null && (
          <p className="text-muted-foreground text-xs">Dismiss the new token first to create another.</p>
        )}
        {atCap && (
          <p className="text-muted-foreground text-xs">
            You have {TOKEN_ACTIVE_MAX} active tokens. Revoke one to create another.
          </p>
        )}
        <p role="status" className="sr-only">
          {secret ? "Token created" : ""}
        </p>
        {secret && (
          <Card>
            <CardHeader>
              <CardTitle as="h3">Your new token</CardTitle>
              <CardDescription>
                Copy it now, you will not see it again. skiffr only keeps a hash: if you lose it, revoke it and create
                another.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <CopyField label="Token" value={secret} multiline />
              <CopyField label="API url" value={apiUrl} />
              <p className="text-muted-foreground text-sm">
                Paste both in the extension options, then press Test connection there.
              </p>
              <Button variant="outline" className="self-start" onClick={dismiss}>
                I have copied it
              </Button>
            </CardContent>
          </Card>
        )}
        {tokens.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No tokens yet</EmptyTitle>
              <EmptyDescription>Create one to connect the extension.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul aria-label="Extension tokens" className="divide-y rounded-xl border">
            {tokens.map((token) => (
              <TokenRow key={token.id} token={token} now={now} />
            ))}
          </ul>
        )}
      </Section>
    </div>
  )
}
