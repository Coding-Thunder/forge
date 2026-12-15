import "server-only";
import type { QueryFilter, Types } from "mongoose";
import { PROPOSAL_STATUSES, type ProposalStatus } from "@/lib/domain/enums";
import type { PageParams, Paginated } from "@/lib/pagination";
import { COMPARE_MAX, type ApplicantSort } from "@/lib/validation/jobs";
import type { ApplicantStatusFilter, FreelancerProposalTab } from "@/lib/validation/proposals";
import type { Viewer } from "@/server/auth/viewer";
import { getEntitlements } from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { paginateModel, type LeanDocument, type SortSpec } from "@/server/db/pagination";
import { JobModel, type JobAttrs } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { ProposalModel, type ProposalAttrs } from "@/server/models/proposal";
import { getCategoryById, getSkillsByIds } from "@/server/services/taxonomy";
import { excerptOf } from "@/server/services/marketplace/mappers";
import { getDemoVisibility } from "@/server/services/settings/demo";
import {
  ACTIVE_PROPOSAL_STATUSES,
  excerpt,
  loadClientSummaries,
  loadFreelancerSummaries,
  toFileRefDTO,
  type ClientSummary,
} from "@/server/services/jobs/shared";
import type {
  ApplicantDTO,
  ApplyBlockReason,
  ApplyContextDTO,
  ClientApplicationDTO,
  FreelancerProposalDetailDTO,
  FreelancerProposalListItemDTO,
  PortfolioOptionDTO,
  PortfolioRefDTO,
  ProposalJobRefDTO,
  ProposalReviewDTO,
} from "./types";

/**
 * Read models for proposals (F4): the client's applicant lists, review
 * drawer and comparison; the freelancer's applications and the apply page.
 * Reads are scoped to the viewer and have no side effects (safe in support
 * view). The client's private note is only ever returned to the client.
 */

type LeanProposal = LeanDocument<ProposalAttrs>;
type LeanJob = LeanDocument<JobAttrs>;

const APPLICANT_SORT_SPECS: Record<ApplicantSort, SortSpec> = {
  newest: { createdAt: -1 },
  bid_low: { bidAmount: 1, createdAt: -1 },
  bid_high: { bidAmount: -1, createdAt: -1 },
};

const PORTFOLIO_OPTIONS_LIMIT = 50;

function statusFilter(filter: ApplicantStatusFilter): QueryFilter<ProposalAttrs> {
  return filter === "all" ? { status: { $ne: "WITHDRAWN" } } : { status: filter };
}

// Applicants (client side) ------------------------------------------------------------------

type JobSkillContext = Pick<LeanJob, "_id" | "skills">;

