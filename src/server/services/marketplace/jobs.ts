import "server-only";
import type { Types } from "mongoose";
import type { JobStatus, JobVisibility, ModerationStatus } from "@/lib/domain/enums";
import { paginated, type PageParams, type Paginated } from "@/lib/pagination";
import { isValidSlug } from "@/lib/slug";
import type { JobSearchFilters, JobSearchQuery } from "@/lib/validation/marketplace";
import { isAdminRole } from "@/server/auth/rbac";
import type { Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { toId, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { logger } from "@/server/logger";
import { ClientProfileModel } from "@/server/models/client-profile";
import { ContractModel } from "@/server/models/contract";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { JobModel, type JobAttrs } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { ProposalModel } from "@/server/models/proposal";
import { SavedJobModel } from "@/server/models/saved-job";
import { UserModel } from "@/server/models/user";
import { consumeRateLimit } from "@/server/security/rate-limit";
import { getDemoVisibility } from "@/server/services/settings/demo";
import {
  boundedLimit,
  boundedPageParams,
  JOB_SORT_SPECS,
  jobSearchFilter,
  MATCH_SCORE_SORT,
  matchScoreStage,
  publicJobBaseFilter,
  publicJobFilter,
  queryJobCardPage,
  queryJobCards,
  resolveTaxonomyFilters,
  taxonomyLookup,
  type JobFilter,
} from "./listing";
import { clientDisplayName, excerptOf, isSafeFileUrl, safeImageUrl, textOrNull } from "./mappers";
import type { JobCardDTO, JobClientDTO, JobDetailDTO, JobPageDTO, JobViewerStateDTO, RecommendedJobsPage } from "./types";

/**
 * Job search, recommendations and the job page (docs/ARCHITECTURE.md §8,
 * §17, §22, §24). Every listing applies the public listing rules (OPEN,
 * PUBLIC, not removed, not deleted) and demo visibility.
 */

/** Related jobs shown under a job. */
export const RELATED_JOBS_LIMIT = 4;
/** Most recent proposals of a freelancer considered when excluding applied jobs from recommendations. */
const APPLIED_JOBS_SCAN_LIMIT = 1_000;
/** Name shown when a job's client account no longer exists. */
const MISSING_CLIENT_NAME = "Former member";
/** Contract states that mean the client hired someone. */
const HIRED_CONTRACT_STATUSES = ["ACTIVE", "COMPLETED", "DISPUTED"] as const;

/**
 * Job views are counted at most once per viewer per job per UTC day: the
 * counter key is consumed through the shared rate-limit buckets (one hit per
 * day-aligned window), and `viewCount` is incremented only for the first hit.
 */
export const JOB_VIEW_WINDOW_SEC = 24 * 60 * 60;

// Search and lists -----------------------------------------------------------

/**
 * Member job search (§24 `/jobs`): full-text search on title and description
 * (relevance order when there is a query), the filters of `JobSearchQuery`
 * and offset pagination (page size at most 50).
 */
export async function searchJobs(_viewer: Viewer | null, query: JobSearchQuery): Promise<Paginated<JobCardDTO>> {
  const params = boundedPageParams(query);
  const [{ demoMode }, taxonomy] = await Promise.all([
    getDemoVisibility(),
    resolveTaxonomyFilters(query.category, query.skills),
  ]);
  if (taxonomy.unmatched) return paginated([], 0, params);
  const q = query.q?.trim() || undefined;
  const sort = query.sort === "relevance" && !q ? "newest" : query.sort;
  return queryJobCardPage({
    filter: { ...publicJobFilter(demoMode), ...jobSearchFilter({ ...query, q }, taxonomy) },
    sort: JOB_SORT_SPECS[sort],
    params,
    textScore: sort === "relevance",
  });
}

/** The newest publicly listed jobs (§22, for home, explore and dashboards). */
export async function listLatestJobs(_viewer: Viewer | null, limit: number): Promise<JobCardDTO[]> {
  const size = boundedLimit(limit);
  if (size === 0) return [];
  const { demoMode } = await getDemoVisibility();
  return queryJobCards({ filter: publicJobFilter(demoMode), sort: JOB_SORT_SPECS.newest, limit: size });
}

// Recommendations --------------------------------------------------------------

interface RecommendationPlan {
  filter: JobFilter;
  stages: ReturnType<typeof matchScoreStage>[];
  sort: Record<string, 1 | -1>;
  basis: RecommendedJobsPage["basis"];
}

/**
 * How to find jobs for a freelancer: open public jobs of the viewer's data
 * realm (demo accounts see demo jobs, real accounts real ones), without jobs
 * they already applied to, ranked by overlap with the profile's skills and
 * primary category. Without skills or a category, the newest jobs. Null when
 * nothing can be shown (a demo account while demo data is hidden).
 */
async function recommendationPlan(viewer: Viewer): Promise<RecommendationPlan | null> {
  const { demoMode } = await getDemoVisibility();
  if (viewer.isDemo && !demoMode) return null;
  await connectDB();

  const viewerId = toObjectId(viewer.id);
  const isFreelancer = viewer.role === "FREELANCER";
  const [profile, proposals] = isFreelancer
    ? await Promise.all([
        FreelancerProfileModel.findOne({ user: viewerId }).select({ skills: 1, primaryCategory: 1 }).lean(),
        ProposalModel.find({ freelancer: viewerId })
          .sort({ createdAt: -1 })
          .limit(APPLIED_JOBS_SCAN_LIMIT)
          .select({ job: 1 })
          .lean(),
      ])
    : [null, []];

  const filter: JobFilter = { ...publicJobBaseFilter(), isDemo: viewer.isDemo };
  if (proposals.length > 0) filter._id = { $nin: proposals.map((proposal) => proposal.job) };

  const skills = profile?.skills ?? [];
  const category = profile?.primaryCategory ?? null;
  if (skills.length === 0 && !category) {
    return { filter, stages: [], sort: JOB_SORT_SPECS.newest, basis: "recent" };
  }
  const anyOf: JobFilter[] = [];
  if (skills.length > 0) anyOf.push({ skills: { $in: skills } });
  if (category) anyOf.push({ category });
  return {
    filter: { ...filter, $or: anyOf },
    stages: [matchScoreStage(skills, category)],
    sort: MATCH_SCORE_SORT,
    basis: "profile",
  };
}

/**
 * Best matches for the freelancer, one page at a time (`/dashboard/jobs`),
 * optionally narrowed by the same filters as the job search.
 */
export async function listRecommendedJobs(
  viewer: Viewer,
  params: PageParams,
  filters?: JobSearchFilters,
): Promise<RecommendedJobsPage> {
  const bounded = boundedPageParams(params);
  const [plan, taxonomy] = await Promise.all([
    recommendationPlan(viewer),
    filters ? resolveTaxonomyFilters(filters.category, filters.skills) : Promise.resolve(null),
  ]);
  if (!plan) return { ...paginated<JobCardDTO>([], 0, bounded), basis: "profile" };
  if (taxonomy?.unmatched) return { ...paginated<JobCardDTO>([], 0, bounded), basis: plan.basis };
  const q = filters?.q?.trim() || undefined;
  const narrowed = filters && taxonomy ? jobSearchFilter({ ...filters, q }, taxonomy) : {};
  const page = await queryJobCardPage({
    filter: { ...plan.filter, ...narrowed },
    sort: plan.sort,
    params: bounded,
    extraStages: plan.stages,
  });
  return { ...page, basis: plan.basis };
}

/** Up to `limit` best matches for the freelancer (§22, for dashboards). */
export async function getRecommendedJobs(viewer: Viewer, limit: number): Promise<JobCardDTO[]> {
  const size = boundedLimit(limit);
  if (size === 0) return [];
  const plan = await recommendationPlan(viewer);
  if (!plan) return [];
  return queryJobCards({ filter: plan.filter, sort: plan.sort, limit: size, extraStages: plan.stages });
}

// Job page ---------------------------------------------------------------------

export interface JobAccessSubject {
  status: JobStatus;
  visibility: JobVisibility;
  moderationStatus: ModerationStatus;
  deleted: boolean;
  isDemo: boolean;
}

export interface JobAccessContext {
  /** The job's client or an admin. */
  privileged: boolean;
  /** The viewer was invited to the job or already applied. */
  invitedOrApplied: boolean;
  demoMode: boolean;
}

/**
 * Who can open a job page: OPEN, CLOSED and FILLED public jobs are visible to
 * members (closed ones with a notice); drafts, paused, removed and deleted
 * jobs only to their client and admins; invite-only jobs also to invited
 * freelancers (and those who applied); demo jobs while demo data is hidden
 * only to their client and admins.
 */
export function canViewJob(job: JobAccessSubject, context: JobAccessContext): boolean {
  if (context.privileged) return true;
  if (job.deleted || job.moderationStatus === "REMOVED") return false;
  if (job.status === "DRAFT" || job.status === "PAUSED") return false;
  if (job.isDemo && !context.demoMode) return false;
  if (job.visibility === "INVITE_ONLY" && !context.invitedOrApplied) return false;
  return true;
}

type LeanJob = JobAttrs & { _id: Types.ObjectId; createdAt: Date };

interface JobForViewer {
  job: LeanJob;
  viewerState: JobViewerStateDTO;
  demoMode: boolean;
}

/** The job for `slug` with what the viewer may know about it, or null when it does not exist or is hidden from them. */
async function findJobForViewer(viewer: Viewer | null, slug: string): Promise<JobForViewer | null> {
  const normalized = slug.trim().toLowerCase();
  if (!isValidSlug(normalized)) return null;
  await connectDB();
  const [job, { demoMode }] = await Promise.all([
    JobModel.findOne({ slug: normalized }).lean<LeanJob>(),
    getDemoVisibility(),
  ]);
  if (!job) return null;

  const isOwner = viewer !== null && job.client.toHexString() === viewer.id;
  const isAdmin = viewer !== null && isAdminRole(viewer.role);
  const freelancerId = viewer?.role === "FREELANCER" ? toObjectId(viewer.id) : null;
  const [proposal, invitation, saved] = freelancerId
    ? await Promise.all([
        ProposalModel.findOne({ job: job._id, freelancer: freelancerId }).select({ status: 1 }).lean(),
        JobInvitationModel.exists({ job: job._id, freelancer: freelancerId }),
        SavedJobModel.exists({ user: freelancerId, job: job._id }),
      ])
    : [null, null, null];

  const allowed = canViewJob(
    {
      status: job.status,
      visibility: job.visibility,
      moderationStatus: job.moderation?.status ?? "OK",
      deleted: Boolean(job.deletedAt),
      isDemo: job.isDemo === true,
    },
    { privileged: isOwner || isAdmin, invitedOrApplied: Boolean(invitation) || Boolean(proposal), demoMode },
  );
  if (!allowed) return null;

  return {
    job,
    demoMode,
    viewerState: {
      isOwner,
      isAdmin,
      proposal: proposal ? { id: toId(proposal._id), status: proposal.status } : null,
      invited: Boolean(invitation),
      saved: Boolean(saved),
    },
  };
}

async function loadJobClient(clientId: Types.ObjectId): Promise<JobClientDTO> {
  const [user, profile, jobsPosted, hires] = await Promise.all([
    UserModel.findById(clientId).select({ fullName: 1, avatar: 1, createdAt: 1 }).lean(),
    ClientProfileModel.findOne({ user: clientId })
      .select({ companyName: 1, location: 1, logo: 1, ratingAvg: 1, ratingCount: 1 })
      .lean(),
    JobModel.countDocuments({ client: clientId, publishedAt: { $ne: null }, deletedAt: null }),
    ContractModel.countDocuments({
      client: clientId,
      $or: [{ status: { $in: [...HIRED_CONTRACT_STATUSES] } }, { status: "CANCELLED", acceptedAt: { $ne: null } }],
    }),
  ]);
  const fullName = user?.fullName ?? MISSING_CLIENT_NAME;
  return {
    id: clientId.toHexString(),
    displayName: clientDisplayName(profile?.companyName, fullName),
    fullName,
    companyName: textOrNull(profile?.companyName),
    avatarUrl: safeImageUrl(user?.avatar),
    logoUrl: safeImageUrl(profile?.logo),
    city: textOrNull(profile?.location?.city),
    country: textOrNull(profile?.location?.country),
    ratingAvg: profile?.ratingAvg ?? 0,
    ratingCount: profile?.ratingCount ?? 0,
    jobsPosted,
    hires,
    memberSince: toIso(user?.createdAt ?? new Date()),
  };
}

/** Open jobs that share the job's category or skills, best overlap first. */
async function relatedJobs(job: LeanJob, demoMode: boolean): Promise<JobCardDTO[]> {
  const anyOf: JobFilter[] = [{ category: job.category }];
  if (job.skills.length > 0) anyOf.push({ skills: { $in: job.skills } });
  return queryJobCards({
    filter: { ...publicJobFilter(demoMode), _id: { $ne: job._id }, $or: anyOf },
    extraStages: [matchScoreStage(job.skills, job.category)],
    sort: MATCH_SCORE_SORT,
    limit: RELATED_JOBS_LIMIT,
  });
}

/**
 * Counts a view of the job page (best effort): never for the job's client,
 * admins, support view or signed-out requests, never across realms (§17: a
 * genuine member's view of a sample job, or a sample account's view of a
 * genuine one, is not added to its counter), and at most once per viewer per
 * job per UTC day (see `JOB_VIEW_WINDOW_SEC`). `updatedAt` is left alone.
 */
export async function recordJobView(
  viewer: Viewer | null,
  job: { id: string; isDemo: boolean },
  relation: { isOwner: boolean; isAdmin: boolean },
): Promise<boolean> {
  if (!viewer || viewer.supportView || relation.isOwner || relation.isAdmin) return false;
  if (job.isDemo !== viewer.isDemo) return false;
  try {
    const { allowed } = await consumeRateLimit(`job_view:${job.id}:${viewer.id}`, { limit: 1, windowSec: JOB_VIEW_WINDOW_SEC });
    if (!allowed) return false;
    await JobModel.updateOne({ _id: toObjectId(job.id) }, { $inc: { viewCount: 1 } }, { timestamps: false });
    return true;
  } catch (error) {
    logger.warn("marketplace.job_view_not_counted", { jobId: job.id, error });
    return false;
  }
}

function toJobDetail(job: LeanJob, client: JobClientDTO, taxonomy: Awaited<ReturnType<typeof taxonomyLookup>>): JobDetailDTO {
  return {
    id: job._id.toHexString(),
    slug: job.slug,
    title: job.title,
    description: job.description,
    excerpt: excerptOf(job.description),
    budgetType: job.budgetType,
    budgetMin: job.budgetMin,
    budgetMax: job.budgetMax,
    currency: "INR",
    experienceLevel: job.experienceLevel,
    duration: job.duration,
    engagement: job.engagement,
    freelancersNeeded: job.freelancersNeeded ?? 1,
    hiredCount: job.hiredCount ?? 0,
    status: job.status,
    visibility: job.visibility,
    moderation: { status: job.moderation?.status ?? "OK", reason: textOrNull(job.moderation?.reason) },
    deleted: Boolean(job.deletedAt),
    category: taxonomy.category(toId(job.category)) ?? { id: toId(job.category), name: "Other", slug: "" },
    skills: taxonomy.skills(job.skills.map((skill) => toId(skill))),
    attachments: (job.attachments ?? [])
      .filter((attachment) => isSafeFileUrl(attachment.url))
      .map((attachment) => ({
        fileId: toId(attachment.file),
        url: attachment.url,
        name: attachment.name,
        size: attachment.size,
        mimeType: attachment.mimeType,
      })),
    proposalCount: job.proposalCount ?? 0,
    publishedAt: toIsoOrNull(job.publishedAt),
    closedAt: toIsoOrNull(job.closedAt),
    createdAt: toIso(job.createdAt),
    isDemo: job.isDemo === true,
    client,
  };
}

/**
 * The job page (§24 `/jobs/[slug]`): the job, its client, the viewer's
 * relation to it and related jobs; null when the job does not exist or the
 * viewer may not see it (`canViewJob`). Counts the view (`recordJobView`).
 */
export async function getJobBySlug(viewer: Viewer | null, slug: string): Promise<JobPageDTO | null> {
  const found = await findJobForViewer(viewer, slug);
  if (!found) return null;
  const { job, viewerState, demoMode } = found;
  const [client, taxonomy, related] = await Promise.all([
    loadJobClient(job.client),
    taxonomyLookup([toId(job.category)], job.skills.map((skill) => toId(skill))),
    relatedJobs(job, demoMode),
    recordJobView(viewer, { id: job._id.toHexString(), isDemo: job.isDemo === true }, viewerState),
  ]);
  return { job: toJobDetail(job, client, taxonomy), viewerState, related };
}

/**
 * Title and summary of a job for page metadata, with the same access rules
 * as `getJobBySlug` and no side effects (no view is counted).
 */
export async function getJobMetadata(viewer: Viewer | null, slug: string): Promise<{ title: string; excerpt: string } | null> {
  const found = await findJobForViewer(viewer, slug);
  return found ? { title: found.job.title, excerpt: excerptOf(found.job.description, 160) } : null;
}
