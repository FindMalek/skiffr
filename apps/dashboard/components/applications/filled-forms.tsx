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
import { useState } from "react"
import { SafeText } from "@/components/answers/safe-text"
import { Time } from "@/components/time"
import { employerOf, FORMS_PAGE, outcomeText } from "@/lib/filled-forms"
import { SaveFormDialog } from "./save-form-dialog"

const VALUE_MAX = 2_000
const clipped = (value: string) => (value.length >= LEARNING_AUTOFILL_VALUE_MAX ? `${value}…` : value)

export function FilledForms() {
  const [saving, setSaving] = useState<FilledForm | null>(null)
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
            <EmptyTitle>No forms to save</EmptyTitle>
            <EmptyDescription>
              A form you fill with the extension and send shows up here, with its answers, for 90 days.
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
    <section aria-label="Filled, not saved" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="font-heading font-semibold text-lg">Filled, not saved</h2>
        <p className="max-w-prose text-muted-foreground text-sm">
          skiffr cannot tell whether you sent a form. Save the ones you sent: they count as applications and keep their
          answers. The others are kept for 90 days.
        </p>
      </div>
      <ul className="divide-y rounded-lg border">
        {forms.map((form) => (
          <li key={form.id}>
            <Form form={form} onSave={() => setSaving(form)} />
          </li>
        ))}
      </ul>
      {failure}
      <SaveFormDialog form={saving} onClose={() => setSaving(null)} />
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

function Form({ form, onSave }: { form: FilledForm; onSave: () => void }) {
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
        <Answers fields={form.fields} hidden={form.hidden} />
        <Button className="self-start" onClick={onSave}>
          Save as application
        </Button>
      </div>
    </details>
  )
}

export function Answers({ fields, hidden }: { fields: FilledField[]; hidden: number }) {
  return (
    <>
      {fields.length > 0 && (
        <dl className="grid gap-4">
          {fields.map((field) => (
            <Answer key={field.id} field={field} />
          ))}
        </dl>
      )}
      {hidden > 0 && (
        <p className="text-muted-foreground">
          {hidden} private {hidden === 1 ? "field is" : "fields are"} not shown.
        </p>
      )}
    </>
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