/** Maps proposals of one or more of the client's jobs to applicant rows. */
async function toApplicants(proposals: readonly LeanProposal[], jobs: readonly JobSkillContext[]): Promise<ApplicantDTO[]> {
  if (proposals.length === 0) return [];
  const jobSkills = new Map(jobs.map((job) => [job._id.toHexString(), job.skills.map((id) => id.toHexString())]));
  const allSkillIds = [...new Set([...jobSkills.values()].flat())];
  const [freelancers, skills] = await Promise.all([
    loadFreelancerSummaries(proposals.map((proposal) => proposal.freelancer)),
    getSkillsByIds(allSkillIds),
  ]);
  const skillName = new Map(skills.map((skill) => [skill.id, skill.name]));

  return proposals.map((proposal) => {
    const freelancer = freelancers.get(proposal.freelancer.toHexString());
    const wanted = jobSkills.get(proposal.job.toHexString()) ?? [];
    const has = new Set(freelancer?.skillIds ?? []);
    const matched = wanted.filter((id) => has.has(id));
    return {
      id: proposal._id.toHexString(),
      jobId: proposal.job.toHexString(),
      status: proposal.status,
      bidAmount: proposal.bidAmount,
      bidType: proposal.bidType,
      deliveryDays: proposal.deliveryDays,
      coverLetterExcerpt: excerpt(proposal.coverLetter, 220),
      submittedAt: toIso(lastSubmittedAt(proposal)),
      updatedAt: toIso(proposal.updatedAt),
      freelancer: {
        id: proposal.freelancer.toHexString(),
        fullName: freelancer?.fullName ?? "Former member",
        username: freelancer?.username ?? null,
        avatarUrl: freelancer?.avatarUrl ?? null,
        headline: freelancer?.headline ?? null,
        country: freelancer?.country ?? null,
        ratingAvg: freelancer?.ratingAvg ?? 0,
        ratingCount: freelancer?.ratingCount ?? 0,
        jobsCompleted: freelancer?.jobsCompleted ?? 0,
        profileVisible: Boolean(freelancer && freelancer.username && freelancer.visibility === "PUBLIC" && freelancer.status === "ACTIVE"),
      },
      skillMatch: {
        matched: matched.length,
        total: wanted.length,
        names: matched.flatMap((id) => {
          const name = skillName.get(id);
          return name ? [name] : [];
        }),
      },
      hasNote: Boolean(proposal.clientNote),
      invited: Boolean(proposal.invitation),
      contractId: proposal.contract ? proposal.contract.toHexString() : null,
      isDemo: Boolean(proposal.isDemo),
    };
  });
}

/** When the proposal was last (re)submitted. */
function lastSubmittedAt(proposal: Pick<LeanProposal, "statusHistory" | "createdAt">): Date {
  for (let index = proposal.statusHistory.length - 1; index >= 0; index -= 1) {
    const entry = proposal.statusHistory[index];
    if (entry?.status === "SUBMITTED") return entry.at;
  }
  return proposal.createdAt;
}

async function findOwnJob(viewer: Viewer, jobId: string): Promise<LeanJob | null> {
  if (!isObjectIdString(jobId)) return null;
  await connectDB();
  return JobModel.findOne({ _id: toObjectId(jobId), client: toObjectId(viewer.id), deletedAt: null }).lean<LeanJob>();
}

/** A page of applicants for the viewer's job; null when the job is not theirs. */
export async function listApplicants(
  viewer: Viewer,
  jobId: string,
  options: { status: ApplicantStatusFilter; sort: ApplicantSort; params: PageParams },
): Promise<Paginated<ApplicantDTO> | null> {
  const job = await findOwnJob(viewer, jobId);
  if (!job) return null;
  const page = await paginateModel(ProposalModel, { job: job._id, ...statusFilter(options.status) }, {
    params: options.params,
    sort: APPLICANT_SORT_SPECS[options.sort],
    map: (doc) => doc,
  });
  return { ...page, items: await toApplicants(page.items, [job]) };
}

/** Up to four applicants of the viewer's job, side by side, in the order given. */
export async function getApplicantsForCompare(viewer: Viewer, jobId: string, proposalIds: readonly string[]): Promise<ApplicantDTO[]> {
  const job = await findOwnJob(viewer, jobId);
  if (!job) return [];
  const ids = [...new Set(proposalIds.filter(isObjectIdString).map((id) => id.toLowerCase()))].slice(0, COMPARE_MAX);
  if (ids.length === 0) return [];
  const proposals = await ProposalModel.find({ _id: { $in: ids.map(toObjectId) }, job: job._id }).lean<LeanProposal[]>();
  const byId = new Map(proposals.map((proposal) => [proposal._id.toHexString(), proposal]));
  const ordered = ids.flatMap((id) => {
    const proposal = byId.get(id);
    return proposal ? [proposal] : [];
  });
  return toApplicants(ordered, [job]);
}

