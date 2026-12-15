import "server-only";
import type { PipelineStage, Types } from "mongoose";
import { PROPOSAL_STATUSES, type JobStatus, type ProposalStatus } from "@/lib/domain/enums";
import { rupeesInputFromMinor } from "@/lib/forms";
import { paginated, pageSkip, type PageParams, type Paginated } from "@/lib/pagination";
import { CLIENT_JOB_TAB_STATUSES, CLIENT_JOB_TABS, type ClientJobTab } from "@/lib/validation/jobs";
import type { Viewer } from "@/server/auth/viewer";
import { getEntitlements } from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { paginateModel, type LeanDocument, type SortSpec } from "@/server/db/pagination";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { JobModel, type JobAttrs } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { ProposalModel } from "@/server/models/proposal";
import { UserModel } from "@/server/models/user";
import { listedMemberStages } from "@/server/services/marketplace/listing";
import { getCategoryById, getSkillsByIds, listCategories, listSkills } from "@/server/services/taxonomy";
import { EDITABLE_JOB_STATUSES, toFileRefDTO } from "./shared";
import type {
  ClientJobDetailDTO,
  ClientJobListItemDTO,
  ClientJobTabCounts,
  InviteCandidateDTO,
  JobEditDTO,
  JobFormOptionsDTO,
  OpenJobAllowanceDTO,
} from "./types";

/**
 * Read models for the client's job screens (F4). Every function scopes reads
 * to the viewer's own jobs and has no side effects, so they are safe in
 * support view.
 */

type LeanJob = LeanDocument<JobAttrs>;

const TAB_SORT: Record<ClientJobTab, SortSpec> = {
  open: { publishedAt: -1 },
  drafts: { updatedAt: -1 },
  paused: { updatedAt: -1 },
  closed: { closedAt: -1, updatedAt: -1 },
};

const LIST_PROJECTION = { description: 0, attachments: 0, skills: 0 } as const;

function toListItem(job: LeanJob): ClientJobListItemDTO {
  return {
    id: job._id.toHexString(),
    slug: job.slug,
    title: job.title,
    status: job.status,
    visibility: job.visibility,
    moderationStatus: job.moderation?.status ?? "OK",
    budgetType: job.budgetType,
    budgetMin: job.budgetMin,
    budgetMax: job.budgetMax,
    proposalCount: job.proposalCount,
    hiredCount: job.hiredCount,
    freelancersNeeded: job.freelancersNeeded,
    createdAt: toIso(job.createdAt),
    updatedAt: toIso(job.updatedAt),
    publishedAt: toIsoOrNull(job.publishedAt),
    closedAt: toIsoOrNull(job.closedAt),
    isDemo: Boolean(job.isDemo),
  };
}

async function findOwnJob(viewer: Viewer, jobId: string): Promise<LeanJob | null> {
  if (!isObjectIdString(jobId)) return null;
  await connectDB();
  return JobModel.findOne({ _id: toObjectId(jobId), client: toObjectId(viewer.id), deletedAt: null }).lean<LeanJob>();
}

export function isClientJobTab(value: unknown): value is ClientJobTab {
  return typeof value === "string" && (CLIENT_JOB_TABS as readonly string[]).includes(value);
}

/** Jobs per tab of /client/jobs. */
export async function countClientJobsByTab(viewer: Viewer): Promise<ClientJobTabCounts> {
  await connectDB();
  const rows = await JobModel.aggregate<{ _id: JobStatus; n: number }>([
    { $match: { client: toObjectId(viewer.id), deletedAt: null } },
    { $group: { _id: "$status", n: { $sum: 1 } } },
  ]);
  const byStatus = new Map(rows.map((row) => [row._id, row.n]));
  const counts = { open: 0, drafts: 0, paused: 0, closed: 0 } satisfies ClientJobTabCounts;
  for (const tab of CLIENT_JOB_TABS) {
    counts[tab] = CLIENT_JOB_TAB_STATUSES[tab].reduce((sum, status) => sum + (byStatus.get(status) ?? 0), 0);
  }
  return counts;
}

