import "server-only";
import type { PipelineStage, Types } from "mongoose";
import type { ContractStatus, ProposalStatus } from "@/lib/domain/enums";
import { ContractModel } from "@/server/models/contract";
import { JobModel } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { MilestoneModel } from "@/server/models/milestone";
import { ProposalModel } from "@/server/models/proposal";
import { ReviewModel } from "@/server/models/review";
import { proposalChangesExpression, statusChangesExpression, SUBMISSION_MATCH } from "./history";
import { loadDisplayNames } from "./names";
import {
  clientJobPath,
  clientProposalPath,
  contractPath,
  FREELANCER_INVITATIONS_PATH,
  freelancerProposalPath,
  type DashboardParty,
} from "./paths";
import type { ActivityEventDTO, ActivityKind } from "./types";

/**
 * Recent activity for the dashboards, built from the viewer's own records in
 * the viewer's data realm: proposal status changes, invitations, contract
 * status changes, milestone and payment steps, reviews and (clients) job
 * publications. Notifications are shown in their own preview, so the same
 * event is never listed twice.
 *
 * Each source returns at most ACTIVITY_LIMIT entries, newest first (status
 * histories are unwound and sorted in MongoDB), so the merged feed is exact.
 * Names and titles are loaded in batches afterwards; no query per item.
 */

export const ACTIVITY_LIMIT = 8;

export interface ActivitySubject {
  userId: Types.ObjectId;
  party: DashboardParty;
  isDemo: boolean;
}

// Rules ---------------------------------------------------------------------------------------

/**
 * Which proposal status changes are activity. A SUBMITTED change after
 * SHORTLISTED is a client taking a proposal off the shortlist (not a new
 * proposal); SHORTLISTED after ACCEPTED is an offer being declined or
 * withdrawn (the contract events say so); ACCEPTED is shown as the offer.
 */
export function proposalChangeKind(status: ProposalStatus, previous: ProposalStatus | null): ActivityKind | null {
  switch (status) {
    case "SUBMITTED":
      return previous === "SHORTLISTED" ? null : "PROPOSAL_SUBMITTED";
    case "SHORTLISTED":
      return previous === "ACCEPTED" ? null : "PROPOSAL_SHORTLISTED";
    case "REJECTED":
      return "PROPOSAL_REJECTED";
    case "WITHDRAWN":
      return "PROPOSAL_WITHDRAWN";
    case "ACCEPTED":
      return null;
  }
}

/** The same rule as `proposalChangeKind`, as a MongoDB filter on an unwound `change`. */
const PROPOSAL_CHANGE_MATCH = {
  $or: [
    SUBMISSION_MATCH,
    { "change.status": "SHORTLISTED", "change.previous": { $ne: "ACCEPTED" } },
    { "change.status": { $in: ["REJECTED", "WITHDRAWN"] } },
  ],
};

/** Every contract status change is activity; what it means can depend on the status before it. */
export function contractChangeKind(status: ContractStatus, previous: ContractStatus | null): ActivityKind {
  switch (status) {
    case "PENDING_ACCEPTANCE":
      return "OFFER_SENT";
    case "ACTIVE":
      return previous === "DISPUTED" ? "CONTRACT_RESUMED" : "OFFER_ACCEPTED";
    case "DECLINED":
      return "OFFER_DECLINED";
    case "CANCELLED":
      return previous === "PENDING_ACCEPTANCE" ? "OFFER_WITHDRAWN" : "CONTRACT_CANCELLED";
    case "COMPLETED":
      return "CONTRACT_COMPLETED";
    case "DISPUTED":
      return "DISPUTE_OPENED";
  }
}

/** Newest first; ties keep a stable order by id. Returns at most `limit` events. */
export function mergeActivity(groups: readonly (readonly ActivityEventDTO[])[], limit: number = ACTIVITY_LIMIT): ActivityEventDTO[] {
  return groups
    .flat()
    .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id))
    .slice(0, limit);
}

// Queries -----------------------------------------------------------------------------------

interface Change<S extends string> {
  /** Position in the status history (-1 for a proposal's submission when the history does not start with it). */
  index: number;
  status: S;
  at: Date;
  previous: S | null;
}