async function loadPortfolioRefs(proposal: Pick<LeanProposal, "portfolioRefs" | "freelancer">): Promise<PortfolioRefDTO[]> {
  if (proposal.portfolioRefs.length === 0) return [];
  const projects = await PortfolioProjectModel.find({ _id: { $in: proposal.portfolioRefs }, freelancer: proposal.freelancer })
    .select({ title: 1, images: 1, link: 1, deletedAt: 1, moderation: 1 })
    .lean();
  const byId = new Map(projects.map((project) => [project._id.toHexString(), project]));
  return proposal.portfolioRefs.flatMap((ref): PortfolioRefDTO[] => {
    const project = byId.get(ref.toHexString());
    // Removed by the FORGE team: not even the title is shown. A project its owner deleted keeps its title line.
    if (!project || project.moderation) return [];
    return [
      {
        id: project._id.toHexString(),
        title: project.title,
        imageUrl: project.images[0]?.url ?? null,
        link: project.link && /^https?:\/\//i.test(project.link) ? project.link : null,
        available: !project.deletedAt,
      },
    ];
  });
}

function historyOf(proposal: Pick<LeanProposal, "statusHistory" | "createdAt" | "status">) {
  if (proposal.statusHistory.length === 0) return [{ status: proposal.status, at: toIso(proposal.createdAt) }];
  return proposal.statusHistory.map((entry) => ({ status: entry.status, at: toIso(entry.at) }));
}

/** Everything the proposal drawer shows; null when the proposal is not on the viewer's job. */
export async function getProposalReview(viewer: Viewer, jobId: string, proposalId: string): Promise<ProposalReviewDTO | null> {
  const job = await findOwnJob(viewer, jobId);
  if (!job || !isObjectIdString(proposalId)) return null;
  const proposal = await ProposalModel.findOne({ _id: toObjectId(proposalId), job: job._id }).lean<LeanProposal>();
  if (!proposal) return null;
  const [[applicant], portfolio] = await Promise.all([toApplicants([proposal], [job]), loadPortfolioRefs(proposal)]);
  if (!applicant) return null;
  return {
    ...applicant,
    coverLetter: proposal.coverLetter,
    portfolio,
    attachments: proposal.attachments.map(toFileRefDTO),
    clientNote: proposal.clientNote ?? null,
    history: historyOf(proposal),
    job: {
      id: job._id.toHexString(),
      slug: job.slug,
      title: job.title,
      status: job.status,
      budgetType: job.budgetType,
      budgetMin: job.budgetMin,
      budgetMax: job.budgetMax,
    },
  };
}

/** Jobs of the viewer that have received proposals, for the job filter of /client/applications. */
export async function listClientJobsWithApplicants(viewer: Viewer): Promise<{ id: string; title: string }[]> {
  await connectDB();
  const jobIds = await ProposalModel.distinct("job", { client: toObjectId(viewer.id) });
  if (jobIds.length === 0) return [];
  const jobs = await JobModel.find({ _id: { $in: jobIds }, client: toObjectId(viewer.id), deletedAt: null })
    .select({ title: 1 })
    .sort({ createdAt: -1 })
    .lean();
  return jobs.map((job) => ({ id: job._id.toHexString(), title: job.title }));
}

/** Every applicant across the viewer's jobs, newest first. */
export async function listClientApplications(
  viewer: Viewer,
  options: { jobId: string | null; status: ApplicantStatusFilter; sort: ApplicantSort; params: PageParams },
): Promise<Paginated<ClientApplicationDTO>> {
  await connectDB();
  const filter: QueryFilter<ProposalAttrs> = { client: toObjectId(viewer.id), ...statusFilter(options.status) };
  if (options.jobId && isObjectIdString(options.jobId)) filter.job = toObjectId(options.jobId);
  const page = await paginateModel(ProposalModel, filter, {
    params: options.params,
    sort: APPLICANT_SORT_SPECS[options.sort],
    map: (doc) => doc,
  });
  const jobIds = [...new Set(page.items.map((proposal) => proposal.job.toHexString()))].map(toObjectId);
  const jobs = await JobModel.find({ _id: { $in: jobIds } }).select({ title: 1, slug: 1, status: 1, skills: 1 }).lean();
  const jobById = new Map(jobs.map((job) => [job._id.toHexString(), job]));
  const applicants = await toApplicants(page.items, jobs);
  return {
    ...page,
    items: applicants.map((applicant) => {
      const job = jobById.get(applicant.jobId);
      return {
        ...applicant,
        job: {
          id: applicant.jobId,
          slug: job?.slug ?? "",
          title: job?.title ?? "Deleted job",
          status: job?.status ?? "CLOSED",
        },
      };
    }),
  };
}

