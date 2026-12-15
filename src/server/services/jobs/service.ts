import "server-only";
import type { ClientSession, Types } from "mongoose";
import type { JobStatus } from "@/lib/domain/enums";
import { MAX_AMOUNT_MINOR, toMinor } from "@/lib/money";
import { uniqueSlug } from "@/lib/slug";
import { JOB_BUDGET_MIN_RUPEES, type JobFormValues, type UpdateJobValues } from "@/lib/validation/jobs";
import { recordAudit } from "@/server/audit";
import type { Actor } from "@/server/auth/viewer";
import { assertCanOpenJob } from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toObjectId } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, EmailNotVerifiedError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { ClientProfileModel } from "@/server/models/client-profile";
import { JobModel, type JobAttrs } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { ProposalModel } from "@/server/models/proposal";
import { notify } from "@/server/notifications";
import { assertNotSampleAccount, assertSameDataRealm } from "@/server/security/demo-guard";
import { getCategoryById, getSkillsByIds } from "@/server/services/taxonomy";
import { invalidatePublicStatsCache } from "@/server/services/public/job-stats";
import { attachFileContext, getOwnedFileRefs, type FileRefDTO } from "@/server/storage";
import {
  ACTIVE_PROPOSAL_STATUSES,
  CHANGED_UNDERNEATH,
  EDITABLE_JOB_STATUSES,
  assertPermission,
  clientDisplayName,
  toFileRefAttrs,
} from "./shared";
import type { RetireListingsResult } from "./types";

/**
 * Job lifecycle (F4, docs/ARCHITECTURE.md §8 jobs, §22).
 *
 *   DRAFT ──publish──▶ OPEN ◀──reopen── PAUSED / CLOSED
 *                       │ pause ▲          ▲
 *                       ▼       │ close    │
 *                     PAUSED ───┴──────────┘
 *   OPEN / PAUSED / CLOSED ──recordHire (hiredCount ≥ freelancersNeeded)──▶ FILLED (final)
 *
 * Every transition is a conditional update on the current status: a request
 * that lost a race gets a ConflictError instead of overwriting a newer state.
 * Publishing and reopening count against the member's open-job limit
 * (`assertCanOpenJob`); the action wrapper enforces membership itself.
 */

type LeanJob = LeanDocument<JobAttrs>;

export interface JobMutationResult {
  jobId: string;
  slug: string;
  status: JobStatus;
}

const BUDGET_MIN_MINOR = toMinor(JOB_BUDGET_MIN_RUPEES);

const MATERIAL_FIELD_LABELS = {
  title: "title",
  description: "description",
  budget: "budget",
  scope: "scope",
  skills: "skills",
  visibility: "visibility",
} as const;
type MaterialField = keyof typeof MATERIAL_FIELD_LABELS;

function jobNotFound(): NotFoundError {
  return new NotFoundError("Job not found.");
}

function assertVerifiedEmail(actor: Actor, message: string): void {
  if (!actor.emailVerified) throw new EmailNotVerifiedError(message);
}

/** The actor's own job (not deleted). Other people's jobs read as missing, never as forbidden. */
async function loadOwnedJob(actor: Actor, jobId: string, session: ClientSession | null = null): Promise<LeanJob> {
  if (!isObjectIdString(jobId)) throw jobNotFound();
  await connectDB();
  const job = await JobModel.findOne({ _id: toObjectId(jobId), deletedAt: null })
    .session(session)
    .lean<LeanJob>();
  if (!job || job.client.toHexString() !== actor.id) throw jobNotFound();
  assertSameDataRealm(actor, job);
  return job;
}

function assertNotRemoved(job: Pick<LeanJob, "moderation">): void {
  if (job.moderation?.status === "REMOVED") {
    throw new ForbiddenError("FORGE removed this job for breaking the marketplace rules, so it can't be changed or reopened.");
  }
}

