import "server-only";
import type { QueryFilter, Types } from "mongoose";
import type { ContractStatus } from "@/lib/domain/enums";
import { isPaymentsConfigured } from "@/lib/env";
import { pluralize } from "@/lib/format";
import { paginated, pageSkip, type PageParams } from "@/lib/pagination";
import { CONTRACT_TABS, type ContractTab } from "@/lib/validation/contracts";
import type { Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { ClientProfileModel } from "@/server/models/client-profile";
import { ContractModel, type ContractAttrs } from "@/server/models/contract";
import { DisputeModel, type DisputeAttrs } from "@/server/models/dispute";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { JobModel } from "@/server/models/job";
import { MilestoneModel } from "@/server/models/milestone";
import { ReviewModel, type ReviewAttrs } from "@/server/models/review";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { reviewWindowEnd } from "@/server/services/reviews/service";
import type { FileRefAttrs } from "@/server/models/_shared";
import { FORMER_MEMBER, loadContractForViewer, type ContractParty, type LeanContract, type LeanMilestone } from "./shared";
import type {
  ContractListDTO,
  ContractListItemDTO,
  ContractPartyDTO,
  ContractPermissionsDTO,
  ContractTabCounts,
  ContractWorkspaceDTO,
  DisputeViewDTO,
  FileRefViewDTO,
  MilestoneDTO,
  ReviewViewDTO,
} from "./types";

/**
 * Contract reads (F5) for the project pages (freelancers) and the contract
 * pages (clients). Only the two parties see a contract; everyone else gets
 * "not found". Reads work in a support view (the viewer is the viewed member).
 */

type LeanDispute = LeanDocument<DisputeAttrs>;
type LeanReview = LeanDocument<ReviewAttrs>;

export const TAB_STATUSES: Record<ContractTab, readonly ContractStatus[]> = {
  offers: ["PENDING_ACCEPTANCE"],
  active: ["ACTIVE", "DISPUTED"],
  completed: ["COMPLETED"],
  closed: ["CANCELLED", "DECLINED"],
};

function viewerSide(viewer: Pick<Viewer, "role">): ContractParty | null {
  if (viewer.role === "CLIENT") return "CLIENT";
  if (viewer.role === "FREELANCER") return "FREELANCER";
  return null;
}

function partyFilter(viewer: Pick<Viewer, "id">, side: ContractParty): QueryFilter<ContractAttrs> {
  return side === "CLIENT" ? { client: viewer.id } : { freelancer: viewer.id };
}

function toFileRefView(file: FileRefAttrs): FileRefViewDTO {
  return { file: file.file.toHexString(), url: file.url, name: file.name, size: file.size, mimeType: file.mimeType };
}

/** Names, avatars and subtitles of the given users. */
async function loadParties(ids: readonly Types.ObjectId[]): Promise<Map<string, ContractPartyDTO>> {
  const unique = [...new Map(ids.map((id) => [id.toHexString(), id])).values()];
  if (unique.length === 0) return new Map();
  const [users, freelancers, clients] = await Promise.all([
    UserModel.find({ _id: { $in: unique } }).select({ fullName: 1, username: 1, avatar: 1, role: 1, deletedAt: 1 }).lean(),
    FreelancerProfileModel.find({ user: { $in: unique } }).select({ user: 1, headline: 1, visibility: 1 }).lean(),
    ClientProfileModel.find({ user: { $in: unique } }).select({ user: 1, companyName: 1 }).lean(),
  ]);
  const freelancerByUser = new Map(freelancers.map((profile) => [profile.user.toHexString(), profile]));
  const clientByUser = new Map(clients.map((profile) => [profile.user.toHexString(), profile]));
  const parties = new Map<string, ContractPartyDTO>();
  for (const id of unique) {
    const key = id.toHexString();
    const user = users.find((candidate) => candidate._id.equals(id));
    if (!user || user.deletedAt) {
      parties.set(key, { id: key, fullName: FORMER_MEMBER, username: null, avatarUrl: null, subtitle: null, profileHref: null });
      continue;
    }
    const freelancer = freelancerByUser.get(key);
    const client = clientByUser.get(key);
    const username = user.username ?? null;
    parties.set(key, {
      id: key,
      fullName: user.fullName,
      username,
      avatarUrl: user.avatar ?? null,
      subtitle: (user.role === "CLIENT" ? client?.companyName : freelancer?.headline)?.trim() || null,
      profileHref:
        user.role === "FREELANCER" && username && freelancer?.visibility !== "PRIVATE" ? `/freelancers/${username}` : null,
    });
  }
  return parties;
}

function missingParty(id: Types.ObjectId): ContractPartyDTO {
  return { id: id.toHexString(), fullName: FORMER_MEMBER, username: null, avatarUrl: null, subtitle: null, profileHref: null };
}

type MilestoneSummary = Pick<LeanMilestone, "_id" | "contract" | "status" | "amount" | "payment" | "title" | "order">;

/** What the viewer should do next on a contract, or null when nothing waits on them. */
export function nextActionFor(
  contract: Pick<LeanContract, "status">,
  party: ContractParty,
  milestones: readonly Pick<MilestoneSummary, "status" | "payment" | "title" | "order">[],
  options: { reviewed: boolean; reviewOpen: boolean; paymentMode: LeanContract["paymentMode"] },
): string | null {
  const open = [...milestones].filter((milestone) => milestone.status !== "CANCELLED").sort((a, b) => a.order - b.order);
  const count = (status: LeanMilestone["status"]) => open.filter((milestone) => milestone.status === status).length;
  const unpaid = open.filter((milestone) => milestone.status === "APPROVED" && milestone.payment.status === "UNPAID").length;
  switch (contract.status) {
    case "PENDING_ACCEPTANCE":
      return party === "FREELANCER" ? "Accept or decline the offer" : null;
    case "DISPUTED":
      return "The FORGE team is reviewing the dispute";
    case "COMPLETED":
    case "CANCELLED":
      if (party === "CLIENT" && unpaid > 0) return `Settle ${pluralize(unpaid, "approved milestone")}`;
      if (party === "FREELANCER" && options.paymentMode === "OFF_PLATFORM") {
        const toConfirm = open.filter((milestone) => milestone.payment.status === "RECORDED_OFF_PLATFORM").length;
        if (toConfirm > 0) return `Confirm ${pluralize(toConfirm, "payment")}`;
      }
      return contract.status === "COMPLETED" && options.reviewOpen && !options.reviewed ? "Leave a review" : null;
    case "DECLINED":
      return null;
    case "ACTIVE":
      break;
  }
  if (party === "CLIENT") {
    const submitted = count("SUBMITTED");
    if (submitted > 0) return `Review ${pluralize(submitted, "submitted milestone")}`;
    if (unpaid > 0) return options.paymentMode === "RAZORPAY" ? `Pay ${pluralize(unpaid, "approved milestone")}` : `Record ${pluralize(unpaid, "payment")}`;
    if (open.length > 0 && open.every((milestone) => milestone.status === "APPROVED")) return "Complete the contract";
    return null;
  }
  const changes = count("CHANGES_REQUESTED");
  if (changes > 0) return `Make the requested changes`;
  const inProgress = open.find((milestone) => milestone.status === "IN_PROGRESS");
  if (inProgress) return `Submit "${inProgress.title}"`;
  if (options.paymentMode === "OFF_PLATFORM") {
    const toConfirm = open.filter((milestone) => milestone.payment.status === "RECORDED_OFF_PLATFORM").length;
    if (toConfirm > 0) return `Confirm ${pluralize(toConfirm, "payment")}`;
  }
  const next = open.find((milestone) => milestone.status === "PENDING");
  if (next && count("SUBMITTED") === 0) return `Start "${next.title}"`;
  return null;
}

async function tabCounts(viewer: Pick<Viewer, "id">, side: ContractParty): Promise<ContractTabCounts> {
  const rows = isObjectIdString(viewer.id)
    ? await ContractModel.aggregate<{ _id: ContractStatus; count: number }>([
        { $match: { [side === "CLIENT" ? "client" : "freelancer"]: toObjectId(viewer.id) } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
    : [];
  const byStatus = new Map(rows.map((row) => [row._id, row.count]));
  const counts = {} as ContractTabCounts;
  for (const tab of CONTRACT_TABS) {
    counts[tab] = TAB_STATUSES[tab].reduce((sum, status) => sum + (byStatus.get(status) ?? 0), 0);
  }
  return counts;
}

/** The viewer's contracts on one tab, newest first, with the counts of every tab. */
export async function listContracts(
  viewer: Pick<Viewer, "id" | "role">,
  options: { tab: ContractTab; params: PageParams },
): Promise<ContractListDTO> {
  const side = viewerSide(viewer);
  if (!side) {
    const empty = { offers: 0, active: 0, completed: 0, closed: 0 };
    return { ...paginated([], 0, options.params), tab: options.tab, counts: empty };
  }
  await connectDB();
  const filter: QueryFilter<ContractAttrs> = { ...partyFilter(viewer, side), status: { $in: [...TAB_STATUSES[options.tab]] } };
  const [counts, total, contracts] = await Promise.all([
    tabCounts(viewer, side),
    ContractModel.countDocuments(filter),
    ContractModel.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(pageSkip(options.params))
      .limit(options.params.pageSize)
      .lean<LeanContract[]>(),
  ]);
  const ids = contracts.map((contract) => contract._id);
  const others = contracts.map((contract) => (side === "CLIENT" ? contract.freelancer : contract.client));
  const [parties, jobs, milestones, reviews] = await Promise.all([
    loadParties(others),
    JobModel.find({ _id: { $in: contracts.map((contract) => contract.job) } }).select({ title: 1 }).lean(),
    MilestoneModel.find({ contract: { $in: ids } })
      .select({ contract: 1, status: 1, amount: 1, payment: 1, title: 1, order: 1 })
      .lean<MilestoneSummary[]>(),
    ReviewModel.find({ contract: { $in: ids }, reviewer: viewer.id }).select({ contract: 1 }).lean(),
  ]);
  const jobTitle = new Map(jobs.map((job) => [job._id.toHexString(), job.title]));
  const reviewed = new Set(reviews.map((review) => review.contract.toHexString()));
  const now = Date.now();
  const items: ContractListItemDTO[] = contracts.map((contract) => {
    const key = contract._id.toHexString();
    const own = milestones.filter((milestone) => milestone.contract.equals(contract._id));
    const active = own.filter((milestone) => milestone.status !== "CANCELLED");
    const approved = active.filter((milestone) => milestone.status === "APPROVED");
    const other = side === "CLIENT" ? contract.freelancer : contract.client;
    const windowEnd = reviewWindowEnd(contract);
    return {
      id: key,
      title: contract.title,
      status: contract.status,
      type: contract.type,
      amount: contract.amount,
      paymentMode: contract.paymentMode,
      otherParty: parties.get(other.toHexString()) ?? missingParty(other),
      jobTitle: jobTitle.get(contract.job.toHexString()) ?? null,
      startDate: toIso(contract.startDate),
      deadline: toIsoOrNull(contract.deadline ?? null),
      createdAt: toIso(contract.createdAt),
      completedAt: toIsoOrNull(contract.completedAt ?? null),
      progress: {
        total: active.length,
        approved: approved.length,
        submitted: active.filter((milestone) => milestone.status === "SUBMITTED").length,
      },
      approvedAmount: approved.reduce((sum, milestone) => sum + milestone.amount, 0),
      nextAction: nextActionFor(contract, side, own, {
        reviewed: reviewed.has(key),
        reviewOpen: Boolean(windowEnd && windowEnd.getTime() > now),
        paymentMode: contract.paymentMode,
      }),
      isDemo: Boolean(contract.isDemo),
    };
  });
  return { ...paginated(items, total, options.params), tab: options.tab, counts };
}

function toMilestoneDTO(milestone: LeanMilestone, names: Map<string, string>, facts: MilestonePaymentFacts): MilestoneDTO {
  return {
    id: milestone._id.toHexString(),
    order: milestone.order,
    title: milestone.title,
    description: milestone.description ?? null,
    amount: milestone.amount,
    dueDate: toIsoOrNull(milestone.dueDate ?? null),
    status: milestone.status,
    submission: milestone.submission
      ? {
          note: milestone.submission.note,
          links: milestone.submission.links,
          files: milestone.submission.files.map(toFileRefView),
          at: toIso(milestone.submission.at),
        }
      : null,
    revisions: milestone.revisions.map((revision) => ({
      note: revision.note,
      at: toIso(revision.at),
      byName: names.get(revision.by.toHexString()) ?? FORMER_MEMBER,
    })),
    approval: milestone.approval
      ? { at: toIso(milestone.approval.at), feedback: milestone.approval.feedback ?? null }
      : null,
    payment: {
      status: milestone.payment.status,
      recordedAt: toIsoOrNull(milestone.payment.recordedAt ?? null),
      confirmedAt: toIsoOrNull(milestone.payment.confirmedAt ?? null),
      reference: milestone.payment.reference ?? null,
      checkoutPending: facts.pending.has(milestone._id.toHexString()),
      refunds: facts.refunds.get(milestone._id.toHexString()) ?? [],
    },
  };
}

function toDisputeView(
  dispute: LeanDispute,
  viewerId: string,
  names: Map<string, string>,
  milestones: readonly LeanMilestone[],
): DisputeViewDTO {
  const milestoneId = dispute.milestone ?? null;
  const milestone = milestoneId ? milestones.find((candidate) => candidate._id.equals(milestoneId)) : null;
  return {
    id: dispute._id.toHexString(),
    status: dispute.status,
    reason: dispute.reason,
    description: dispute.description,
    milestone: milestone ? { id: milestone._id.toHexString(), title: milestone.title } : null,
    raisedByName: names.get(dispute.raisedBy.toHexString()) ?? FORMER_MEMBER,
    raisedByViewer: dispute.raisedBy.toHexString() === viewerId,
    evidence: dispute.evidence.map(toFileRefView),
    resolution: dispute.resolution
      ? { outcome: dispute.resolution.outcome, note: dispute.resolution.note, at: toIso(dispute.resolution.at) }
      : null,
    createdAt: toIso(dispute.createdAt),
  };
}

function toReviewView(review: LeanReview, names: Map<string, string>): ReviewViewDTO {
  return {
    id: review._id.toHexString(),
    direction: review.direction,
    rating: review.rating,
    comment: review.comment,
    reviewerName: names.get(review.reviewer.toHexString()) ?? FORMER_MEMBER,
    createdAt: toIso(review.createdAt),
    isDemo: Boolean(review.isDemo),
  };
}

/**
 * Approved, unpaid milestones of a RAZORPAY contract with a payment Razorpay
 * is still confirming (F7's transactions; read only), so the page shows
 * "being confirmed" instead of a second pay button.
 */
interface MilestonePaymentFacts {
  /** Milestones with a Razorpay payment waiting for confirmation. */
  pending: Set<string>;
  /** Refunds of milestone payments made through FORGE, by milestone id (`full`: the whole payment in one refund). */
  refunds: Map<string, MilestoneDTO["payment"]["refunds"]>;
}

/** Open checkouts and refunds of the contract's milestone payments through FORGE (RAZORPAY contracts only). */
async function milestonePaymentFacts(contract: LeanContract, milestones: readonly LeanMilestone[]): Promise<MilestonePaymentFacts> {
  const facts: MilestonePaymentFacts = { pending: new Set(), refunds: new Map() };
  if (contract.paymentMode !== "RAZORPAY" || milestones.length === 0) return facts;
  const unpaid = milestones.filter(
    (milestone) => milestone.status === "APPROVED" && (milestone.payment.status === "UNPAID" || milestone.payment.status === "PENDING"),
  );
  const [pending, refunds] = await Promise.all([
    unpaid.length === 0
      ? Promise.resolve([])
      : TransactionModel.find({
          kind: "MILESTONE_PAYMENT",
          status: "PENDING",
          "refs.milestone": { $in: unpaid.map((milestone) => milestone._id) },
        })
          .select({ "refs.milestone": 1 })
          .lean(),
    TransactionModel.find({ kind: "REFUND", "refs.milestone": { $in: milestones.map((milestone) => milestone._id) } })
      .sort({ createdAt: 1 })
      .select({ "refs.milestone": 1, amount: 1, createdAt: 1, refundOf: 1 })
      .lean(),
  ]);
  for (const transaction of pending) {
    if (transaction.refs.milestone) facts.pending.add(transaction.refs.milestone.toHexString());
  }
  if (refunds.length > 0) {
    const originals = await TransactionModel.find({ _id: { $in: refunds.flatMap((refund) => (refund.refundOf ? [refund.refundOf] : [])) } })
      .select({ amount: 1 })
      .lean();
    const paid = new Map(originals.map((original) => [original._id.toHexString(), original.amount]));
    for (const refund of refunds) {
      if (!refund.refs.milestone) continue;
      const key = refund.refs.milestone.toHexString();
      const list = facts.refunds.get(key) ?? [];
      const original = refund.refundOf ? paid.get(refund.refundOf.toHexString()) : undefined;
      list.push({ amount: refund.amount, at: toIso(refund.createdAt), full: original !== undefined && refund.amount >= original });
      facts.refunds.set(key, list);
    }
  }
  return facts;
}

/** Everything a contract page shows, for one of the contract's parties. */
export async function getContractWorkspace(viewer: Pick<Viewer, "id">, contractId: string): Promise<ContractWorkspaceDTO> {
  const { contract, party } = await loadContractForViewer(viewer, contractId);
  const [milestones, disputes, reviews, job, parties] = await Promise.all([
    MilestoneModel.find({ contract: contract._id }).sort({ order: 1, _id: 1 }).lean<LeanMilestone[]>(),
    DisputeModel.find({ contract: contract._id }).sort({ createdAt: -1, _id: -1 }).lean<LeanDispute[]>(),
    ReviewModel.find({ contract: contract._id }).lean<LeanReview[]>(),
    JobModel.findById(contract.job).select({ title: 1 }).lean(),
    loadParties([contract.client, contract.freelancer]),
  ]);
  const userIds = [
    contract.client,
    contract.freelancer,
    ...contract.statusHistory.flatMap((entry) => (entry.by ? [entry.by] : [])),
    ...(contract.cancellation ? [contract.cancellation.by] : []),
    ...milestones.flatMap((milestone) => milestone.revisions.map((revision) => revision.by)),
    ...disputes.map((dispute) => dispute.raisedBy),
    ...reviews.map((review) => review.reviewer),
  ];
  const names = new Map<string, string>();
  const users = await UserModel.find({ _id: { $in: [...new Set(userIds.map((id) => id.toHexString()))] } })
    .select({ fullName: 1, role: 1, deletedAt: 1 })
    .lean();
  const staff = new Set<string>();
  for (const user of users) {
    names.set(user._id.toHexString(), user.deletedAt ? FORMER_MEMBER : user.fullName);
    if (user.role === "ADMIN" || user.role === "SUPER_ADMIN") staff.add(user._id.toHexString());
  }
  // Admin decisions read as the FORGE team, never a staff member's name.
  for (const id of staff) names.set(id, "FORGE team");

  const paymentFacts = await milestonePaymentFacts(contract, milestones);

  const open = milestones.filter((milestone) => milestone.status !== "CANCELLED");
  const approved = open.filter((milestone) => milestone.status === "APPROVED");
  const settled = approved.filter((milestone) => milestone.payment.status !== "UNPAID" && milestone.payment.status !== "PENDING");
  const openDispute = disputes.find((dispute) => dispute.status === "OPEN" || dispute.status === "UNDER_REVIEW") ?? null;
  const shownDispute = openDispute ?? disputes[0] ?? null;
  const viewerId = viewer.id;
  // A removed review still counts as written (one review per party), but is not shown.
  const wroteReview = reviews.some((review) => review.reviewer.toHexString() === viewerId);
  const visibleReviews = reviews.filter((review) => !review.deletedAt);
  const mine = visibleReviews.find((review) => review.reviewer.toHexString() === viewerId) ?? null;
  const theirs = visibleReviews.find((review) => review.reviewer.toHexString() !== viewerId) ?? null;
  const windowEnd = reviewWindowEnd(contract);
  const reviewOpen = contract.status === "COMPLETED" && Boolean(windowEnd && windowEnd.getTime() > Date.now());
  const allSettledForCompletion =
    open.length > 0 && open.every((milestone) => milestone.status === "APPROVED") && approved.length > 0;

  const can: ContractPermissionsDTO = {
    acceptOffer: contract.status === "PENDING_ACCEPTANCE" && party === "FREELANCER",
    declineOffer: contract.status === "PENDING_ACCEPTANCE" && party === "FREELANCER",
    withdrawOffer: contract.status === "PENDING_ACCEPTANCE" && party === "CLIENT",
    complete: contract.status === "ACTIVE" && party === "CLIENT" && allSettledForCompletion,
    cancel: contract.status === "ACTIVE" && !openDispute,
    openDispute: contract.status === "ACTIVE" && !openDispute,
    addMilestone: contract.status === "ACTIVE" && party === "CLIENT",
    review: reviewOpen && !wroteReview,
  };

  const client = parties.get(contract.client.toHexString()) ?? missingParty(contract.client);
  const freelancer = parties.get(contract.freelancer.toHexString()) ?? missingParty(contract.freelancer);
  const cancellationBy = contract.cancellation?.by ?? null;
  return {
    viewerParty: party,
    contract: {
      id: contract._id.toHexString(),
      title: contract.title,
      terms: contract.terms,
      type: contract.type,
      amount: contract.amount,
      paymentMode: contract.paymentMode,
      status: contract.status,
      startDate: toIso(contract.startDate),
      deadline: toIsoOrNull(contract.deadline ?? null),
      acceptedAt: toIsoOrNull(contract.acceptedAt ?? null),
      completedAt: toIsoOrNull(contract.completedAt ?? null),
      createdAt: toIso(contract.createdAt),
      cancellation:
        contract.cancellation && cancellationBy
          ? {
              byName: names.get(cancellationBy.toHexString()) ?? FORMER_MEMBER,
              byParty: cancellationBy.equals(contract.client)
                ? "CLIENT"
                : cancellationBy.equals(contract.freelancer)
                  ? "FREELANCER"
                  : null,
              reason: contract.cancellation.reason,
              at: toIso(contract.cancellation.at),
            }
          : null,
      isDemo: Boolean(contract.isDemo),
      jobId: contract.job.toHexString(),
      jobTitle: job?.title ?? null,
      proposalId: contract.proposal.toHexString(),
    },
    client,
    freelancer,
    milestones: milestones.map((milestone) => toMilestoneDTO(milestone, names, paymentFacts)),
    totals: {
      planned: open.reduce((sum, milestone) => sum + milestone.amount, 0),
      approved: approved.reduce((sum, milestone) => sum + milestone.amount, 0),
      settled: settled.reduce((sum, milestone) => sum + milestone.amount, 0),
      approvedUnpaid: approved
        .filter((milestone) => milestone.payment.status === "UNPAID" || milestone.payment.status === "PENDING")
        .reduce((sum, milestone) => sum + milestone.amount, 0),
    },
    events: contract.statusHistory.map((entry, index) => ({
      id: `${index}-${entry.status}`,
      status: entry.status,
      at: toIso(entry.at),
      byName: entry.by ? (names.get(entry.by.toHexString()) ?? FORMER_MEMBER) : null,
      note: entry.note ?? null,
    })),
    dispute: shownDispute ? toDisputeView(shownDispute, viewerId, names, milestones) : null,
    reviews: {
      mine: mine ? toReviewView(mine, names) : null,
      theirs: theirs ? toReviewView(theirs, names) : null,
      windowEndsAt: contract.status === "COMPLETED" && windowEnd ? windowEnd.toISOString() : null,
      open: reviewOpen,
    },
    can,
    paymentsConfigured: isPaymentsConfigured(),
  };
}