// Freelancer side --------------------------------------------------------------------------

type JobRefSource = Pick<
  LeanJob,
  "_id" | "slug" | "title" | "status" | "visibility" | "budgetType" | "budgetMin" | "budgetMax" | "deletedAt" | "moderation" | "client"
>;

const JOB_REF_PROJECTION = {
  slug: 1,
  title: 1,
  status: 1,
  visibility: 1,
  budgetType: 1,
  budgetMin: 1,
  budgetMax: 1,
  deletedAt: 1,
  moderation: 1,
  client: 1,
} as const;

function toJobRef(job: JobRefSource | undefined, fallbackId: Types.ObjectId): ProposalJobRefDTO {
  if (!job) {
    return {
      id: fallbackId.toHexString(),
      slug: "",
      title: "Deleted job",
      status: "CLOSED",
      visibility: "PUBLIC",
      budgetType: "FIXED",
      budgetMin: 0,
      budgetMax: 0,
      listed: false,
    };
  }
  return {
    id: job._id.toHexString(),
    slug: job.slug,
    title: job.title,
    status: job.status,
    visibility: job.visibility,
    budgetType: job.budgetType,
    budgetMin: job.budgetMin,
    budgetMax: job.budgetMax,
    listed: !job.deletedAt && job.moderation?.status !== "REMOVED" && ["OPEN", "CLOSED", "FILLED"].includes(job.status),
  };
}

function toListItem(proposal: LeanProposal, job: JobRefSource | undefined, client: ClientSummary | undefined): FreelancerProposalListItemDTO {
  return {
    id: proposal._id.toHexString(),
    status: proposal.status,
    bidAmount: proposal.bidAmount,
    bidType: proposal.bidType,
    deliveryDays: proposal.deliveryDays,
    submittedAt: toIso(lastSubmittedAt(proposal)),
    updatedAt: toIso(proposal.updatedAt),
    job: toJobRef(job, proposal.job),
    clientName: client?.displayName ?? "Former member",
    clientId: proposal.client.toHexString(),
    contractId: proposal.contract ? proposal.contract.toHexString() : null,
    isDemo: Boolean(proposal.isDemo),
  };
}

/** One tab of /dashboard/applications with the count per status. */
export async function listFreelancerProposals(
  viewer: Viewer,
  tab: FreelancerProposalTab,
  params: PageParams,
): Promise<{ page: Paginated<FreelancerProposalListItemDTO>; counts: Record<FreelancerProposalTab, number> }> {
  await connectDB();
  const freelancer = toObjectId(viewer.id);
  const [page, rows] = await Promise.all([
    paginateModel(ProposalModel, { freelancer, ...(tab === "all" ? {} : { status: tab }) }, {
      params,
      sort: { updatedAt: -1 },
      projection: { coverLetter: 0, clientNote: 0 },
      map: (doc) => doc,
    }),
    ProposalModel.aggregate<{ _id: ProposalStatus; n: number }>([
      { $match: { freelancer } },
      { $group: { _id: "$status", n: { $sum: 1 } } },
    ]),
  ]);
  const counts = Object.fromEntries([["all", 0], ...PROPOSAL_STATUSES.map((status) => [status, 0])]) as Record<FreelancerProposalTab, number>;
  for (const row of rows) {
    counts[row._id] = row.n;
    counts.all += row.n;
  }
  const jobIds = [...new Set(page.items.map((proposal) => proposal.job.toHexString()))].map(toObjectId);
  const jobs = await JobModel.find({ _id: { $in: jobIds } }).select(JOB_REF_PROJECTION).lean<JobRefSource[]>();
  const jobById = new Map(jobs.map((job) => [job._id.toHexString(), job]));
  const clients = await loadClientSummaries(page.items.map((proposal) => proposal.client));
  return {
    page: {
      ...page,
      items: page.items.map((proposal) =>
        toListItem(proposal, jobById.get(proposal.job.toHexString()), clients.get(proposal.client.toHexString())),
      ),
    },
    counts,
  };
}