function assertBudget(input: Pick<JobFormValues, "budgetMin" | "budgetMax">): void {
  const fieldErrors: Record<string, string[]> = {};
  for (const field of ["budgetMin", "budgetMax"] as const) {
    const value = input[field];
    if (!Number.isInteger(value) || value < BUDGET_MIN_MINOR || value > MAX_AMOUNT_MINOR) {
      fieldErrors[field] = ["Enter an amount from ₹100 to ₹1,00,00,000."];
    }
  }
  if (!fieldErrors.budgetMax && !fieldErrors.budgetMin && input.budgetMin > input.budgetMax) {
    fieldErrors.budgetMax = ["The maximum must be at least the minimum."];
  }
  if (Object.keys(fieldErrors).length > 0) throw new ValidationError(undefined, fieldErrors);
}

/**
 * The category and skills, checked against the taxonomy: new choices must be
 * active; values the job already had stay allowed after an admin retires them.
 */
async function resolveTaxonomy(
  input: Pick<JobFormValues, "categoryId" | "skillIds">,
  existing: Pick<LeanJob, "category" | "skills"> | null = null,
): Promise<{ category: Types.ObjectId; skills: Types.ObjectId[] }> {
  const category = await getCategoryById(input.categoryId);
  const keepsCategory = existing?.category.toHexString() === category?.id;
  if (!category || (!category.isActive && !keepsCategory)) {
    throw new ValidationError(undefined, { categoryId: ["Choose a category from the list."] });
  }

  const wanted = [...new Set(input.skillIds.map((id) => id.toLowerCase()))];
  if (wanted.length < 1) throw new ValidationError(undefined, { skillIds: ["Add at least one skill."] });
  if (wanted.length > 15) throw new ValidationError(undefined, { skillIds: ["Choose at most 15 skills."] });
  const existingSkills = new Set((existing?.skills ?? []).map((id) => id.toHexString()));
  const found = new Map((await getSkillsByIds(wanted)).map((skill) => [skill.id, skill]));
  for (const id of wanted) {
    const skill = found.get(id);
    if (!skill || (!skill.isActive && !existingSkills.has(id))) {
      throw new ValidationError(undefined, { skillIds: ["One of the skills is no longer offered. Remove it and choose another."] });
    }
  }
  return { category: toObjectId(category.id), skills: wanted.map(toObjectId) };
}

async function resolveAttachments(actor: Actor, ids: readonly string[]): Promise<FileRefDTO[]> {
  if (ids.length > 5) throw new ValidationError(undefined, { attachmentIds: ["Attach at most 5 files."] });
  return getOwnedFileRefs(actor, ids, { purposes: ["JOB_ATTACHMENT"], field: "attachmentIds" });
}

function jobContent(input: JobFormValues, taxonomy: { category: Types.ObjectId; skills: Types.ObjectId[] }, attachments: FileRefDTO[]) {
  return {
    title: input.title.trim(),
    description: input.description.trim(),
    category: taxonomy.category,
    skills: taxonomy.skills,
    budgetType: input.budgetType,
    budgetMin: input.budgetMin,
    budgetMax: input.budgetMax,
    experienceLevel: input.experienceLevel,
    duration: input.duration,
    engagement: input.engagement,
    freelancersNeeded: input.freelancersNeeded,
    visibility: input.visibility,
    attachments: attachments.map(toFileRefAttrs),
  };
}

function sameIds(a: readonly Types.ObjectId[], b: readonly Types.ObjectId[]): boolean {
  if (a.length !== b.length) return false;
  const left = new Set(a.map((id) => id.toHexString()));
  return b.every((id) => left.has(id.toHexString()));
}

function materialChanges(job: LeanJob, next: ReturnType<typeof jobContent>): MaterialField[] {
  const changed: MaterialField[] = [];
  if (job.title !== next.title) changed.push("title");
  if (job.description !== next.description) changed.push("description");
  if (job.budgetType !== next.budgetType || job.budgetMin !== next.budgetMin || job.budgetMax !== next.budgetMax) {
    changed.push("budget");
  }
  if (
    job.experienceLevel !== next.experienceLevel ||
    job.duration !== next.duration ||
    job.engagement !== next.engagement ||
    job.freelancersNeeded !== next.freelancersNeeded
  ) {
    changed.push("scope");
  }
  if (!sameIds(job.skills, next.skills) || job.category.toHexString() !== next.category.toHexString()) changed.push("skills");
  if (job.visibility !== next.visibility) changed.push("visibility");
  return changed;
}

