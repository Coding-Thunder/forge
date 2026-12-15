import "server-only";
import type { QueryFilter } from "mongoose";
import {
  JOB_STATUSES,
  MODERATION_STATUSES,
  type JobStatus,
  type JobVisibility,
  type ModerationStatus,
} from "@/lib/domain/enums";
import type { PageParams, Paginated } from "@/lib/pagination";
import type { DataRealmFilter, JobModerationAction } from "@/lib/validation/admin";
import { searchParamEnum, searchParamObjectId, searchParamText, type SearchParamsRecord } from "@/lib/validation/common";
import { recordAudit } from "@/server/audit";
import { can } from "@/server/auth/rbac";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { paginateModel, type LeanDocument } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { CategoryModel } from "@/server/models/category";
import { JobModel, type JobAttrs } from "@/server/models/job";
import { notify } from "@/server/notifications";
import { assertCanModerate } from "@/server/security/demo-guard";
import { publicListingsChanged } from "@/server/services/jobs/service";
import {
  assertAdminPermission,
  containsPattern,
  loadUserRefs,
  parseDataRealm,
  realmFilter,
  userRefOrMissing,
  type AdminUserRefDTO,
  type AdminViewer,
} from "./shared";

/**
 * Job moderation (F8, admin.jobs.moderate). Flagging marks a job for review
 * and keeps it listed; removing hides it from every public list and search
 * (F2's public filter excludes REMOVED) and tells the client why; restoring
 * returns it to OK. Every change is audited with the reason.
 *
 * Real staff moderate sample jobs too (§17, `assertCanModerate`). The change
 * is made on the seeded document itself, so an insert-only seed run never
 * brings a removed sample back; sample clients are never notified.
 */

type LeanJob = LeanDocument<JobAttrs>;

export interface AdminJobFilters {
  q?: string;
  status?: JobStatus;
  moderation?: ModerationStatus;
  categoryId?: string;
  clientId?: string;
  realm: DataRealmFilter;
}

export function parseAdminJobFilters(query: SearchParamsRecord): AdminJobFilters {
  return {
    q: searchParamText(query.q, 120),
    status: searchParamEnum(query.status, JOB_STATUSES),
    moderation: searchParamEnum(query.moderation, MODERATION_STATUSES),
    categoryId: searchParamObjectId(query.category),
    clientId: searchParamObjectId(query.client),
    realm: parseDataRealm(query.data),
  };
}

export interface AdminJobListItemDTO {
  id: string;
  title: string;
  slug: string;
  status: JobStatus;
  visibility: JobVisibility;
  moderationStatus: ModerationStatus;
  moderationReason: string | null;
  moderatedAt: string | null;
  client: AdminUserRefDTO | null;
  categoryName: string | null;
  proposalCount: number;
  hiredCount: number;
  freelancersNeeded: number;
  publishedAt: string | null;
  createdAt: string;
  isDemo: boolean;
}

export async function listAdminJobs(
  viewer: AdminViewer,
  filters: AdminJobFilters,
  params: PageParams,
): Promise<Paginated<AdminJobListItemDTO>> {
  assertAdminPermission(viewer, "admin.jobs.moderate");
  await connectDB();
  const query: QueryFilter<JobAttrs> = { ...realmFilter(filters.realm), deletedAt: null };
  if (filters.q) query.title = containsPattern(filters.q);
  if (filters.status) query.status = filters.status;
  if (filters.moderation) query["moderation.status"] = filters.moderation;
  if (filters.categoryId) query.category = toObjectId(filters.categoryId);
  if (filters.clientId) query.client = toObjectId(filters.clientId);

  const page = await paginateModel(JobModel, query, {
    params,
    sort: { createdAt: -1 },
    projection: { description: 0, attachments: 0, skills: 0 },
    map: (job) => job,
  });
  const [clients, categories] = await Promise.all([
    loadUserRefs(page.items.map((job) => job.client)),
    CategoryModel.find({ _id: { $in: page.items.map((job) => job.category) } })
      .select({ name: 1 })
      .lean(),
  ]);
  const categoryNames = new Map(categories.map((category) => [category._id.toHexString(), category.name]));
  return {
    ...page,
    items: page.items.map((job) => ({
      id: job._id.toHexString(),
      title: job.title,
      slug: job.slug,
      status: job.status,
      visibility: job.visibility,
      moderationStatus: job.moderation?.status ?? "OK",
      moderationReason: job.moderation?.reason ?? null,
      moderatedAt: toIsoOrNull(job.moderation?.at),
      client: userRefOrMissing(clients, job.client),
      categoryName: categoryNames.get(job.category.toHexString()) ?? null,
      proposalCount: job.proposalCount ?? 0,
      hiredCount: job.hiredCount ?? 0,
      freelancersNeeded: job.freelancersNeeded ?? 1,
      publishedAt: toIsoOrNull(job.publishedAt),
      createdAt: toIso(job.createdAt),
      isDemo: Boolean(job.isDemo),
    })),
  };
}