/** One tab of the viewer's jobs, newest first, with the count of every tab. */
export async function getClientJobsPage(
  viewer: Viewer,
  tab: ClientJobTab,
  params: PageParams,
): Promise<{ page: Paginated<ClientJobListItemDTO>; counts: ClientJobTabCounts }> {
  await connectDB();
  const [page, counts] = await Promise.all([
    paginateModel(
      JobModel,
      { client: toObjectId(viewer.id), deletedAt: null, status: { $in: [...CLIENT_JOB_TAB_STATUSES[tab]] } },
      { params, sort: TAB_SORT[tab], projection: LIST_PROJECTION, map: toListItem },
    ),
    countClientJobsByTab(viewer),
  ]);
  return { page, counts };
}

/** The job overview of /client/jobs/[id]; null when the job is not the viewer's. */
export async function getClientJobDetail(viewer: Viewer, jobId: string): Promise<ClientJobDetailDTO | null> {
  const job = await findOwnJob(viewer, jobId);
  if (!job) return null;
  const [category, skills, statusRows, invitationsSent] = await Promise.all([
    getCategoryById(job.category.toHexString()),
    getSkillsByIds(job.skills.map((id) => id.toHexString())),
    ProposalModel.aggregate<{ _id: ProposalStatus; n: number }>([
      { $match: { job: job._id } },
      { $group: { _id: "$status", n: { $sum: 1 } } },
    ]),
    JobInvitationModel.countDocuments({ job: job._id }),
  ]);
  const proposalsByStatus = Object.fromEntries(PROPOSAL_STATUSES.map((status) => [status, 0])) as Record<ProposalStatus, number>;
  for (const row of statusRows) proposalsByStatus[row._id] = row.n;
  const removed = job.moderation?.status === "REMOVED";
  return {
    ...toListItem(job),
    description: job.description,
    category: category ? { id: category.id, name: category.name } : null,
    skills: skills.map((skill) => ({ id: skill.id, name: skill.name })),
    experienceLevel: job.experienceLevel,
    duration: job.duration,
    engagement: job.engagement,
    attachments: job.attachments.map(toFileRefDTO),
    viewCount: job.viewCount,
    moderationReason: job.moderation?.reason ?? null,
    proposalsByStatus,
    invitationsSent,
    canDelete: job.status === "DRAFT" && job.proposalCount === 0 && proposalsByStatus.WITHDRAWN === 0,
    canEdit: !removed && (EDITABLE_JOB_STATUSES as readonly JobStatus[]).includes(job.status) && (!viewer.isDemo || job.status === "DRAFT"),
  };
}

/** The job as form values for /client/jobs/[id]/edit; null when the job is not the viewer's. */
export async function getJobForEdit(viewer: Viewer, jobId: string): Promise<JobEditDTO | null> {
  const job = await findOwnJob(viewer, jobId);
  if (!job) return null;
  const hasProposals = job.proposalCount > 0 || Boolean(await ProposalModel.exists({ job: job._id }));
  const attachments = job.attachments.map(toFileRefDTO);
  return {
    id: job._id.toHexString(),
    slug: job.slug,
    title: job.title,
    status: job.status,
    isDemo: Boolean(job.isDemo),
    canEdit:
      job.moderation?.status !== "REMOVED" &&
      (EDITABLE_JOB_STATUSES as readonly JobStatus[]).includes(job.status) &&
      (!viewer.isDemo || job.status === "DRAFT"),
    hasProposals,
    attachments,
    values: {
      title: job.title,
      description: job.description,
      categoryId: job.category.toHexString(),
      skillIds: job.skills.map((id) => id.toHexString()),
      budgetType: job.budgetType,
      budgetMin: rupeesInputFromMinor(job.budgetMin),
      budgetMax: rupeesInputFromMinor(job.budgetMax),
      experienceLevel: job.experienceLevel,
      duration: job.duration,
      engagement: job.engagement,
      freelancersNeeded: String(job.freelancersNeeded),
      visibility: job.visibility,
      attachmentIds: attachments.map((file) => file.file),
    },
  };
}

