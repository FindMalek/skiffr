"use client"

import { Input } from "@skiffr/ui/components/input"
import { cn } from "@skiffr/ui/lib/utils"
import { CircleAlertIcon } from "lucide-react"
import { type ComponentProps, createContext, type ReactNode, use } from "react"
import type { ProfileForm } from "@/lib/profile-form"
import type { ProfileSectionId } from "./section-nav"

/** DOM ids of the controls are `profile-<id>`, so the error summary and the focus-first-error step can find them. */
export const FIELD_PREFIX = "profile-"
export const fieldId = (id: string): string => `${FIELD_PREFIX}${id}`

type Ctx = {
  form: ProfileForm
  set: <K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) => void
  /** The message to show for a control: only after it was left or after a save attempt. */
  errorFor: (id: string) => string | undefined
}

export const ProfileFormContext = createContext<Ctx | null>(null)

export function useProfileForm(): Ctx {
  const ctx = use(ProfileFormContext)
  if (!ctx) throw new Error("ProfileFormContext is missing")
  return ctx
}

type ControlProps = { id: string; "aria-invalid": true | undefined; "aria-describedby": string | undefined }

/**
 * Label above the control, helper below, the error replaces nothing: it sits under the helper and both are tied to the
 * control with `aria-describedby` (DESIGN.md 4.4). `group` renders a text label for a radio group or select, which a
 * `<label for>` cannot name.
 */
export function ProfileField({
  id,
  label,
  help,
  group = false,
  className,
  children,
}: {
  id: string
  label: string
  help?: string
  group?: boolean
  className?: string
  children: (props: ControlProps & { labelledBy: string }) => ReactNode
}) {
  const { errorFor } = useProfileForm()
  const dom = fieldId(id)
  const error = errorFor(id)
  const labelId = `${dom}-label`
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      {group ? (
        <span id={labelId} className="font-medium text-sm leading-snug">
          {label}
        </span>
      ) : (
        <label htmlFor={dom} id={labelId} className="font-medium text-sm leading-snug">
          {label}
        </label>
      )}
      {children({
        id: dom,
        labelledBy: labelId,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": [help && `${dom}-help`, error && `${dom}-error`].filter(Boolean).join(" ") || undefined,
      })}
      {help ? (
        <p id={`${dom}-help`} className="text-muted-foreground text-xs leading-normal">
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={`${dom}-error`} className="flex items-start gap-1.5 text-destructive text-xs leading-normal">
          <CircleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  )
}

type TextKey = {
  [K in keyof ProfileForm]: ProfileForm[K] extends string ? K : never
}[keyof ProfileForm]

export function TextField({
  name,
  label,
  help,
  className,
  ...input
}: { name: TextKey; label: string; help?: string } & Omit<
  ComponentProps<typeof Input>,
  "value" | "onChange" | "name" | "id"
>) {
  const { form, set } = useProfileForm()
  return (
    <ProfileField id={name} label={label} help={help} className={className}>
      {({ labelledBy: _labelledBy, ...control }) => (
        <Input
          {...control}
          name={name}
          value={form[name]}
          onChange={(event) => set(name, event.target.value as never)}
          {...input}
        />
      )}
    </ProfileField>
  )
}

/** One block of the settings form: title, what it is for and who can see it, then the controls. `id` is the target of the section nav. */
export function ProfileGroup({
  id,
  title,
  description,
  children,
}: {
  id: ProfileSectionId
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-description`}
      className="flex flex-col gap-5 border-b py-8 first:pt-0"
    >
      <div className="flex max-w-prose flex-col gap-1">
        <h2 id={`${id}-title`} className="font-heading font-semibold text-base">
          {title}
        </h2>
        <p id={`${id}-description`} className="text-muted-foreground text-sm">
          {description}
        </p>
      </div>
      {children}
    </section>
  )
}