interface ModerationTransition {
  from: readonly ModerationStatus[];
  to: ModerationStatus;
  audit: string;
  conflict: string;
}

const MODERATION_TRANSITIONS: Record<JobModerationAction, ModerationTransition> = {
  FLAG: { from: ["OK"], to: "FLAGGED", audit: "job.flagged", conflict: "This job is already flagged or removed." },
  REMOVE: { from: ["OK", "FLAGGED"], to: "REMOVED", audit: "job.removed", conflict: "This job was already removed." },
  RESTORE: { from: ["FLAGGED", "REMOVED"], to: "OK", audit: "job.restored", conflict: "This job is not flagged or removed." },
};

export interface ModerateJobResult {
  jobId: string;
  slug: string;
  moderationStatus: ModerationStatus;
  /** A seeded sample job: its client was not notified. */
  isDemo: boolean;
}

export async function moderateJob(
  actor: Actor,
  input: { jobId: string; action: JobModerationAction; reason: string },
): Promise<ModerateJobResult> {
  if (!can(actor.role, "admin.jobs.moderate")) throw new ForbiddenError();
  if (!isObjectIdString(input.jobId)) throw new NotFoundError("Job not found.");
  await connectDB();
  const job = await JobModel.findOne({ _id: toObjectId(input.jobId), deletedAt: null }).lean<LeanJob>();
  if (!job) throw new NotFoundError("Job not found.");
  const isDemo = Boolean(job.isDemo);
  assertCanModerate(actor, { isDemo });
  const transition = MODERATION_TRANSITIONS[input.action];
  const current = job.moderation?.status ?? "OK";
  if (!transition.from.includes(current)) throw new ConflictError(transition.conflict);
  const reason = input.reason.trim();
  const jobId = job._id.toHexString();
  const clientId = job.client.toHexString();

  await withTransaction(async (session) => {
    const updated = await JobModel.findOneAndUpdate(
      { _id: job._id, "moderation.status": { $in: [...transition.from] } },
      { $set: { moderation: { status: transition.to, reason, by: toObjectId(actor.id), at: new Date() } } },
      { returnDocument: "after", session },
    ).lean<LeanJob>();
    if (!updated) throw new ConflictError(transition.conflict);
    await recordAudit({
      actor,
      action: transition.audit,
      targetType: "job",
      targetId: jobId,
      targetUserId: clientId,
      metadata: { reason, from: current, to: transition.to, title: job.title, targetIsDemo: isDemo },
      session,
    });
    // Sample clients are not notified (§17): the notice would be a sample record outside any seeded batch.
    if (isDemo) return;
    if (transition.to === "REMOVED") {
      await notify({
        userId: clientId,
        type: "SYSTEM",
        title: "Your job was removed",
        body: `The FORGE team removed "${job.title}" from FORGE. It no longer appears in search. Reason: ${reason}`,
        link: `/client/jobs/${jobId}`,
        email: { subject: `Your job was removed: ${job.title}`, category: "ACCOUNT" },
        session,
      });
    } else if (current === "REMOVED") {
      await notify({
        userId: clientId,
        type: "SYSTEM",
        title: "Your job is visible again",
        body: `The FORGE team restored "${job.title}". It appears in search again while it is open.`,
        link: `/client/jobs/${jobId}`,
        email: { subject: `Your job is visible again: ${job.title}`, category: "ACCOUNT" },
        session,
      });
    }
  });

  publicListingsChanged();
  return { jobId, slug: job.slug, moderationStatus: transition.to, isDemo };
}