/**
 * Categories and skills for the job form: everything active, plus the values
 * an existing job already uses (so an edit still shows a retired skill).
 */
export async function getJobFormOptions(include: { categoryId?: string; skillIds?: string[] } = {}): Promise<JobFormOptionsDTO> {
  const [allCategories, activeSkills, includedSkills] = await Promise.all([
    listCategories({ includeInactive: true }),
    listSkills(),
    include.skillIds?.length ? getSkillsByIds(include.skillIds) : Promise.resolve([]),
  ]);
  const categoryName = new Map(allCategories.map((category) => [category.id, category.name]));
  const categories = allCategories
    .filter((category) => category.isActive || category.id === include.categoryId)
    .map((category) => ({ id: category.id, name: category.name }));
  const seen = new Set<string>();
  const skills: JobFormOptionsDTO["skills"] = [];
  for (const skill of [...activeSkills, ...includedSkills]) {
    if (seen.has(skill.id)) continue;
    seen.add(skill.id);
    skills.push({ id: skill.id, name: skill.name, categoryId: skill.categoryId, categoryName: categoryName.get(skill.categoryId) ?? "Other" });
  }
  skills.sort((a, b) => a.categoryName.localeCompare(b.categoryName) || a.name.localeCompare(b.name));
  return { categories, skills };
}

/** Whether the viewer can publish or reopen one more job right now. */
export async function getOpenJobAllowance(viewer: Viewer): Promise<OpenJobAllowanceDTO> {
  const entitlements = await getEntitlements(viewer.id);
  return {
    hasAccess: entitlements.hasAccess,
    openJobsCount: entitlements.openJobsCount,
    openJobsLimit: entitlements.openJobsLimit,
    canOpen: entitlements.hasAccess && entitlements.openJobsCount < entitlements.openJobsLimit,
  };
}

// Invite candidates -----------------------------------------------------------------------

const INVITE_QUERY_MAX = 80;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface CandidateRow {
  user: Types.ObjectId;
  headline: string;
  hourlyRate: number;
  ratingAvg: number;
  ratingCount: number;
  jobsCompleted: number;
  skills: Types.ObjectId[];
  location?: { country?: string | null } | null;
  matchedSkills: number;
  account: { fullName: string; username: string | null; avatar: string | null };
}

export interface InviteCandidatesResult {
  job: { id: string; title: string; status: JobStatus; acceptingInvites: boolean };
  query: string;
  candidates: Paginated<InviteCandidateDTO>;
}

/**
 * Freelancers the viewer can invite to their job: public, active freelancer
 * profiles in the job's data realm, of members (`listedMemberStages`),
 * matching the search text (name, username or headline) or, without one,
 * sharing at least one of the job's skills.
 * Ranked by skills in common, then rating.
 */