interface ProposalChangeRow {
  _id: Types.ObjectId;
  job: Types.ObjectId;
  client: Types.ObjectId;
  freelancer: Types.ObjectId;
  isDemo: boolean;
  change: Change<ProposalStatus>;
}

function partyField(party: DashboardParty): "client" | "freelancer" {
  return party === "CLIENT" ? "client" : "freelancer";
}

function otherParty<T>(party: DashboardParty, row: { client: T; freelancer: T }): T {
  return party === "CLIENT" ? row.freelancer : row.client;
}

async function proposalChanges(subject: ActivitySubject): Promise<ProposalChangeRow[]> {
  const pipeline: PipelineStage[] = [
    { $match: { [partyField(subject.party)]: subject.userId, isDemo: subject.isDemo } },
    {
      $project: {
        job: 1,
        client: 1,
        freelancer: 1,
        isDemo: 1,
        change: proposalChangesExpression(),
      },
    },
    { $unwind: "$change" },
    { $match: PROPOSAL_CHANGE_MATCH },
    { $sort: { "change.at": -1, _id: -1 } },
    { $limit: ACTIVITY_LIMIT },
  ];
  return ProposalModel.aggregate<ProposalChangeRow>(pipeline);
}

interface ContractChangeRow {
  _id: Types.ObjectId;
  title: string;
  client: Types.ObjectId;
  freelancer: Types.ObjectId;
  isDemo: boolean;
  change: Change<ContractStatus>;
}

async function contractChanges(subject: ActivitySubject): Promise<ContractChangeRow[]> {
  return ContractModel.aggregate<ContractChangeRow>([
    { $match: { [partyField(subject.party)]: subject.userId, isDemo: subject.isDemo } },
    { $project: { title: 1, client: 1, freelancer: 1, isDemo: 1, change: statusChangesExpression() } },
    { $unwind: "$change" },
    { $sort: { "change.at": -1, _id: -1 } },
    { $limit: ACTIVITY_LIMIT },
  ]);
}

interface MilestoneStepRow {
  _id: Types.ObjectId;
  title: string;
  isDemo: boolean;
  step: { kind: ActivityKind; at: Date };
  contract: { _id: Types.ObjectId; title: string; client: Types.ObjectId; freelancer: Types.ObjectId };
}

/**
 * Milestone steps on the viewer's contracts, newest first: submitted for
 * review, the latest request for changes, approved, and the payment (paid
 * through FORGE, or recorded as paid outside FORGE and then confirmed).
 */
async function milestoneSteps(subject: ActivitySubject): Promise<MilestoneStepRow[]> {
  const contractIds = await ContractModel.distinct("_id", { [partyField(subject.party)]: subject.userId, isDemo: subject.isDemo });
  if (contractIds.length === 0) return [];
  const paymentStatus = "$payment.status";
  return MilestoneModel.aggregate<MilestoneStepRow>([
    { $match: { contract: { $in: contractIds }, isDemo: subject.isDemo } },
    {
      $project: {
        title: 1,
        isDemo: 1,
        contract: 1,
        steps: [
          { kind: "MILESTONE_SUBMITTED", at: { $ifNull: ["$submission.at", null] } },
          { kind: "MILESTONE_CHANGES_REQUESTED", at: { $ifNull: [{ $max: "$revisions.at" }, null] } },
          { kind: "MILESTONE_APPROVED", at: { $ifNull: ["$approval.at", null] } },
          {
            kind: {
              $switch: {
                branches: [
                  { case: { $eq: [paymentStatus, "PAID_ON_PLATFORM"] }, then: "PAYMENT_PAID_ON_PLATFORM" },
                  {
                    case: { $in: [paymentStatus, ["RECORDED_OFF_PLATFORM", "CONFIRMED_OFF_PLATFORM"]] },
                    then: "PAYMENT_RECORDED_OFF_PLATFORM",
                  },
                ],
                default: null,
              },
            },
            at: { $ifNull: ["$payment.recordedAt", null] },
          },
          {
            kind: { $cond: [{ $eq: [paymentStatus, "CONFIRMED_OFF_PLATFORM"] }, "PAYMENT_CONFIRMED", null] },
            at: { $ifNull: ["$payment.confirmedAt", null] },
          },
        ],
      },
    },
    { $unwind: "$steps" },
    { $match: { "steps.kind": { $ne: null }, "steps.at": { $ne: null } } },
    { $sort: { "steps.at": -1, _id: -1 } },
    { $limit: ACTIVITY_LIMIT },
    {
      $lookup: {
        from: ContractModel.collection.collectionName,
        localField: "contract",
        foreignField: "_id",
        as: "contract",
        pipeline: [{ $project: { title: 1, client: 1, freelancer: 1 } }],
      },
    },
    { $unwind: "$contract" },
    { $project: { title: 1, isDemo: 1, step: "$steps", contract: 1 } },
  ]);
}

