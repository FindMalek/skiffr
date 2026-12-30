import { ORPCError } from "@orpc/server"
import { FORM_JOB_SOURCE, UNNAMED_JOB } from "@skiffr/common/constants"
import type { ApplicationSave, FillSave } from "@skiffr/common/schemas"
import { atsFromCanonicalId, canonicalizeJob, matchAts } from "@skiffr/common/utils"
import { application, type Db, fieldEvent, job } from "@skiffr/db"
import { and, eq, inArray, isNull, sql } from "drizzle-orm"
import { findForm } from "./filled-forms"
import { jobOfForm, queueJob } from "./jobs"
import { mine, orNotFound } from "./owned"

/** Two saves of one form would each see it unsaved, and a removal could take the job a save is about to use. */
export const lockApplications = (tx: Pick<Db, "execute">, userId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`applications:${userId}`}))`)

export function saveApplication(db: Db, userId: string, now: Date, input: ApplicationSave) {
  return db.transaction(async (tx) => {
    await lockApplications(tx, userId)
    const [event] = await tx
      .select({ id: fieldEvent.id, siteKey: fieldEvent.siteKey, applicationId: fieldEvent.applicationId })
      .from(fieldEvent)
      .where(mine(fieldEvent, userId, input.formId))
    if (event?.applicationId) {
      const [saved] = await tx
        .select()
        .from(application)
        .where(mine(application, userId, event.applicationId))
      if (saved) return saved
    }
    const form = event && (await findForm(tx, userId, now, event))
    if (!form) throw new ORPCError("NOT_FOUND", { message: "This form changed or is gone. Reload the page." })

    const target = await jobFor(tx, userId, { ...form, id: input.formId }, input)
    const row = await applicationFor(tx, userId, now, target, { siteKey: form.siteKey, appliedAt: form.filledAt })
    await linkForm(tx, userId, form, row.id)
    return row
  })
}

/** Saves what the person just sent, from the page. Unlike the save above a job they already have is taken: there is nobody to ask. */
export function saveFill(db: Db, userId: string, now: Date, input: FillSave) {
  return db.transaction(async (tx) => {
    await lockApplications(tx, userId)
    const [event] = await tx
      .select({ id: fieldEvent.id, siteKey: fieldEvent.siteKey, applicationId: fieldEvent.applicationId })
      .from(fieldEvent)
      .where(and(eq(fieldEvent.userId, userId), eq(fieldEvent.fillId, input.fillId)))
      .orderBy(sql`${fieldEvent.applicationId} is null`)
      .limit(1)
    const known = event?.applicationId ?? (await applicationOfFill(tx, userId, input.fillId))
    if (known) return { id: known, answers: await answersIn(tx, userId, known) }

    const form = event && (await findForm(tx, userId, now, event))
    const appliedAt = form?.filledAt ?? now
    const target = await postingFor(tx, userId, appliedAt, input)
    const row = await applicationFor(tx, userId, now, target, {
      siteKey: event?.siteKey ?? new URL(input.url).hostname,
      appliedAt,
    })
    await tx
      .update(application)
      .set({ fillIds: sql`array_append(${application.fillIds}, ${input.fillId}::uuid)`, updatedAt: now })
      .where(eq(application.id, row.id))
    if (form) await linkForm(tx, userId, form, row.id)
    return { id: row.id, answers: await answersIn(tx, userId, row.id) }
  })
}

export async function applicationOfFill(db: Pick<Db, "select">, userId: string, fillId: string) {
  const [saved] = await db
    .select({ id: application.id })
    .from(application)
    .where(and(eq(application.userId, userId), sql`${fillId}::uuid = any(${application.fillIds})`))
    .limit(1)
  return saved?.id ?? null
}

const answersIn = (tx: Tx, userId: string, applicationId: string) =>
  tx.$count(fieldEvent, and(eq(fieldEvent.userId, userId), eq(fieldEvent.applicationId, applicationId)))

const sameText = (a: string, b: string) => {
  const plain = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim()
  return plain(a) === plain(b)
}

/** A careers page can use one address for all its jobs, so a job they already have is this one only if its title is too. */
async function postingFor(tx: Tx, userId: string, at: Date, { fillId, title, company, url }: FillSave) {
  const { job: found, created } = await queueJob(tx, userId, { url, title, company, source: FORM_JOB_SOURCE }, at)
  if (created || atsFromCanonicalId(found.canonicalId) !== "other") return found
  const own = () => jobOfForm(tx, userId, { id: fillId, url, filledAt: at }, { title, company })
  if (title === UNNAMED_JOB) return own()
  if (sameText(found.title, title)) return found
  const twins = await tx
    .select()
    .from(job)
    .where(and(eq(job.userId, userId), eq(job.source, FORM_JOB_SOURCE)))
  const twin = twins.find(
    (other) =>
      canonicalizeJob(other.url).canonicalId === found.canonicalId &&
      sameText(other.title, title) &&
      sameText(other.company, company),
  )
  return twin ?? own()
}

async function applicationFor(
  tx: Tx,
  userId: string,
  now: Date,
  target: { id: string; canonicalId: string },
  { siteKey, appliedAt }: { siteKey: string; appliedAt: Date },
) {
  await tx.update(job).set({ status: "applied", updatedAt: now }).where(eq(job.id, target.id))
  await tx
    .insert(application)
    .values({ userId, jobId: target.id, ats: atsOf(target.canonicalId, siteKey), appliedAt })
    .onConflictDoNothing()
  const [saved] = await tx.select().from(application).where(eq(application.jobId, target.id))
  return orNotFound(saved, "Application")
}

async function linkForm(
  tx: Tx,
  userId: string,
  form: { filledAt: Date; keep: string[]; drop: string[] },
  applicationId: string,
) {
  // one time for all of them: without the replaced values nothing else would hold the form together after a removal
  if (form.keep.length > 0) {
    await tx
      .update(fieldEvent)
      .set({ applicationId, createdAt: form.filledAt })
      .where(and(eq(fieldEvent.userId, userId), inArray(fieldEvent.id, form.keep), isNull(fieldEvent.applicationId)))
  }
  // a private field must not outlive the 90 days by being saved, a replaced one would count twice in the stats, and
  // left alone either would show as a form of its own
  if (form.drop.length > 0) {
    await tx.delete(fieldEvent).where(and(eq(fieldEvent.userId, userId), inArray(fieldEvent.id, form.drop)))
  }
}

/** A job without a vendor link still has the site its form was on. A site key has no path, and some vendors need one. */
function atsOf(canonicalId: string, siteKey: string): string {
  const known = atsFromCanonicalId(canonicalId)
  return known === "other" ? (matchAts(`https://${siteKey}/jobs`) ?? known) : known
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0]

async function jobFor(
  tx: Tx,
  userId: string,
  form: { id: string; siteKey: string; filledAt: Date },
  input: ApplicationSave,
) {
  if ("jobId" in input) {
    const [existing] = await tx
      .select()
      .from(job)
      .where(mine(job, userId, input.jobId))
      .for("update")
    return orNotFound(existing, "Job")
  }
  const { title, company, url } = input
  if (!url) return jobOfForm(tx, userId, { ...form, url: `https://${form.siteKey}` }, { title, company })
  const { job: found, created } = await queueJob(
    tx,
    userId,
    { url, title, company, source: FORM_JOB_SOURCE },
    form.filledAt,
  )
  if (created) return found
  throw new ORPCError("CONFLICT", {
    message: "You already have a job with this link.",
    data: { job: { id: found.id, title: found.title, company: found.company } },
  })
}
