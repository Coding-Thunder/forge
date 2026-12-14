import "server-only";
import type { Types } from "mongoose";
import type { JobVisibility, ModerationStatus } from "@/lib/domain/enums";
import { pageSkip, paginated, type PageParams, type Paginated } from "@/lib/pagination";
import { can } from "@/server/auth/rbac";
import type { Actor, Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toObjectId } from "@/server/db/dto";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { JobModel } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { ProposalModel } from "@/server/models/proposal";
import { SavedJobModel } from "@/server/models/saved-job";
import { assertSameDataRealm } from "@/server/security/demo-guard";
import { getDemoVisibility } from "@/server/services/settings/demo";
import { canViewJob } from "./jobs";
import { boundedPageParams, JOB_CARD_PROJECTION, toJobCards, type RawJobCard } from "./listing";
import type { SavedJobDTO } from "./types";

/**
 * Saved jobs (docs/ARCHITECTURE.md §8 `savedJobs`, §17): freelancers keep a
 * private list of jobs. Saving is idempotent (unique `{ user, job }`), copies
 * `isDemo` from the job, follows the demo realm rule and accepts only open
 * jobs the freelancer can see; unsaving always succeeds.
 */

function assertCanManageSavedJobs(actor: Actor): void {
  if (actor.role !== "FREELANCER" || !can(actor.role, "saved_jobs.manage")) {
    throw new ForbiddenError("Only freelancers can save jobs.");
  }
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

/** Whether the freelancer was invited to or applied to each of `jobIds` (for invite-only jobs). */
async function invitedOrAppliedJobIds(freelancerId: Types.ObjectId, jobIds: readonly Types.ObjectId[]): Promise<Set<string>> {
  if (jobIds.length === 0) return new Set();
  const [invitations, proposals] = await Promise.all([
    JobInvitationModel.find({ freelancer: freelancerId, job: { $in: [...jobIds] } }).select({ job: 1 }).lean(),
    ProposalModel.find({ freelancer: freelancerId, job: { $in: [...jobIds] } }).select({ job: 1 }).lean(),
  ]);
  return new Set([...invitations, ...proposals].map((entry) => entry.job.toHexString()));
}

/** Saves an open job for the freelancer. Saving a job twice keeps one entry. */
export async function saveJob(actor: Actor, jobId: string): Promise<{ saved: true }> {
  assertCanManageSavedJobs(actor);
  if (!isObjectIdString(jobId)) throw new NotFoundError("This job is not available.");
  await connectDB();
  const [job, { demoMode }] = await Promise.all([
    JobModel.findById(toObjectId(jobId))
      .select({ status: 1, visibility: 1, moderation: 1, deletedAt: 1, isDemo: 1 })
      .lean(),
    getDemoVisibility(),
  ]);
  if (!job) throw new NotFoundError("This job is not available.");

  const userId = toObjectId(actor.id);
  const invitedOrApplied =
    job.visibility === "INVITE_ONLY" ? (await invitedOrAppliedJobIds(userId, [job._id])).has(job._id.toHexString()) : false;
  const visible = canViewJob(
    {
      status: job.status,
      visibility: job.visibility,
      moderationStatus: job.moderation?.status ?? "OK",
      deleted: Boolean(job.deletedAt),
      isDemo: job.isDemo === true,
    },
    { privileged: false, invitedOrApplied, demoMode },
  );
  if (!visible) throw new NotFoundError("This job is not available.");
  assertSameDataRealm(actor, { isDemo: job.isDemo === true });
  if (job.status !== "OPEN") throw new ConflictError("Only open jobs can be saved.");

  try {
    await SavedJobModel.updateOne(
      { user: userId, job: job._id },
      { $setOnInsert: { user: userId, job: job._id, isDemo: job.isDemo === true } },
      { upsert: true },
    );
  } catch (error) {
    // Two saves at once race on the unique index; the other one created the entry.
    if (!isDuplicateKeyError(error)) throw error;
  }
  return { saved: true };
}

/** Removes a job from the freelancer's saved jobs (whatever the job's state; nothing happens when it was not saved). */
export async function unsaveJob(actor: Actor, jobId: string): Promise<{ saved: false }> {
  assertCanManageSavedJobs(actor);
  if (!isObjectIdString(jobId)) return { saved: false };
  await connectDB();
  await SavedJobModel.deleteOne({ user: toObjectId(actor.id), job: toObjectId(jobId) });
  return { saved: false };
}

/** Ids (of `jobIds`) the viewer has saved, to show the saved state on job cards. */
export async function getSavedJobIds(viewer: Viewer | null, jobIds: readonly string[]): Promise<Set<string>> {
  if (!viewer || viewer.role !== "FREELANCER") return new Set();
  const ids = [...new Set(jobIds.filter(isObjectIdString))].map(toObjectId);
  if (ids.length === 0) return new Set();
  await connectDB();
  const saved = await SavedJobModel.find({ user: toObjectId(viewer.id), job: { $in: ids } }).select({ job: 1 }).lean();
  return new Set(saved.map((entry) => entry.job.toHexString()));
}

interface RawSavedJobCard extends RawJobCard {
  visibility: JobVisibility;
  moderationStatus?: ModerationStatus | null;
  deletedAt?: Date | null;
}

/**
 * The viewer's saved jobs, newest first, with each job as it is now. Jobs
 * that were deleted, removed by moderation or hidden (demo data while demo
 * mode is off) come back as `job: null` so they can still be unsaved.
 */
export async function listSavedJobs(viewer: Viewer, params: PageParams): Promise<Paginated<SavedJobDTO>> {
  const bounded = boundedPageParams(params);
  if (viewer.role !== "FREELANCER") return paginated([], 0, bounded);
  await connectDB();
  const userId = toObjectId(viewer.id);
  const filter = { user: userId };
  const [total, entries, { demoMode }] = await Promise.all([
    SavedJobModel.countDocuments(filter),
    SavedJobModel.find(filter).sort({ createdAt: -1, _id: -1 }).skip(pageSkip(bounded)).limit(bounded.pageSize).lean(),
    getDemoVisibility(),
  ]);
  if (entries.length === 0) return paginated([], total, bounded);

  const jobIds = entries.map((entry) => entry.job);
  const rawJobs = await JobModel.aggregate<RawSavedJobCard>([
    { $match: { _id: { $in: jobIds } } },
    { $project: { ...JOB_CARD_PROJECTION, visibility: 1, moderationStatus: "$moderation.status", deletedAt: 1 } },
  ]);
  const inviteOnlyIds = rawJobs.filter((job) => job.visibility === "INVITE_ONLY").map((job) => job._id);
  const [cards, invited] = await Promise.all([toJobCards(rawJobs), invitedOrAppliedJobIds(userId, inviteOnlyIds)]);
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const rawById = new Map(rawJobs.map((job) => [job._id.toHexString(), job]));

  const items = entries.map((entry): SavedJobDTO => {
    const jobId = entry.job.toHexString();
    const base = { id: entry._id.toHexString(), savedAt: toIso(entry.createdAt), jobId };
    const raw = rawById.get(jobId);
    const card = cardById.get(jobId);
    if (!raw || !card) return { ...base, job: null, viewable: false };
    const moderationStatus = raw.moderationStatus ?? "OK";
    const isDemo = raw.isDemo === true;
    if (raw.deletedAt || moderationStatus === "REMOVED" || (isDemo && !demoMode)) return { ...base, job: null, viewable: false };
    const viewable = canViewJob(
      { status: raw.status, visibility: raw.visibility, moderationStatus, deleted: false, isDemo },
      { privileged: false, invitedOrApplied: invited.has(jobId), demoMode },
    );
    return { ...base, job: card, viewable };
  });
  return paginated(items, total, bounded);
}