async function recentReviews(subject: ActivitySubject) {
  return ReviewModel.find({
    $or: [{ reviewer: subject.userId }, { reviewee: subject.userId }],
    isDemo: subject.isDemo,
    deletedAt: null,
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(ACTIVITY_LIMIT)
    .select({ contract: 1, reviewer: 1, reviewee: 1, rating: 1, createdAt: 1, isDemo: 1 })
    .lean();
}

async function recentInvitations(subject: ActivitySubject) {
  return JobInvitationModel.find({ [partyField(subject.party)]: subject.userId, isDemo: subject.isDemo })
    .sort({ createdAt: -1, _id: -1 })
    .limit(ACTIVITY_LIMIT)
    .select({ job: 1, client: 1, freelancer: 1, createdAt: 1, isDemo: 1 })
    .lean();
}

async function recentPublishedJobs(subject: ActivitySubject) {
  if (subject.party !== "CLIENT") return [];
  return JobModel.find({ client: subject.userId, isDemo: subject.isDemo, deletedAt: null, publishedAt: { $ne: null } })
    .sort({ publishedAt: -1, _id: -1 })
    .limit(ACTIVITY_LIMIT)
    .select({ title: 1, publishedAt: 1, isDemo: 1 })
    .lean();
}

/** The latest activity of the viewer, newest first (at most ACTIVITY_LIMIT entries). */
export async function loadRecentActivity(subject: ActivitySubject): Promise<ActivityEventDTO[]> {
  const { party } = subject;
  const viewerId = subject.userId.toHexString();
  const [proposals, contracts, milestones, reviews, invitations, jobs] = await Promise.all([
    proposalChanges(subject),
    contractChanges(subject),
    milestoneSteps(subject),
    recentReviews(subject),
    recentInvitations(subject),
    recentPublishedJobs(subject),
  ]);

  const reviewCounterparty = (review: { reviewer: Types.ObjectId; reviewee: Types.ObjectId }) =>
    review.reviewer.toHexString() === viewerId ? review.reviewee : review.reviewer;
  const counterpartIds = [
    ...proposals.map((row) => otherParty(party, row)),
    ...contracts.map((row) => otherParty(party, row)),
    ...milestones.map((row) => otherParty(party, row.contract)),
    ...reviews.map(reviewCounterparty),
    ...invitations.map((invitation) => otherParty(party, invitation)),
  ];
  const jobIds = [...proposals.map((row) => row.job), ...invitations.map((invitation) => invitation.job)];
  const reviewContractIds = reviews.map((review) => review.contract);

  const [names, jobDocs, reviewContracts] = await Promise.all([
    loadDisplayNames(counterpartIds),
    jobIds.length > 0 ? JobModel.find({ _id: { $in: jobIds } }).select({ title: 1, deletedAt: 1 }).lean() : Promise.resolve([]),
    reviewContractIds.length > 0
      ? ContractModel.find({ _id: { $in: reviewContractIds } }).select({ title: 1 }).lean()
      : Promise.resolve([]),
  ]);
  const jobById = new Map(jobDocs.map((job) => [job._id.toHexString(), job]));
  const contractTitle = new Map(reviewContracts.map((contract) => [contract._id.toHexString(), contract.title]));
  const nameOf = (id: Types.ObjectId) => names.get(id.toHexString()) ?? null;
  const jobTitle = (id: Types.ObjectId) => jobById.get(id.toHexString())?.title ?? "Deleted job";
  const jobListed = (id: Types.ObjectId) => {
    const job = jobById.get(id.toHexString());
    return Boolean(job && !job.deletedAt);
  };

  const proposalEvents = proposals.flatMap((row): ActivityEventDTO[] => {
    const kind = proposalChangeKind(row.change.status, row.change.previous);
    if (!kind) return [];
    const proposalId = row._id.toHexString();
    const jobId = row.job.toHexString();
    return [
      {
        id: `proposal:${proposalId}:${row.change.index}`,
        kind,
        at: row.change.at.toISOString(),
        subject: jobTitle(row.job),
        detail: null,
        counterpartyName: nameOf(otherParty(party, row)),
        rating: null,
        href: party === "CLIENT" ? (jobListed(row.job) ? clientProposalPath(jobId, proposalId) : null) : freelancerProposalPath(proposalId),
        isDemo: row.isDemo,
      },
    ];
  });

  const contractEvents = contracts.map((row): ActivityEventDTO => {
    const contractId = row._id.toHexString();
    return {
      id: `contract:${contractId}:${row.change.index}`,
      kind: contractChangeKind(row.change.status, row.change.previous),
      at: row.change.at.toISOString(),
      subject: row.title,
      detail: null,
      counterpartyName: nameOf(otherParty(party, row)),
      rating: null,
      href: contractPath(party, contractId),
      isDemo: row.isDemo,
    };
  });

  const milestoneEvents = milestones.map((row): ActivityEventDTO => {
    const contractId = row.contract._id.toHexString();
    return {
      id: `milestone:${row._id.toHexString()}:${row.step.kind}`,
      kind: row.step.kind,
      at: row.step.at.toISOString(),
      subject: row.contract.title,
      detail: row.title,
      counterpartyName: nameOf(otherParty(party, row.contract)),
      rating: null,
      href: contractPath(party, contractId),
      isDemo: row.isDemo,
    };
  });

  const reviewEvents = reviews.map((review): ActivityEventDTO => {
    const contractId = review.contract.toHexString();
    const given = review.reviewer.toHexString() === viewerId;
    return {
      id: `review:${review._id.toHexString()}`,
      kind: given ? "REVIEW_GIVEN" : "REVIEW_RECEIVED",
      at: review.createdAt.toISOString(),
      subject: contractTitle.get(contractId) ?? "Contract",
      detail: null,
      counterpartyName: nameOf(reviewCounterparty(review)),
      rating: review.rating,
      href: contractPath(party, contractId),
      isDemo: Boolean(review.isDemo),
    };
  });

  const invitationEvents = invitations.map((invitation): ActivityEventDTO => {
    const jobId = invitation.job.toHexString();
    return {
      id: `invitation:${invitation._id.toHexString()}`,
      kind: "INVITATION_SENT",
      at: invitation.createdAt.toISOString(),
      subject: jobTitle(invitation.job),
      detail: null,
      counterpartyName: nameOf(otherParty(party, invitation)),
      rating: null,
      href: party === "CLIENT" ? (jobListed(invitation.job) ? clientJobPath(jobId, "invite") : null) : FREELANCER_INVITATIONS_PATH,
      isDemo: Boolean(invitation.isDemo),
    };
  });

  const jobEvents = jobs.flatMap((job): ActivityEventDTO[] =>
    job.publishedAt
      ? [
          {
            id: `job:${job._id.toHexString()}`,
            kind: "JOB_PUBLISHED",
            at: job.publishedAt.toISOString(),
            subject: job.title,
            detail: null,
            counterpartyName: null,
            rating: null,
            href: clientJobPath(job._id.toHexString()),
            isDemo: Boolean(job.isDemo),
          },
        ]
      : [],
  );

  return mergeActivity([proposalEvents, contractEvents, milestoneEvents, reviewEvents, invitationEvents, jobEvents]);
}
