import "server-only";
import type { Types } from "mongoose";
import type { Viewer } from "@/server/auth/viewer";
import { getEntitlements } from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import { toObjectId } from "@/server/db/dto";
import { ForbiddenError } from "@/server/errors";
import { ContractModel } from "@/server/models/contract";
import { JobModel } from "@/server/models/job";
import { MilestoneModel } from "@/server/models/milestone";
import { ProposalModel } from "@/server/models/proposal";
import { getClientSpendingSummary } from "@/server/services/billing/earnings";
import { getProfileChecklist } from "@/server/services/profile/completion";
import { loadRecentActivity } from "./activity";
import { activeContracts, contractCounts, jobCounts, proposalCounts } from "./counts";
import type { DashboardOptions } from "./freelancer";
import { loadDisplayNames } from "./names";
import { clientNewApplicantsPath, contractPath } from "./paths";
import { loadNotificationsPreview, loadSection } from "./sections";
import type { AttentionItemDTO, ClientDashboardDTO } from "./types";
import { weeklyProposalCounts } from "./weekly";

/**
 * The client home (/client/dashboard, F9). Only reached from the member-only
 * page, which runs `requireRole("CLIENT")` (membership required, §18). Every
 * number is a query scoped to the viewer and the viewer's data realm; all
 * queries run in parallel. Sections that come from other domains load on
 * their own (see `loadSection`). No side effects, so it is safe in a support
 * view.
 */

export const ATTENTION_LIMIT = 6;

interface NewProposalsRow {
  _id: Types.ObjectId;
  count: number;
  latestAt: Date;
  job: { _id: Types.ObjectId; title: string };
}

/** Open or paused jobs with proposals that still wait for a first decision, most recent first. */
async function jobsWithNewProposals(userId: Types.ObjectId, isDemo: boolean): Promise<AttentionItemDTO[]> {
  const rows = await ProposalModel.aggregate<NewProposalsRow>([
    { $match: { client: userId, isDemo, status: "SUBMITTED" } },
    {
      $group: {
        _id: "$job",
        count: { $sum: 1 },
        latestAt: { $max: { $ifNull: [{ $max: "$statusHistory.at" }, "$createdAt"] } },
      },
    },
    {
      $lookup: {
        from: JobModel.collection.collectionName,
        localField: "_id",
        foreignField: "_id",
        as: "job",
        pipeline: [{ $project: { title: 1, status: 1, deletedAt: 1 } }],
      },
    },
    { $unwind: "$job" },
    { $match: { "job.deletedAt": null, "job.status": { $in: ["OPEN", "PAUSED"] } } },
    { $sort: { latestAt: -1, _id: -1 } },
    { $limit: ATTENTION_LIMIT },
  ]);
  return rows.map((row) => ({
    kind: "NEW_PROPOSALS",
    id: `job:${row._id.toHexString()}`,
    jobTitle: row.job.title,
    count: row.count,
    latestAt: row.latestAt.toISOString(),
    href: clientNewApplicantsPath(row._id.toHexString()),
  }));
}

interface MilestonesToReviewRow {
  _id: Types.ObjectId;
  count: number;
  oldestSubmittedAt: Date;
}

/** Active contracts with milestones submitted for review, longest waiting first. */
async function contractsWithMilestonesToReview(userId: Types.ObjectId, isDemo: boolean): Promise<AttentionItemDTO[]> {
  const contracts = await ContractModel.find({ client: userId, isDemo, status: "ACTIVE" }).select({ title: 1, freelancer: 1 }).lean();
  if (contracts.length === 0) return [];
  const rows = await MilestoneModel.aggregate<MilestonesToReviewRow>([
    { $match: { contract: { $in: contracts.map((contract) => contract._id) }, isDemo, status: "SUBMITTED" } },
    {
      $group: {
        _id: "$contract",
        count: { $sum: 1 },
        oldestSubmittedAt: { $min: { $ifNull: ["$submission.at", "$updatedAt"] } },
      },
    },
    { $sort: { oldestSubmittedAt: 1, _id: 1 } },
    { $limit: ATTENTION_LIMIT },
  ]);
  if (rows.length === 0) return [];
  const contractById = new Map(contracts.map((contract) => [contract._id.toHexString(), contract]));
  const names = await loadDisplayNames(rows.flatMap((row) => contractById.get(row._id.toHexString())?.freelancer ?? []));
  return rows.flatMap((row): AttentionItemDTO[] => {
    const contractId = row._id.toHexString();
    const contract = contractById.get(contractId);
    if (!contract) return [];
    return [
      {
        kind: "MILESTONES_TO_REVIEW",
        id: `contract:${contractId}`,
        contractTitle: contract.title,
        freelancerName: names.get(contract.freelancer.toHexString()) ?? "Your freelancer",
        count: row.count,
        oldestSubmittedAt: row.oldestSubmittedAt.toISOString(),
        href: contractPath("CLIENT", contractId),
      },
    ];
  });
}

/** Milestones waiting for review first (the freelancer is blocked on them), then new proposals. */
async function loadAttention(userId: Types.ObjectId, isDemo: boolean): Promise<AttentionItemDTO[]> {
  const [milestones, proposals] = await Promise.all([
    contractsWithMilestonesToReview(userId, isDemo),
    jobsWithNewProposals(userId, isDemo),
  ]);
  return [...milestones, ...proposals].slice(0, ATTENTION_LIMIT);
}

export async function getClientDashboard(viewer: Viewer, options: DashboardOptions = {}): Promise<ClientDashboardDTO> {
  if (viewer.role !== "CLIENT") throw new ForbiddenError("Only clients have a client dashboard.");
  const now = options.now ?? new Date();
  await connectDB();
  const userId = toObjectId(viewer.id);
  const realm = { isDemo: viewer.isDemo };

  const [jobs, proposals, contracts, weekly, attention, profile, spending, usage, activity, notifications] = await Promise.all([
    jobCounts({ client: userId, ...realm, deletedAt: null }),
    proposalCounts({ client: userId, ...realm }),
    contractCounts({ client: userId, ...realm }),
    weeklyProposalCounts({ party: "client", userId, isDemo: viewer.isDemo }, now),
    loadAttention(userId, viewer.isDemo),
    loadSection("profile", () => getProfileChecklist(viewer.id)),
    loadSection("spending", () => getClientSpendingSummary(viewer.id)),
    loadSection("usage", async () => {
      const entitlements = await getEntitlements(viewer.id);
      return { used: entitlements.openJobsCount, limit: entitlements.openJobsLimit, resetsAt: null };
    }),
    loadSection("activity", () => loadRecentActivity({ userId, party: "CLIENT", isDemo: viewer.isDemo })),
    loadSection("notifications", () => loadNotificationsPreview(viewer)),
  ]);

  return {
    isDemo: viewer.isDemo,
    profile,
    jobs: {
      published: jobs.OPEN + jobs.PAUSED + jobs.CLOSED + jobs.FILLED,
      open: jobs.OPEN,
      drafts: jobs.DRAFT,
      paused: jobs.PAUSED,
      closed: jobs.CLOSED + jobs.FILLED,
    },
    applications: {
      received: proposals.total - proposals.byStatus.WITHDRAWN,
      shortlisted: proposals.byStatus.SHORTLISTED,
      toReview: proposals.byStatus.SUBMITTED,
    },
    contracts: { active: activeContracts(contracts), offers: contracts.PENDING_ACCEPTANCE, completed: contracts.COMPLETED },
    spending,
    usage,
    weekly,
    attention,
    activity,
    notifications,
  };
}
