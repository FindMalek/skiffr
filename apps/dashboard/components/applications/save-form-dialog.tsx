"use client"

import { SHORT_TEXT_MAX, URL_MAX } from "@skiffr/common/constants"
import { type ApplicationSave, applicationSaveSchema, type FilledForm, jobClashSchema } from "@skiffr/common/schemas"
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
import { type FormEvent, useDeferredValue, useState } from "react"
import { toast } from "sonner"
import { employerOf } from "@/lib/filled-forms"
import { jobName } from "@/lib/queue"

const MATCHES = 5

export function SaveFormDialog({ form, onClose }: { form: FilledForm | null; onClose: () => void }) {
  return (
    <Dialog open={form !== null} onOpenChange={(open) => !open && onClose()}>
      {form && <SaveForm key={form.id} form={form} onClose={onClose} />}
    </Dialog>
  )
}

function SaveForm({ form, onClose }: { form: FilledForm; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [title, setTitle] = useState("")
  const [company, setCompany] = useState(employerOf(form.siteKey) ?? "")
  const [url, setUrl] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  const search = useDeferredValue(company.trim())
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

  const send = (input: unknown) => {
    const parsed = applicationSaveSchema.safeParse(input)
    if (!parsed.success) return setProblem("Check the role, the company and the link.")
    setProblem(null)
    save.mutate(parsed.data satisfies ApplicationSave)
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    send({ formId: form.id, title, company, ...(url.trim() ? { url } : {}) })
  }
  const clash = jobClashSchema.safeParse(save.error)
  const found = search.length > 1 ? (known.data ?? []) : []
  const jobs = clash.success ? [clash.data.data.job] : found
  const message = problem ?? (save.error ? errorMessage(save.error) : null)

  return (
    <DialogContent>
      <form onSubmit={submit} className="grid gap-4">
        <DialogHeader>
          <DialogTitle>Save as application</DialogTitle>
          <DialogDescription>
            The answers stay until you remove it. A new application counts on the day you filled the form.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="save-company">Company</FieldLabel>
            <Input
              id="save-company"
              value={company}
              onChange={(event) => setCompany(event.target.value)}
              maxLength={SHORT_TEXT_MAX}
              required
              autoComplete="off"
            />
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
                      className="h-auto w-full justify-start whitespace-normal py-2 text-left"
                      disabled={save.isPending}
                      onClick={() => send({ formId: form.id, jobId: job.id })}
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
            <Input
              id="save-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={SHORT_TEXT_MAX}
              required
              autoComplete="off"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="save-url">Job link (optional)</FieldLabel>
            <Input
              id="save-url"
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              maxLength={URL_MAX}
              autoComplete="off"
            />
          </Field>
        </FieldGroup>
        <p role="alert" className="min-h-0 text-destructive text-xs">
          {message}
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save application"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