/** /dashboard/applications/[id]; null when the proposal is not the viewer's. */
export async function getFreelancerProposal(viewer: Viewer, proposalId: string): Promise<FreelancerProposalDetailDTO | null> {
  if (!isObjectIdString(proposalId)) return null;
  await connectDB();
  const proposal = await ProposalModel.findOne({ _id: toObjectId(proposalId), freelancer: toObjectId(viewer.id) })
    .select({ clientNote: 0 })
    .lean<LeanProposal>();
  if (!proposal) return null;
  const [job, clients, portfolio] = await Promise.all([
    JobModel.findById(proposal.job).select(JOB_REF_PROJECTION).lean<JobRefSource>(),
    loadClientSummaries([proposal.client]),
    loadPortfolioRefs(proposal),
  ]);
  const client = clients.get(proposal.client.toHexString());
  const base = toListItem(proposal, job ?? undefined, client);
  return {
    ...base,
    coverLetter: proposal.coverLetter,
    portfolio,
    attachments: proposal.attachments.map(toFileRefDTO),
    history: historyOf(proposal),
    client: {
      id: proposal.client.toHexString(),
      displayName: client?.displayName ?? "Former member",
      avatarUrl: client?.logoUrl ?? client?.avatarUrl ?? null,
      country: client?.country ?? null,
      ratingAvg: client?.ratingAvg ?? 0,
      ratingCount: client?.ratingCount ?? 0,
      jobsPosted: client?.jobsPosted ?? 0,
      hires: client?.hires ?? 0,
      memberSince: client?.memberSince ?? toIso(proposal.createdAt),
    },
    invitationId: proposal.invitation ? proposal.invitation.toHexString() : null,
    canEdit: proposal.status === "SUBMITTED",
    canWithdraw: (ACTIVE_PROPOSAL_STATUSES as readonly ProposalStatus[]).includes(proposal.status),
  };
}

/** The freelancer's own portfolio projects (newest first) for the proposal form's picker. */
export async function listPortfolioOptions(viewer: Viewer): Promise<PortfolioOptionDTO[]> {
  await connectDB();
  const projects = await PortfolioProjectModel.find({ freelancer: toObjectId(viewer.id), deletedAt: null })
    .select({ title: 1, images: 1 })
    .sort({ createdAt: -1 })
    .limit(PORTFOLIO_OPTIONS_LIMIT)
    .lean();
  return projects.map((project) => ({
    id: project._id.toHexString(),
    title: project.title,
    imageUrl: project.images[0]?.url ?? null,
  }));
}

/**
 * What /jobs/[slug]/apply needs, or null when the viewer can't see the job
 * (missing, removed, a draft or paused job of someone else, an invite-only
 * job they were never invited to, or sample data while demo data is hidden).
 */
