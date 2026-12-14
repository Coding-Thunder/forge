import "server-only";
import type { QueryFilter } from "mongoose";
import type { PageParams, Paginated } from "@/lib/pagination";
import type { InvitationTab } from "@/lib/validation/invitations";
import type { Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { paginateModel, type LeanDocument } from "@/server/db/pagination";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { JobModel } from "@/server/models/job";
import { JobInvitationModel, type JobInvitationAttrs } from "@/server/models/job-invitation";
import { ProposalModel } from "@/server/models/proposal";
import { UserModel } from "@/server/models/user";
import { loadClientSummaries } from "@/server/services/jobs/shared";
import { isInvitationExpired } from "./expiry";
import type { FreelancerInvitationDTO, InviteDialogDTO } from "./types";

/**
 * Read models for invitations (F4). Reads have no side effects: a PENDING
 * invitation past its expiry is reported as EXPIRED here and written as
 * EXPIRED only by the mutations that touch it or by `expireDueInvitations()`.
 */

type LeanInvitation = LeanDocument<JobInvitationAttrs>;

function tabFilter(tab: InvitationTab, now: Date): QueryFilter<JobInvitationAttrs> {
  switch (tab) {
    case "pending":
      return { status: "PENDING", expiresAt: { $gt: now } };
    case "responded":
      return { status: { $in: ["ACCEPTED", "DECLINED"] } };
    case "expired":
      return { $or: [{ status: "EXPIRED" }, { status: "PENDING", expiresAt: { $lte: now } }] };
  }
}

/** One tab of /dashboard/invitations with the count of every tab. */
export async function listFreelancerInvitations(
  viewer: Viewer,
  tab: InvitationTab,
  params: PageParams,
): Promise<{ page: Paginated<FreelancerInvitationDTO>; counts: Record<InvitationTab, number> }> {
  await connectDB();
  const freelancer = toObjectId(viewer.id);
  const now = new Date();

  const [page, pending, responded, expired] = await Promise.all([
    paginateModel(JobInvitationModel, { freelancer, ...tabFilter(tab, now) }, {
      params,
      sort: tab === "pending" ? { expiresAt: 1 } : { updatedAt: -1 },
      map: (doc) => doc,
    }),
    JobInvitationModel.countDocuments({ freelancer, ...tabFilter("pending", now) }),
    JobInvitationModel.countDocuments({ freelancer, ...tabFilter("responded", now) }),
    JobInvitationModel.countDocuments({ freelancer, ...tabFilter("expired", now) }),
  ]);

  const invitations: LeanInvitation[] = page.items;
  const jobIds = [...new Set(invitations.map((invitation) => invitation.job.toHexString()))].map(toObjectId);
  const [jobs, proposals, clients] = await Promise.all([
    JobModel.find({ _id: { $in: jobIds } })
      .select({ slug: 1, title: 1, status: 1, visibility: 1, budgetType: 1, budgetMin: 1, budgetMax: 1, deletedAt: 1, moderation: 1 })
      .lean(),
    ProposalModel.find({ job: { $in: jobIds }, freelancer }).select({ job: 1, status: 1 }).lean(),
    loadClientSummaries(invitations.map((invitation) => invitation.client)),
  ]);
  const jobById = new Map(jobs.map((job) => [job._id.toHexString(), job]));
  const proposalByJob = new Map(proposals.map((proposal) => [proposal.job.toHexString(), proposal]));

  const items = invitations.map((invitation): FreelancerInvitationDTO => {
    const job = jobById.get(invitation.job.toHexString());
    const client = clients.get(invitation.client.toHexString());
    const proposal = proposalByJob.get(invitation.job.toHexString());
    return {
      id: invitation._id.toHexString(),
      status: isInvitationExpired(invitation, now) ? "EXPIRED" : invitation.status,
      message: invitation.message ?? null,
      createdAt: toIso(invitation.createdAt),
      expiresAt: toIso(invitation.expiresAt),
      respondedAt: toIsoOrNull(invitation.respondedAt),
      job: {
        id: invitation.job.toHexString(),
        slug: job?.slug ?? "",
        title: job?.title ?? "Deleted job",
        status: job?.status ?? "CLOSED",
        visibility: job?.visibility ?? "PUBLIC",
        budgetType: job?.budgetType ?? "FIXED",
        budgetMin: job?.budgetMin ?? 0,
        budgetMax: job?.budgetMax ?? 0,
        acceptingProposals: Boolean(job && !job.deletedAt && job.status === "OPEN" && job.moderation?.status !== "REMOVED"),
      },
      client: {
        id: invitation.client.toHexString(),
        displayName: client?.displayName ?? "Former member",
        avatarUrl: client?.logoUrl ?? client?.avatarUrl ?? null,
        country: client?.country ?? null,
      },
      proposal: proposal ? { id: proposal._id.toHexString(), status: proposal.status } : null,
      isDemo: Boolean(invitation.isDemo),
    };
  });

  return { page: { ...page, items }, counts: { pending, responded, expired } };
}

/** Pending invitations that have not expired, for badges and dashboards. */
export async function countPendingInvitations(viewer: Viewer): Promise<number> {
  await connectDB();
  return JobInvitationModel.countDocuments({ freelancer: toObjectId(viewer.id), status: "PENDING", expiresAt: { $gt: new Date() } });
}

const INVITE_DIALOG_JOBS_LIMIT = 50;

/** The viewer's open jobs for the "Invite to job" dialog, marked where the freelancer is already invited or applied. */
export async function getInviteDialogData(viewer: Viewer, freelancerId: string): Promise<InviteDialogDTO> {
  const empty: InviteDialogDTO = { jobs: [], realmMismatch: false, freelancerUnavailable: true };
  if (!isObjectIdString(freelancerId) || freelancerId.toLowerCase() === viewer.id) return empty;
  await connectDB();
  const freelancer = toObjectId(freelancerId);
  const [user, profile] = await Promise.all([
    UserModel.findOne({ _id: freelancer, deletedAt: null }).select({ role: 1, status: 1, isDemo: 1 }).lean(),
    FreelancerProfileModel.findOne({ user: freelancer }).select({ visibility: 1 }).lean(),
  ]);
  if (!user || user.role !== "FREELANCER") return empty;
  const realmMismatch = Boolean(user.isDemo) !== viewer.isDemo;
  const freelancerUnavailable = user.status !== "ACTIVE" || profile?.visibility !== "PUBLIC";
  if (realmMismatch || freelancerUnavailable) return { jobs: [], realmMismatch, freelancerUnavailable };

  const jobs = await JobModel.find({
    client: toObjectId(viewer.id),
    status: "OPEN",
    deletedAt: null,
    "moderation.status": { $ne: "REMOVED" },
    isDemo: viewer.isDemo,
  })
    .select({ title: 1, visibility: 1 })
    .sort({ publishedAt: -1 })
    .limit(INVITE_DIALOG_JOBS_LIMIT)
    .lean();
  const jobIds = jobs.map((job) => job._id);
  const [invitations, proposals] = await Promise.all([
    JobInvitationModel.find({ job: { $in: jobIds }, freelancer }).select({ job: 1 }).lean(),
    ProposalModel.find({ job: { $in: jobIds }, freelancer, status: { $ne: "WITHDRAWN" } }).select({ job: 1 }).lean(),
  ]);
  const invited = new Set(invitations.map((invitation) => invitation.job.toHexString()));
  const applied = new Set(proposals.map((proposal) => proposal.job.toHexString()));
  return {
    jobs: jobs.map((job) => {
      const id = job._id.toHexString();
      return {
        id,
        title: job.title,
        visibility: job.visibility,
        unavailableReason: applied.has(id) ? "APPLIED" : invited.has(id) ? "INVITED" : null,
      };
    }),
    realmMismatch: false,
    freelancerUnavailable: false,
  };
}
