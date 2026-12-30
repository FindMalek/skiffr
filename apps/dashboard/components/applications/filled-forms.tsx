"use client"

import { LEARNING_AUTOFILL_VALUE_MAX } from "@skiffr/common/constants"
import type { FilledField, FilledForm } from "@skiffr/common/schemas"
import { errorMessage } from "@skiffr/orpc/errors"
import { orpc } from "@skiffr/orpc/react"
import { Button } from "@skiffr/ui/components/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@skiffr/ui/components/empty"
import { ErrorState } from "@skiffr/ui/components/error-state"
import { Skeleton } from "@skiffr/ui/components/skeleton"
import { Spinner } from "@skiffr/ui/components/spinner"
import { useInfiniteQuery } from "@tanstack/react-query"
import { ChevronRightIcon } from "lucide-react"
import Link from "next/link"
import { SafeText } from "@/components/answers/safe-text"
import { Time } from "@/components/time"
import { employerOf, FORMS_PAGE, outcomeText } from "@/lib/filled-forms"

const VALUE_MAX = 2_000
const clipped = (value: string) => (value.length >= LEARNING_AUTOFILL_VALUE_MAX ? `${value}…` : value)

export function FilledForms() {
  const list = useInfiniteQuery({
    ...orpc.applications.filledForms.infiniteOptions({
      input: (offset: number) => ({ limit: FORMS_PAGE, offset }),
      initialPageParam: 0,
      getNextPageParam: (last, pages) =>
        pages.length * FORMS_PAGE < last.total ? pages.length * FORMS_PAGE : undefined,
    }),
    retry: 1,
  })
  const failure = list.error && (
    <ErrorState
      title="Could not load your forms"
      description={errorMessage(list.error)}
      action={
        <Button
          variant="outline"
          disabled={list.isFetching}
          onClick={() => (list.isFetchNextPageError ? list.fetchNextPage() : list.refetch())}
        >
          {list.isFetching && <Spinner data-icon="inline-start" />}
          Try again
        </Button>
      }
    />
  )
  if (!list.data) return failure || <FormsSkeleton />
  const { total, capped } = list.data.pages.at(-1) ?? { total: 0, capped: false }
  // a form that changes between two pages moves the rest, so one can be on both and another on none: refetching finds it
  const forms = [...new Map(list.data.pages.flatMap((page) => page.forms).map((form) => [form.id, form])).values()]
  if (forms.length === 0) {
    return (
      failure || (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No forms yet</EmptyTitle>
            <EmptyDescription>
              Fill an application form with the extension and send it. It shows up here with the answers skiffr saved.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button render={<Link href="/settings/extension" />} nativeButton={false}>
              Set up the extension
            </Button>
          </EmptyContent>
        </Empty>
      )
    )
  }
  return (
    <section aria-label="Forms skiffr filled" className="flex flex-col gap-4">
      <p className="max-w-prose text-muted-foreground text-sm">
        skiffr cannot tell whether you sent a form, so these are not counted as applications. This history is kept for
        90 days. Jobs you marked applied are in the{" "}
        <Link href="/queue?status=applied" className="text-foreground underline underline-offset-4">
          queue
        </Link>
        .
      </p>
      <ul className="divide-y rounded-lg border">
        {forms.map((form) => (
          <li key={form.id}>
            <Form form={form} />
          </li>
        ))}
      </ul>
      {failure}
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
        <p role="status">
          Showing {forms.length} of {total} {total === 1 ? "form" : "forms"}.
          {capped && " Older ones are not shown, and the oldest here may be incomplete."}
        </p>
        {forms.length < total && !failure && (
          <Button
            variant="outline"
            disabled={list.isFetching}
            onClick={() => (list.hasNextPage ? list.fetchNextPage() : list.refetch())}
          >
            {list.isFetching && <Spinner data-icon="inline-start" />}
            Show more
          </Button>
        )}
      </div>
    </section>
  )
}

export function FormsSkeleton() {
  return (
    <div className="flex flex-col gap-2" role="status" aria-label="Loading your forms">
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
    </div>
  )
}

function Form({ form }: { form: FilledForm }) {
  const employer = employerOf(form.siteKey)
  const answers = form.fields.filter((field) => field.finalValue !== "").length
  return (
    <details className="group">
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-muted [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-open:rotate-90" />
        <span className="min-w-0 flex-1">
          <SafeText text={employer ?? form.siteKey} max={120} lines={1} className="font-medium" />
          {employer && <SafeText text={form.siteKey} max={120} lines={1} className="text-muted-foreground text-sm" />}
        </span>
        <span className="flex shrink-0 flex-col items-end text-muted-foreground text-sm">
          <Time value={form.filledAt} className="text-right" />
          <span className="tabular-nums">
            {answers} {answers === 1 ? "answer" : "answers"}
          </span>
        </span>
      </summary>
      <div className="flex flex-col gap-4 border-t px-4 py-4 text-sm">
        {form.fields.length > 0 && (
          <dl className="grid gap-4">
            {form.fields.map((field) => (
              <Answer key={field.id} field={field} />
            ))}
          </dl>
        )}
        {form.hidden > 0 && (
          <p className="text-muted-foreground">
            {form.hidden} private {form.hidden === 1 ? "field is" : "fields are"} not shown.
          </p>
        )}
      </div>
    </details>
  )
}

function Answer({ field }: { field: FilledField }) {
  const replaced = field.filledValue !== "" && (field.outcome === "corrected" || field.outcome === "cleared")
  return (
    <div className="grid gap-1 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-4">
      <dt className="text-muted-foreground">
        <SafeText text={field.label} />
      </dt>
      <dd className="min-w-0">
        <SafeText text={clipped(field.finalValue)} max={VALUE_MAX} className="line-clamp-none" />
        <p className="mt-1 text-muted-foreground text-xs">{outcomeText(field)}</p>
        {replaced && (
          <div className="mt-1 text-muted-foreground text-xs">
            skiffr had filled: <SafeText text={clipped(field.filledValue)} max={VALUE_MAX} />
          </div>
        )}
      </dd>
    </div>
  )
}