export async function getApplyContext(viewer: Viewer, slug: string): Promise<ApplyContextDTO | null> {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return null;
  await connectDB();
  const [job, { demoMode }] = await Promise.all([
    JobModel.findOne({ slug: normalized, deletedAt: null }).lean<LeanJob>(),
    getDemoVisibility(),
  ]);
  if (!job || job.moderation?.status === "REMOVED") return null;
  const isOwner = job.client.toHexString() === viewer.id;
  if (!isOwner && (job.status === "DRAFT" || job.status === "PAUSED")) return null;
  if (!isOwner && job.isDemo && !demoMode && !viewer.isDemo) return null;

  const viewerId = toObjectId(viewer.id);
  const [proposal, invitation] = await Promise.all([
    ProposalModel.findOne({ job: job._id, freelancer: viewerId }).lean<LeanProposal>(),
    JobInvitationModel.findOne({ job: job._id, freelancer: viewerId }).lean(),
  ]);
  if (!isOwner && job.visibility === "INVITE_ONLY" && !invitation && !proposal) return null;

  const now = Date.now();
  const invitationStatus = invitation
    ? invitation.status === "PENDING" && invitation.expiresAt.getTime() <= now
      ? ("EXPIRED" as const)
      : invitation.status
    : null;
  const invitationUsable = invitationStatus === "PENDING" || invitationStatus === "ACCEPTED";
  const isFreelancer = viewer.role === "FREELANCER";

  const [category, skills, clients, entitlements, portfolio] = await Promise.all([
    getCategoryById(job.category.toHexString()),
    getSkillsByIds(job.skills.map((id) => id.toHexString())),
    loadClientSummaries([job.client]),
    isFreelancer ? getEntitlements(viewer.id) : Promise.resolve(null),
    isFreelancer ? listPortfolioOptions(viewer) : Promise.resolve([]),
  ]);

  const activeProposal = proposal && proposal.status !== "WITHDRAWN" ? proposal : null;
  const usage = entitlements
    ? { used: entitlements.proposalsUsedThisMonth, limit: entitlements.proposalsPerMonth, hasAccess: entitlements.hasAccess }
    : null;

  let block: ApplyBlockReason | null = null;
  if (isOwner) block = "OWN_JOB";
  else if (!isFreelancer) block = "NOT_FREELANCER";
  else if (activeProposal) block = "ALREADY_APPLIED";
  else if (job.status !== "OPEN") block = "NOT_OPEN";
  else if (job.isDemo && !viewer.isDemo) block = "DEMO_LISTING";
  else if (!job.isDemo && viewer.isDemo) block = "REAL_LISTING";
  else if (job.visibility === "INVITE_ONLY" && !invitationUsable) block = "INVITE_ONLY";
  else if (!viewer.emailVerified) block = "EMAIL_UNVERIFIED";
  else if (usage && usage.hasAccess && usage.used >= usage.limit) block = "LIMIT_REACHED";

  const withdrawn = proposal && proposal.status === "WITHDRAWN" ? proposal : null;

  return {
    job: {
      id: job._id.toHexString(),
      slug: job.slug,
      title: job.title,
      // The same excerpt as the job's card: list markers run on ("…: Discovery workshop; Three…").
      excerpt: excerptOf(job.description, 320),
      status: job.status,
      visibility: job.visibility,
      budgetType: job.budgetType,
      budgetMin: job.budgetMin,
      budgetMax: job.budgetMax,
      categoryName: category?.name ?? null,
      skills: skills.map((skill) => ({ id: skill.id, name: skill.name })),
      clientName: clients.get(job.client.toHexString())?.displayName ?? "Former member",
      publishedAt: toIsoOrNull(job.publishedAt),
      isDemo: Boolean(job.isDemo),
    },
    block,
    existingProposal: proposal ? { id: proposal._id.toHexString(), status: proposal.status } : null,
    reapplying: Boolean(withdrawn),
    invitation:
      invitation && invitationStatus
        ? { id: invitation._id.toHexString(), status: invitationStatus, message: invitation.message ?? null }
        : null,
    usage,
    portfolio,
    previous: withdrawn
      ? {
          coverLetter: withdrawn.coverLetter,
          bidAmount: withdrawn.bidAmount,
          deliveryDays: withdrawn.deliveryDays,
          portfolioRefs: withdrawn.portfolioRefs.map((id) => id.toHexString()),
          attachments: withdrawn.attachments.map(toFileRefDTO),
        }
      : null,
  };
}