function describeChanges(fields: readonly MaterialField[]): string {
  const labels = fields.map((field) => MATERIAL_FIELD_LABELS[field]);
  if (labels.length <= 1) return labels.join("");
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

async function activeApplicants(jobId: Types.ObjectId, session: ClientSession | null) {
  return ProposalModel.find({ job: jobId, status: { $in: ACTIVE_PROPOSAL_STATUSES } })
    .select({ _id: 1, freelancer: 1 })
    .session(session)
    .lean();
}

// Create and edit --------------------------------------------------------------------------

/**
 * A new job owned by the actor, saved as a draft or published at once.
 * Publishing needs a verified email and room under the open-job limit.
 */
export async function createJob(actor: Actor, input: JobFormValues, options: { publish: boolean }): Promise<JobMutationResult> {
  assertPermission(actor, "job.create", "Only client accounts can post jobs.");
  if (options.publish) {
    assertNotSampleAccount(actor, "publishJob");
    assertVerifiedEmail(actor, "Verify your email address to publish a job. You can save it as a draft meanwhile.");
    await assertCanOpenJob(actor);
  }
  assertBudget(input);
  const taxonomy = await resolveTaxonomy(input);
  const attachments = await resolveAttachments(actor, input.attachmentIds);
  const clientId = toObjectId(actor.id);
  const now = new Date();

  await connectDB();
  const job = await withTransaction(async (session) => {
    const [created] = await JobModel.create(
      [
        {
          ...jobContent(input, taxonomy, attachments),
          slug: uniqueSlug(input.title),
          client: clientId,
          status: options.publish ? "OPEN" : "DRAFT",
          publishedAt: options.publish ? now : null,
          isDemo: actor.isDemo,
        },
      ],
      { session: session ?? undefined },
    );
    if (!created) throw new Error("Job was not created.");
    await attachFileContext(actor, input.attachmentIds, { type: "JOB", id: created._id.toHexString() }, session);
    if (options.publish) {
      await ClientProfileModel.updateOne({ user: clientId }, { $inc: { jobsPosted: 1 } }, { session: session ?? undefined });
    }
    return created;
  });

  logger.info("jobs.created", { jobId: job._id.toHexString(), status: job.status });
  if (options.publish) publicListingsChanged();
  return { jobId: job._id.toHexString(), slug: job.slug, status: job.status };
}

/**
 * Edits a draft, open or paused job. Once anyone has applied the budget type
 * is fixed (their bids were made in it); applicants still in play hear about
 * material changes. `publish` also publishes a draft in the same step.
 */
export async function updateJob(actor: Actor, input: UpdateJobValues): Promise<JobMutationResult> {
  assertPermission(actor, "job.manage_own", "Only client accounts can edit jobs.");
  const job = await loadOwnedJob(actor, input.jobId);
  assertNotRemoved(job);
  if (!(EDITABLE_JOB_STATUSES as readonly JobStatus[]).includes(job.status)) {
    throw new ConflictError("Only draft, open and paused jobs can be edited.");
  }
  if (job.status !== "DRAFT") assertNotSampleAccount(actor, "editListedJob");
  const publishing = input.publish && job.status === "DRAFT";
  if (publishing) {
    assertNotSampleAccount(actor, "publishJob");
    assertVerifiedEmail(actor, "Verify your email address to publish a job. You can save your changes as a draft meanwhile.");
    await assertCanOpenJob(actor);
  }

  const budgetTypeChanged = job.budgetType !== input.budgetType;
  if (budgetTypeChanged && (job.proposalCount > 0 || (await ProposalModel.exists({ job: job._id })))) {
    throw new ValidationError(undefined, {
      budgetType: ["The budget type can't change once freelancers have applied, because their bids use it."],
    });
  }
  assertBudget(input);
  const taxonomy = await resolveTaxonomy(input, job);
  const attachments = await resolveAttachments(actor, input.attachmentIds);
  const next = jobContent(input, taxonomy, attachments);
  const changes = job.status === "DRAFT" ? [] : materialChanges(job, next);
  const now = new Date();

  const updated = await withTransaction(async (session) => {
    const result = await JobModel.findOneAndUpdate(
      {
        _id: job._id,
        client: job.client,
        deletedAt: null,
        status: job.status,
        ...(budgetTypeChanged ? { proposalCount: 0 } : {}),
      },
      {
        $set: {
          ...next,
          ...(publishing ? { status: "OPEN", publishedAt: now, closedAt: null } : {}),
        },
      },
      { returnDocument: "after", session, runValidators: true },
    ).lean<LeanJob>();
    if (!result) throw new ConflictError(CHANGED_UNDERNEATH);

    await attachFileContext(actor, input.attachmentIds, { type: "JOB", id: job._id.toHexString() }, session);
    if (publishing) {
      await ClientProfileModel.updateOne({ user: job.client }, { $inc: { jobsPosted: 1 } }, { session: session ?? undefined });
    }
    if (changes.length > 0) {
      const applicants = await activeApplicants(job._id, session);
      const what = describeChanges(changes);
      for (const applicant of applicants) {
        await notify({
          userId: applicant.freelancer.toHexString(),
          type: "SYSTEM",
          title: "A job you applied to was updated",
          body: `The client changed the ${what} of "${result.title}". Check that your proposal still fits.`,
          link: `/dashboard/applications/${applicant._id.toHexString()}`,
          data: { jobId: job._id.toHexString(), proposalId: applicant._id.toHexString(), changes },
          email: { subject: `Updated job: ${result.title}`, category: "PROPOSALS" },
          session,
        });
      }
    }
    return result;
  });

  if (updated.status !== "DRAFT") publicListingsChanged();
  return { jobId: updated._id.toHexString(), slug: updated.slug, status: updated.status };
}

// Status changes ---------------------------------------------------------------------------

/**
 * The public category counts and trending skills (`public:*` caches) read OPEN
 * jobs: drop them once a change to a job has committed, so the marketing pages
 * never wait out the TTL after a job is published, paused, closed, filled,
 * removed or deleted. Callers of `recordHire` and `retireUserListings` call it
 * after their own transaction commits.
 */
export function publicListingsChanged(): void {
  invalidatePublicStatsCache();
}

async function transition(
  job: LeanJob,
  from: readonly JobStatus[],
  set: Record<string, unknown>,
  session: ClientSession | null,
): Promise<LeanJob> {
  const updated = await JobModel.findOneAndUpdate(
    { _id: job._id, client: job.client, deletedAt: null, status: { $in: from } },
    { $set: set },
    { returnDocument: "after", session },
  ).lean<LeanJob>();
  if (!updated) throw new ConflictError(CHANGED_UNDERNEATH);
  return updated;
}

/** DRAFT → OPEN. Counts against the open-job limit and marks the job's first publication. */
export async function publishJob(actor: Actor, jobId: string): Promise<JobMutationResult> {
  assertPermission(actor, "job.manage_own", "Only client accounts can publish jobs.");
  assertNotSampleAccount(actor, "publishJob");
  assertVerifiedEmail(actor, "Verify your email address to publish a job.");
  const job = await loadOwnedJob(actor, jobId);
  assertNotRemoved(job);
  if (job.status !== "DRAFT") throw new ConflictError("Only drafts can be published. This job is already live or closed.");
  const category = await getCategoryById(job.category.toHexString());
  if (!category?.isActive) {
    throw new ValidationError("This job's category is no longer offered. Edit the job and choose another category.");
  }
  await assertCanOpenJob(actor);

  const updated = await withTransaction(async (session) => {
    const result = await transition(job, ["DRAFT"], { status: "OPEN", publishedAt: new Date(), closedAt: null }, session);
    await ClientProfileModel.updateOne({ user: job.client }, { $inc: { jobsPosted: 1 } }, { session: session ?? undefined });
    return result;
  });
  publicListingsChanged();
  return { jobId: updated._id.toHexString(), slug: updated.slug, status: updated.status };
}

/** OPEN → PAUSED: hidden from search and closed to new proposals until reopened. */
export async function pauseJob(actor: Actor, jobId: string): Promise<JobMutationResult> {
  assertPermission(actor, "job.manage_own", "Only client accounts can pause jobs.");
  const job = await loadOwnedJob(actor, jobId);
  if (job.status !== "OPEN") throw new ConflictError("Only open jobs can be paused.");
  const updated = await withTransaction((session) => transition(job, ["OPEN"], { status: "PAUSED" }, session));
  publicListingsChanged();
  return { jobId: updated._id.toHexString(), slug: updated.slug, status: updated.status };
}

/** PAUSED or CLOSED → OPEN. Counts against the open-job limit again. */
export async function reopenJob(actor: Actor, jobId: string): Promise<JobMutationResult> {
  assertPermission(actor, "job.manage_own", "Only client accounts can reopen jobs.");
  assertVerifiedEmail(actor, "Verify your email address to reopen a job.");
  const job = await loadOwnedJob(actor, jobId);
  assertNotRemoved(job);
  if (job.status !== "PAUSED" && job.status !== "CLOSED") {
    throw new ConflictError(job.status === "FILLED" ? "This job is filled. Post a new job to hire again." : "Only paused and closed jobs can be reopened.");
  }
  if (job.hiredCount >= job.freelancersNeeded) {
    throw new ConflictError("Every position on this job is filled. Edit the number of freelancers needed or post a new job.");
  }
  await assertCanOpenJob(actor);
  const updated = await withTransaction((session) =>
    transition(job, ["PAUSED", "CLOSED"], { status: "OPEN", closedAt: null }, session),
  );
  publicListingsChanged();
  return { jobId: updated._id.toHexString(), slug: updated.slug, status: updated.status };
}

/** OPEN or PAUSED → CLOSED. Freelancers whose proposals are still in play are told. */
export async function closeJob(actor: Actor, jobId: string): Promise<JobMutationResult> {
  assertPermission(actor, "job.manage_own", "Only client accounts can close jobs.");
  const job = await loadOwnedJob(actor, jobId);
  if (job.status !== "OPEN" && job.status !== "PAUSED") throw new ConflictError("Only open and paused jobs can be closed.");
  const clientName = await clientDisplayName(job.client);

  const updated = await withTransaction(async (session) => {
    const result = await transition(job, ["OPEN", "PAUSED"], { status: "CLOSED", closedAt: new Date() }, session);
    for (const applicant of await activeApplicants(job._id, session)) {
      await notify({
        userId: applicant.freelancer.toHexString(),
        type: "SYSTEM",
        title: "A job you applied to was closed",
        body: `${clientName} closed "${job.title}" and is no longer reviewing proposals for it.`,
        link: `/dashboard/applications/${applicant._id.toHexString()}`,
        data: { jobId: job._id.toHexString(), proposalId: applicant._id.toHexString() },
        email: { subject: `Job closed: ${job.title}`, category: "PROPOSALS" },
        session,
      });
    }
    return result;
  });
  publicListingsChanged();
  return { jobId: updated._id.toHexString(), slug: updated.slug, status: updated.status };
}

/** Permanently deletes a draft nobody has applied to. Anything else is closed instead. */
export async function deleteDraft(actor: Actor, jobId: string): Promise<void> {
  assertPermission(actor, "job.manage_own", "Only client accounts can delete jobs.");
  const job = await loadOwnedJob(actor, jobId);
  if (job.status !== "DRAFT") throw new ConflictError("Only drafts can be deleted. Close the job instead.");
  if (job.proposalCount > 0 || (await ProposalModel.exists({ job: job._id }))) {
    throw new ConflictError("This draft has proposals, so it can't be deleted.");
  }
  await withTransaction(async (session) => {
    const result = await JobModel.deleteOne(
      { _id: job._id, client: job.client, status: "DRAFT", proposalCount: 0 },
      { session: session ?? undefined },
    );
    if (result.deletedCount !== 1) throw new ConflictError(CHANGED_UNDERNEATH);
    await recordAudit({
      actor,
      action: "job.draft_deleted",
      targetType: "Job",
      targetId: job._id.toHexString(),
      metadata: { title: job.title },
      session,
    });
  });
  publicListingsChanged();
}

// Cross-domain (§22) -----------------------------------------------------------------------

/**
 * Called by the contracts service (F5) when a contract starts: increments
 * `hiredCount` and fills the job once every position is taken.
 */
export async function recordHire(jobId: string, session: ClientSession | null): Promise<void> {
  if (!isObjectIdString(jobId)) throw jobNotFound();
  await connectDB();
  const id = toObjectId(jobId);
  const job = await JobModel.findOneAndUpdate(
    { _id: id },
    { $inc: { hiredCount: 1 } },
    { returnDocument: "after", session },
  ).lean<LeanJob>();
  if (!job) throw jobNotFound();
  if (job.hiredCount < job.freelancersNeeded) return;
  await JobModel.updateOne(
    {
      _id: id,
      status: { $in: ["OPEN", "PAUSED", "CLOSED"] },
      $expr: { $gte: ["$hiredCount", "$freelancersNeeded"] },
    },
    { $set: { status: "FILLED", closedAt: job.closedAt ?? new Date() } },
    { session: session ?? undefined },
  );
}

/**
 * Takes a user's marketplace activity off the market.
 *
 * - PAUSE (suspension, F8): their OPEN jobs become PAUSED; everything else is
 *   left for when the account is restored.
 * - CLOSE (self-deactivation, F3; ban, F8): their OPEN, PAUSED and DRAFT jobs
 *   close, their SUBMITTED and SHORTLISTED proposals are withdrawn, invitations
 *   they received are declined and invitations they sent expire.
 *
 * No notifications are sent; the caller records the audit entry. Pass the
 * caller's session so this commits with the account change.
 */
export async function retireUserListings(
  userId: string,
  mode: "PAUSE" | "CLOSE",
  session: ClientSession | null = null,
): Promise<RetireListingsResult> {
  const result: RetireListingsResult = {
    jobsPaused: 0,
    jobsClosed: 0,
    proposalsWithdrawn: 0,
    invitationsDeclined: 0,
    invitationsExpired: 0,
  };
  if (!isObjectIdString(userId)) return result;
  await connectDB();
  const user = toObjectId(userId);
  const now = new Date();

  if (mode === "PAUSE") {
    const paused = await JobModel.updateMany(
      { client: user, status: "OPEN", deletedAt: null },
      { $set: { status: "PAUSED" } },
      { session: session ?? undefined },
    );
    result.jobsPaused = paused.modifiedCount;
    return result;
  }

  const closed = await JobModel.updateMany(
    { client: user, status: { $in: ["OPEN", "PAUSED", "DRAFT"] }, deletedAt: null },
    { $set: { status: "CLOSED", closedAt: now } },
    { session: session ?? undefined },
  );
  result.jobsClosed = closed.modifiedCount;

  const proposals = await ProposalModel.find({ freelancer: user, status: { $in: ACTIVE_PROPOSAL_STATUSES } })
    .select({ _id: 1, job: 1 })
    .session(session)
    .lean();
  for (const proposal of proposals) {
    const withdrawn = await ProposalModel.updateOne(
      { _id: proposal._id, status: { $in: ACTIVE_PROPOSAL_STATUSES } },
      { $set: { status: "WITHDRAWN" }, $push: { statusHistory: { status: "WITHDRAWN", at: now, by: user } } },
      { session: session ?? undefined },
    );
    if (withdrawn.modifiedCount !== 1) continue;
    result.proposalsWithdrawn += 1;
    await JobModel.updateOne({ _id: proposal.job, proposalCount: { $gt: 0 } }, { $inc: { proposalCount: -1 } }, { session: session ?? undefined });
  }

  const declined = await JobInvitationModel.updateMany(
    { freelancer: user, status: "PENDING" },
    { $set: { status: "DECLINED", respondedAt: now } },
    { session: session ?? undefined },
  );
  result.invitationsDeclined = declined.modifiedCount;

  const expired = await JobInvitationModel.updateMany(
    { client: user, status: "PENDING" },
    { $set: { status: "EXPIRED" } },
    { session: session ?? undefined },
  );
  result.invitationsExpired = expired.modifiedCount;
  return result;
}