export async function searchInviteCandidates(
  viewer: Viewer,
  jobId: string,
  options: { q?: string; params: PageParams },
): Promise<InviteCandidatesResult | null> {
  const job = await findOwnJob(viewer, jobId);
  if (!job) return null;
  const query = (options.q ?? "").trim().slice(0, INVITE_QUERY_MAX);
  const regex = query ? new RegExp(escapeRegex(query), "i") : null;

  const pipeline: PipelineStage[] = [
    {
      $match: {
        visibility: "PUBLIC",
        headline: { $gt: "" },
        isDemo: Boolean(job.isDemo),
        user: { $ne: job.client },
        ...(regex ? {} : { skills: { $in: job.skills } }),
      },
    },
    {
      $lookup: {
        from: UserModel.collection.collectionName,
        localField: "user",
        foreignField: "_id",
        as: "account",
        pipeline: [
          { $match: { role: "FREELANCER", status: "ACTIVE", deletedAt: null, username: { $type: "string" } } },
          { $project: { fullName: 1, username: 1, avatar: 1 } },
        ],
      },
    },
    { $unwind: "$account" },
    // Real freelancers only while their membership gives access, like the directory (§18).
    ...listedMemberStages(),
    ...(regex
      ? [{ $match: { $or: [{ headline: regex }, { "account.fullName": regex }, { "account.username": regex }] } }]
      : []),
    { $addFields: { matchedSkills: { $size: { $setIntersection: [{ $ifNull: ["$skills", []] }, job.skills] } } } },
    { $sort: { matchedSkills: -1, ratingAvg: -1, jobsCompleted: -1, _id: 1 } },
    {
      $facet: {
        items: [
          { $skip: pageSkip(options.params) },
          { $limit: options.params.pageSize },
          {
            $project: {
              user: 1,
              headline: 1,
              hourlyRate: 1,
              ratingAvg: 1,
              ratingCount: 1,
              jobsCompleted: 1,
              skills: 1,
              location: 1,
              matchedSkills: 1,
              account: 1,
            },
          },
        ],
        total: [{ $count: "n" }],
      },
    },
  ];

  await connectDB();
  const [facet] = await FreelancerProfileModel.aggregate<{ items: CandidateRow[]; total: { n: number }[] }>(pipeline);
  const rows = facet?.items ?? [];
  const total = facet?.total[0]?.n ?? 0;
  const userIds = rows.map((row) => row.user);
  const [invitations, proposals, skillDocs] = await Promise.all([
    JobInvitationModel.find({ job: job._id, freelancer: { $in: userIds } }).select({ freelancer: 1, status: 1, expiresAt: 1 }).lean(),
    ProposalModel.find({ job: job._id, freelancer: { $in: userIds } }).select({ freelancer: 1, status: 1 }).lean(),
    getSkillsByIds([...new Set(rows.flatMap((row) => row.skills.map((id) => id.toHexString())))]),
  ]);
  const now = Date.now();
  const invitationBy = new Map(
    invitations.map((invitation) => [
      invitation.freelancer.toHexString(),
      invitation.status === "PENDING" && invitation.expiresAt.getTime() <= now ? ("EXPIRED" as const) : invitation.status,
    ]),
  );
  const proposalBy = new Map(proposals.map((proposal) => [proposal.freelancer.toHexString(), proposal.status]));
  const skillName = new Map(skillDocs.map((skill) => [skill.id, skill.name]));
  const jobSkills = new Set(job.skills.map((id) => id.toHexString()));

  const items = rows.map((row): InviteCandidateDTO => {
    const id = row.user.toHexString();
    const ids = row.skills.map((skill) => skill.toHexString());
    const ordered = [...ids.filter((skill) => jobSkills.has(skill)), ...ids.filter((skill) => !jobSkills.has(skill))];
    return {
      id,
      fullName: row.account.fullName,
      username: row.account.username,
      avatarUrl: row.account.avatar ?? null,
      headline: row.headline || null,
      country: row.location?.country?.trim() || null,
      hourlyRate: row.hourlyRate,
      ratingAvg: row.ratingAvg,
      ratingCount: row.ratingCount,
      jobsCompleted: row.jobsCompleted,
      skills: ordered.flatMap((skill) => {
        const name = skillName.get(skill);
        return name ? [name] : [];
      }).slice(0, 5),
      matchedSkills: row.matchedSkills,
      invitationStatus: invitationBy.get(id) ?? null,
      proposalStatus: proposalBy.get(id) ?? null,
    };
  });

  return {
    job: {
      id: job._id.toHexString(),
      title: job.title,
      status: job.status,
      acceptingInvites: job.status === "OPEN" && job.moderation?.status !== "REMOVED",
    },
    query,
    candidates: paginated(items, total, options.params),
  };
}
