import { ORPCError } from "@orpc/server"
import { APPLICATION_STATUSES, FORM_JOB_SOURCE } from "@skiffr/common/constants"
import {
  applicationAnswersSchema,
  applicationInputSchema,
  applicationListSchema,
  applicationRowSchema,
  applicationSaveSchema,
  applicationSchema,
  applicationUpdateSchema,
  filledFormsSchema,
  fillSaveSchema,
  okSchema,
  pageInputSchema,
} from "@skiffr/common/schemas"
import { application, job } from "@skiffr/db"
import { and, desc, eq, getTableColumns, sql } from "drizzle-orm"
import { z } from "zod"
import { applicationAnswers, filledForms } from "../lib/filled-forms"
import { mine, orNotFound } from "../lib/owned"
import { lockApplications, saveApplication, saveFill } from "../lib/save-application"
import { protectedProcedure } from "../procedures"

/** Each funnel stage has its own timestamp, set the first time the application reaches it, in the order they are passed. */
const STAGE_COLUMN = {
  responded: "respondedAt",
  interview: "interviewAt",
  offer: "offerAt",
  rejected: "rejectedAt",
} as const

/** Moving back means the later stages never happened, and stats count by timestamp. A rejection keeps what came before it. */
function laterStages(status: (typeof APPLICATION_STATUSES)[number]) {
  const reached = APPLICATION_STATUSES.indexOf(status)
  return Object.fromEntries(
    APPLICATION_STATUSES.slice(reached + 1).flatMap((stage) =>
      stage === "applied" ? [] : [[STAGE_COLUMN[stage], null]],
    ),
  )
}

export const applicationsRouter = {
  list: protectedProcedure
    .route({
      method: "GET",
      path: "/applications",
      summary: "The signed-in user's applications",
      tags: ["applications"],
    })
    .input(applicationListSchema)
    .output(z.array(applicationRowSchema))
    .handler(({ context, input }) =>
      context.db
        .select({
          ...getTableColumns(application),
          job: { title: job.title, company: job.company, url: job.url, source: job.source },
        })
        .from(application)
        .innerJoin(job, eq(job.id, application.jobId))
        .where(
          and(eq(application.userId, context.user.id), input.status ? eq(application.status, input.status) : undefined),
        )
        .orderBy(desc(application.appliedAt), desc(application.id))
        .limit(input.limit)
        .offset(input.offset),
    ),

  filledForms: protectedProcedure
    .route({
      method: "GET",
      path: "/applications/filled-forms",
      summary: "The forms skiffr filled, newest first, with what was left in each field. Not proof that one was sent",
      tags: ["applications"],
    })
    .input(pageInputSchema)
    .output(filledFormsSchema)
    .handler(({ context, input }) => filledForms(context.db, context.user.id, context.now(), input)),

  save: protectedProcedure
    .route({
      method: "POST",
      path: "/applications/save",
      summary: "Save a filled form as an application, on the day it was filled. Saving it again returns the same one",
      tags: ["applications"],
    })
    .input(applicationSaveSchema)
    .output(applicationSchema)
    .handler(({ context, input }) => saveApplication(context.db, context.user.id, context.now(), input)),

  saveFill: protectedProcedure
    .route({
      method: "POST",
      path: "/applications/save-fill",
      summary: "Save what was just filled on a page as an application. Saving it again returns the same one",
      tags: ["applications"],
    })
    .input(fillSaveSchema)
    .output(z.object({ id: z.uuid(), answers: z.number() }))
    .handler(({ context, input }) => saveFill(context.db, context.user.id, context.now(), input)),

  answers: protectedProcedure
    .route({
      method: "GET",
      path: "/applications/{id}/answers",
      summary: "The answers recorded for one application",
      tags: ["applications"],
    })
    .input(z.object({ id: z.uuid() }))
    .output(applicationAnswersSchema)
    .handler(async ({ context, input }) => {
      const [row] = await context.db
        .select({ id: application.id })
        .from(application)
        .where(mine(application, context.user.id, input.id))
      orNotFound(row, "Application")
      return applicationAnswers(context.db, context.user.id, context.now(), input.id)
    }),

  create: protectedProcedure
    .route({
      method: "POST",
      path: "/applications",
      summary: "Record an application for a job and mark the job applied",
      tags: ["applications"],
    })
    .input(applicationInputSchema)
    .output(applicationSchema)
    .handler(async ({ context, input }) => {
      const now = context.now()
      return context.db.transaction(async (tx) => {
        const [marked] = await tx
          .update(job)
          .set({ status: "applied", updatedAt: now })
          .where(mine(job, context.user.id, input.jobId))
          .returning({ id: job.id })
        orNotFound(marked, "Job")
        const [row] = await tx
          .insert(application)
          .values({ ...input, userId: context.user.id, appliedAt: now })
          .onConflictDoNothing()
          .returning()
        if (!row) throw new ORPCError("CONFLICT", { message: "This job already has an application." })
        return row
      })
    }),

  update: protectedProcedure
    .route({
      method: "PATCH",
      path: "/applications/{id}",
      summary: "Move an application along the funnel",
      tags: ["applications"],
    })
    .input(applicationUpdateSchema)
    .output(applicationSchema)
    .handler(async ({ context, input: { id, status, ...patch } }) => {
      const now = context.now()
      const stage = status && status !== "applied" ? STAGE_COLUMN[status] : undefined
      const stamp = stage ? { [stage]: sql`coalesce(${application[stage]}, ${now.toISOString()}::timestamptz)` } : {}
      const [row] = await context.db
        .update(application)
        .set({
          ...patch,
          ...(status ? { status, ...laterStages(status) } : {}),
          ...stamp,
          updatedAt: now,
        })
        .where(mine(application, context.user.id, id))
        .returning()
      return orNotFound(row, "Application")
    }),

  remove: protectedProcedure
    .route({
      method: "DELETE",
      path: "/applications/{id}",
      summary:
        "Delete an application and put its job back in the queue. A job that was saved from a form is deleted with it",
      tags: ["applications"],
    })
    .input(z.object({ id: z.uuid() }))
    .output(okSchema)
    .handler(async ({ context, input }) => {
      await context.db.transaction(async (tx) => {
        await lockApplications(tx, context.user.id)
        const [row] = await tx
          .delete(application)
          .where(mine(application, context.user.id, input.id))
          .returning({ jobId: application.jobId })
        const { jobId } = orNotFound(row, "Application")
        const [form] = await tx
          .delete(job)
          .where(and(eq(job.id, jobId), eq(job.source, FORM_JOB_SOURCE)))
          .returning({ id: job.id })
        if (!form) await tx.update(job).set({ status: "queued", updatedAt: context.now() }).where(eq(job.id, jobId))
      })
      return { ok: true as const }
    }),
}
