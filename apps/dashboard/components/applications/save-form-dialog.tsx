"use client"

import { JOB_SEARCH_MAX, SHORT_TEXT_MAX, URL_MAX } from "@skiffr/common/constants"
import { type FilledForm, jobClashSchema, savedJobSchema } from "@skiffr/common/schemas"
import { errorMessage } from "@skiffr/orpc/errors"
import { orpc } from "@skiffr/orpc/react"
import { Button } from "@skiffr/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@skiffr/ui/components/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@skiffr/ui/components/field"
import { Input } from "@skiffr/ui/components/input"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type ChangeEvent, type FocusEvent, type FormEvent, useDeferredValue, useState } from "react"
import { toast } from "sonner"
import { FieldMessage, SubmitButton, toSubmit } from "@/components/auth-fields"
import { employerOf } from "@/lib/filled-forms"
import { jobName } from "@/lib/queue"

const MATCHES = 5

type JobField = "company" | "title" | "url"
type Values = Record<JobField, string>
const FIELDS: readonly JobField[] = ["company", "title", "url"]
const PROBLEM: Record<JobField, string> = {
  company: "Enter the company.",
  title: "Enter the role.",
  url: "Enter the full public link, like https://example.com/jobs/1, or leave it empty.",
}

const parse = ({ title, company, url }: Values) =>
  savedJobSchema.safeParse({ title, company, ...(url.trim() ? { url } : {}) })

/** `onClose` names the form, so a save that ends late can't close the dialog of another one. */
export function SaveFormDialog({ form, onClose }: { form: FilledForm | null; onClose: (form: FilledForm) => void }) {
  return (
    <Dialog open={form !== null} onOpenChange={(open) => !open && form && onClose(form)}>
      {form && <SaveForm key={form.id} form={form} onClose={() => onClose(form)} />}
    </Dialog>
  )
}

function SaveForm({ form, onClose }: { form: FilledForm; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [values, setValues] = useState<Values>({ company: employerOf(form.siteKey) ?? "", title: "", url: "" })
  const [errors, setErrors] = useState<Partial<Values>>({})
  const search = useDeferredValue(values.company.trim().slice(0, JOB_SEARCH_MAX))
  const known = useQuery({
    ...orpc.jobs.list.queryOptions({ input: { q: search, limit: MATCHES } }),
    enabled: search.length > 1,
  })
  const save = useMutation({
    ...orpc.applications.save.mutationOptions(),
    onSuccess: () => {
      toast.success("Application saved")
      onClose()
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: orpc.applications.key() })
      void queryClient.invalidateQueries({ queryKey: orpc.jobs.key() })
    },
  })

  const problemOf = (field: JobField, next: Values) =>
    parse(next).error?.issues.some((issue) => issue.path[0] === field) ? PROBLEM[field] : undefined
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (save.isPending) return
    const parsed = parse(values)
    if (parsed.success) return save.mutate({ formId: form.id, ...parsed.data })
    setErrors(Object.fromEntries(FIELDS.map((field) => [field, problemOf(field, values)])))
    const first = FIELDS.find((field) => problemOf(field, values))
    if (first) document.getElementById(`save-${first}`)?.focus()
  }
  const bind = (field: JobField) => ({
    id: `save-${field}`,
    value: values[field],
    autoComplete: "off",
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby": errors[field] ? `save-${field}-error` : undefined,
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const { value } = event.target
      setValues((current) => ({ ...current, [field]: value }))
      setErrors((current) => ({ ...current, [field]: undefined }))
      if (!save.isPending) save.reset()
    },
    onBlur: (event: FocusEvent<HTMLInputElement>) => {
      if (!toSubmit(event)) setErrors((current) => ({ ...current, [field]: problemOf(field, values) }))
    },
  })
  const clash = jobClashSchema.safeParse(save.error)
  const found = search.length > 1 ? (known.data ?? []) : []
  const jobs = clash.success ? [clash.data.data.job] : found

  return (
    <DialogContent>
      <form onSubmit={submit} noValidate className="grid gap-4">
        <DialogHeader>
          <DialogTitle>Save as application</DialogTitle>
          <DialogDescription>
            The answers stay until you remove it. A new application counts on the day you filled the form.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="save-company">Company</FieldLabel>
            <Input {...bind("company")} maxLength={SHORT_TEXT_MAX} required />
            <FieldMessage id="save-company-error" error={errors.company} />
          </Field>
          {jobs.length > 0 && (
            <Field>
              <FieldDescription>Already in your jobs? Pick it, so it is not counted twice.</FieldDescription>
              <ul className="grid gap-2">
                {jobs.map((job) => (
                  <li key={job.id}>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-auto min-h-(--control-h) w-full justify-start whitespace-normal py-2 text-left"
                      disabled={save.isPending}
                      onClick={() => save.mutate({ formId: form.id, jobId: job.id })}
                    >
                      <span dir="auto">{jobName(job)}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="save-title">Role</FieldLabel>
            <Input {...bind("title")} maxLength={SHORT_TEXT_MAX} required />
            <FieldMessage id="save-title-error" error={errors.title} />
          </Field>
          <Field>
            <FieldLabel htmlFor="save-url">Job link (optional)</FieldLabel>
            <Input {...bind("url")} type="url" maxLength={URL_MAX} />
            <FieldMessage id="save-url-error" error={errors.url} />
          </Field>
        </FieldGroup>
        <p role="alert" className="min-h-0 text-destructive text-xs">
          {save.error && errorMessage(save.error)}
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <SubmitButton busy={save.isPending}>Save application</SubmitButton>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
