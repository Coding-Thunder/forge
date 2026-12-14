import "server-only";
import { Types, type ClientSession, type QueryFilter } from "mongoose";
import type { PaymentEnvironment } from "@/lib/domain/enums";
import { countedMembershipEnvironments } from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toId, toIso, toIsoOrNull } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { ContractModel } from "@/server/models/contract";
import { MilestoneModel } from "@/server/models/milestone";
import { TransactionModel, type TransactionAttrs } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { WithdrawalModel } from "@/server/models/withdrawal";
import { invoicesByTransaction } from "./invoices";
import type {
  ClientSpendingSummary,
  ContractEarningsRowDTO,
  FreelancerBalance,
  FreelancerEarningsSummary,
  PaymentHistoryRowDTO,
  UnpaidMilestoneDTO,
} from "./types";

/**
 * Money totals for freelancers and clients (docs/ARCHITECTURE.md §22): the
 * one definition F9's dashboards and F7's pages share. Paise throughout.
 *
 * - Paid through FORGE: MILESTONE_PAYMENT transactions CAPTURED through
 *   Razorpay, less their partial refunds (fully refunded ones are REFUNDED
 *   and drop out), in the payment environments this process counts (test and
 *   live never mix).
 * - Off-platform amounts are records, never processed by FORGE: confirmed
 *   (CONFIRMED_OFF_PLATFORM) and awaiting the freelancer's confirmation
 *   (RECORDED_OFF_PLATFORM).
 * - Approved, not yet paid: APPROVED milestones with payment UNPAID or PENDING.
 * - In review: SUBMITTED milestones.
 * Membership payments are never part of these totals. Demo accounts only see
 * demo records (and the UI labels them as simulated).
 */

const PAID_KINDS = ["MILESTONE_PAYMENT"] as const;

interface Subject {
  isDemo: boolean;
}

async function subjectOf(userId: string): Promise<Subject | null> {
  if (!isObjectIdString(userId)) return null;
  await connectDB();
  const user = await UserModel.findById(userId).select({ isDemo: 1 }).lean();
  return user ? { isDemo: Boolean(user.isDemo) } : null;
}

/** Environments whose captured milestone payments count here (demo records carry their own). */
function paidEnvironments(isDemo: boolean): PaymentEnvironment[] | null {
  if (isDemo) return null;
  return countedMembershipEnvironments().filter((environment) => environment !== "NONE");
}

function capturedFilter(field: "user" | "counterparty", userId: string, isDemo: boolean): QueryFilter<TransactionAttrs> {
  const environments = paidEnvironments(isDemo);
  const filter: QueryFilter<TransactionAttrs> = {
    kind: { $in: [...PAID_KINDS] },
    status: "CAPTURED",
    isDemo,
    ...(environments ? { environment: { $in: environments } } : {}),
  };
  if (field === "user") filter.user = userId;
  else filter.counterparty = userId;
  return filter;
}

/** Partial refunds recorded against captured payments, by payment id (Razorpay allows several per payment). */
async function partialRefunds(paymentIds: Types.ObjectId[]): Promise<Map<string, number>> {
  const refunded = new Map<string, number>();
  if (paymentIds.length === 0) return refunded;
  const refunds = await TransactionModel.find({ kind: "REFUND", refundOf: { $in: paymentIds } })
    .select({ amount: 1, refundOf: 1 })
    .lean();
  for (const refund of refunds) {
    if (!refund.refundOf) continue;
    const paymentId = toId(refund.refundOf);
    refunded.set(paymentId, (refunded.get(paymentId) ?? 0) + refund.amount);
  }
  return refunded;
}

/** What a captured payment still counts for after its partial refunds. */
function netOfRefunds(payment: { _id: Types.ObjectId; amount: number }, refunded: Map<string, number>): number {
  return Math.max(0, payment.amount - (refunded.get(toId(payment._id)) ?? 0));
}

/**
 * Captured milestone payments of the payer (`user`) or the payee
 * (`counterparty`), net of their partial refunds, as one aggregation: each
 * payment's REFUND transactions are joined through the `refundOf` index.
 */
async function sumCaptured(field: "user" | "counterparty", userId: string, isDemo: boolean, session: ClientSession | null = null) {
  const environments = paidEnvironments(isDemo);
  const [row] = await TransactionModel.aggregate<{ total: number }>([
    {
      $match: {
        [field]: new Types.ObjectId(userId),
        kind: { $in: [...PAID_KINDS] },
        status: "CAPTURED",
        isDemo,
        ...(environments ? { environment: { $in: environments } } : {}),
      },
    },
    {
      $lookup: {
        from: TransactionModel.collection.collectionName,
        localField: "_id",
        foreignField: "refundOf",
        pipeline: [{ $match: { kind: "REFUND" } }, { $project: { _id: 0, amount: 1 } }],
        as: "refunds",
      },
    },
    { $project: { net: { $max: [0, { $subtract: ["$amount", { $sum: "$refunds.amount" }] }] } } },
    { $group: { _id: null, total: { $sum: "$net" } } },
  ]).session(session);
  return row?.total ?? 0;
}

interface MilestoneBuckets {
  confirmedOffPlatform: number;
  awaitingConfirmation: number;
  recordedOffPlatform: number;
  approvedUnpaid: number;
  inReview: number;
}

function emptyBuckets(): MilestoneBuckets {
  return { confirmedOffPlatform: 0, awaitingConfirmation: 0, recordedOffPlatform: 0, approvedUnpaid: 0, inReview: 0 };
}

function addMilestone(buckets: MilestoneBuckets, milestone: { amount: number; status: string; payment?: { status?: string | null } | null }) {
  const paymentStatus = milestone.payment?.status ?? "UNPAID";
  if (paymentStatus === "CONFIRMED_OFF_PLATFORM") {
    buckets.confirmedOffPlatform += milestone.amount;
    buckets.recordedOffPlatform += milestone.amount;
  } else if (paymentStatus === "RECORDED_OFF_PLATFORM") {
    buckets.awaitingConfirmation += milestone.amount;
    buckets.recordedOffPlatform += milestone.amount;
  } else if (milestone.status === "APPROVED" && (paymentStatus === "UNPAID" || paymentStatus === "PENDING")) {
    buckets.approvedUnpaid += milestone.amount;
  } else if (milestone.status === "SUBMITTED") {
    buckets.inReview += milestone.amount;
  }
}

async function contractIdsFor(field: "freelancer" | "client", userId: string, isDemo: boolean): Promise<Types.ObjectId[]> {
  const contracts = await ContractModel.find({ [field]: userId, isDemo }).select({ _id: 1 }).lean();
  return contracts.map((contract) => contract._id);
}

async function milestoneBuckets(contractIds: Types.ObjectId[], isDemo: boolean): Promise<MilestoneBuckets> {
  const buckets = emptyBuckets();
  if (contractIds.length === 0) return buckets;
  const milestones = await MilestoneModel.find({ contract: { $in: contractIds }, isDemo, status: { $ne: "CANCELLED" } })
    .select({ amount: 1, status: 1, "payment.status": 1 })
    .lean();
  for (const milestone of milestones) addMilestone(buckets, milestone);
  return buckets;
}

export async function getFreelancerEarningsSummary(userId: string): Promise<FreelancerEarningsSummary> {
  const subject = await subjectOf(userId);
  if (!subject) {
    return { paidOnPlatform: 0, confirmedOffPlatform: 0, awaitingConfirmation: 0, approvedUnpaid: 0, inReview: 0, isDemo: false };
  }
  const contractIds = await contractIdsFor("freelancer", userId, subject.isDemo);
  const [paidOnPlatform, buckets] = await Promise.all([
    sumCaptured("counterparty", userId, subject.isDemo),
    milestoneBuckets(contractIds, subject.isDemo),
  ]);
  return {
    paidOnPlatform,
    confirmedOffPlatform: buckets.confirmedOffPlatform,
    awaitingConfirmation: buckets.awaitingConfirmation,
    approvedUnpaid: buckets.approvedUnpaid,
    inReview: buckets.inReview,
    isDemo: subject.isDemo,
  };
}

export async function getClientSpendingSummary(userId: string): Promise<ClientSpendingSummary> {
  const subject = await subjectOf(userId);
  if (!subject) return { paidOnPlatform: 0, recordedOffPlatform: 0, approvedUnpaid: 0, isDemo: false };
  const contractIds = await contractIdsFor("client", userId, subject.isDemo);
  const [paidOnPlatform, buckets] = await Promise.all([
    sumCaptured("user", userId, subject.isDemo),
    milestoneBuckets(contractIds, subject.isDemo),
  ]);
  return {
    paidOnPlatform,
    recordedOffPlatform: buckets.recordedOffPlatform,
    approvedUnpaid: buckets.approvedUnpaid,
    isDemo: subject.isDemo,
  };
}

/**
 * What a freelancer can withdraw: milestone payments captured through FORGE,
 * less open (REQUESTED or APPROVED) and paid-out withdrawals. Pass `session`
 * to read inside a transaction.
 */
export async function computeFreelancerBalance(
  userId: string,
  isDemo: boolean,
  session: ClientSession | null = null,
): Promise<FreelancerBalance> {
  const [earned, withdrawals] = await Promise.all([
    sumCaptured("counterparty", userId, isDemo, session),
    WithdrawalModel.find({ freelancer: userId, isDemo, status: { $in: ["REQUESTED", "APPROVED", "PAID"] } })
      .select({ amount: 1, status: 1 })
      .session(session)
      .lean(),
  ]);
  let pending = 0;
  let withdrawn = 0;
  for (const withdrawal of withdrawals) {
    if (withdrawal.status === "PAID") withdrawn += withdrawal.amount;
    else pending += withdrawal.amount;
  }
  return { available: Math.max(0, earned - pending - withdrawn), pending, withdrawn };
}

export async function getFreelancerBalance(userId: string): Promise<FreelancerBalance> {
  const subject = await subjectOf(userId);
  if (!subject) return { available: 0, pending: 0, withdrawn: 0 };
  return computeFreelancerBalance(userId, subject.isDemo);
}

/** Per-contract totals for the freelancer earnings page, newest contracts first. */
export async function listFreelancerContractEarnings(userId: string, limit = 50): Promise<ContractEarningsRowDTO[]> {
  const subject = await subjectOf(userId);
  if (!subject) return [];
  const contracts = await ContractModel.find({ freelancer: userId, isDemo: subject.isDemo })
    .sort({ createdAt: -1 })
    .limit(limit)
    .select({ title: 1, client: 1, paymentMode: 1, status: 1, isDemo: 1 })
    .lean();
  if (contracts.length === 0) return [];
  const ids = contracts.map((contract) => contract._id);
  const [milestones, payments, clients] = await Promise.all([
    MilestoneModel.find({ contract: { $in: ids }, status: { $ne: "CANCELLED" } })
      .select({ contract: 1, amount: 1, status: 1, "payment.status": 1 })
      .lean(),
    TransactionModel.find({ ...capturedFilter("counterparty", userId, subject.isDemo), "refs.contract": { $in: ids } })
      .select({ amount: 1, "refs.contract": 1 })
      .lean(),
    UserModel.find({ _id: { $in: contracts.map((contract) => contract.client) } })
      .select({ fullName: 1 })
      .lean(),
  ]);
  const refunded = await partialRefunds(payments.map((payment) => payment._id));
  const names = new Map(clients.map((client) => [toId(client._id), client.fullName]));
  const buckets = new Map(ids.map((id) => [toId(id), emptyBuckets()]));
  for (const milestone of milestones) {
    const bucket = buckets.get(toId(milestone.contract));
    if (bucket) addMilestone(bucket, milestone);
  }
  const paid = new Map<string, number>();
  for (const payment of payments) {
    const contractId = payment.refs.contract ? toId(payment.refs.contract) : null;
    if (contractId) paid.set(contractId, (paid.get(contractId) ?? 0) + netOfRefunds(payment, refunded));
  }
  return contracts.map((contract) => {
    const id = toId(contract._id);
    const bucket = buckets.get(id) ?? emptyBuckets();
    return {
      contractId: id,
      title: contract.title,
      counterpartyName: names.get(toId(contract.client)) ?? "Former member",
      paymentMode: contract.paymentMode,
      contractStatus: contract.status,
      paidOnPlatform: paid.get(id) ?? 0,
      confirmedOffPlatform: bucket.confirmedOffPlatform,
      awaitingConfirmation: bucket.awaitingConfirmation,
      approvedUnpaid: bucket.approvedUnpaid,
      inReview: bucket.inReview,
      isDemo: Boolean(contract.isDemo),
    };
  });
}

/** A client's approved milestones that are not paid yet, across contracts (oldest approval first). */
export async function listApprovedUnpaidMilestones(userId: string, limit = 100): Promise<UnpaidMilestoneDTO[]> {
  const subject = await subjectOf(userId);
  if (!subject) return [];
  const contracts = await ContractModel.find({ client: userId, isDemo: subject.isDemo })
    .select({ title: 1, freelancer: 1, paymentMode: 1, isDemo: 1 })
    .lean();
  if (contracts.length === 0) return [];
  const byId = new Map(contracts.map((contract) => [toId(contract._id), contract]));
  const milestones = await MilestoneModel.find({
    contract: { $in: contracts.map((contract) => contract._id) },
    status: "APPROVED",
    "payment.status": { $in: ["UNPAID", "PENDING"] },
  })
    .sort({ "approval.at": 1, order: 1 })
    .limit(limit)
    .select({ contract: 1, title: 1, amount: 1, approval: 1, payment: 1, isDemo: 1 })
    .lean();
  if (milestones.length === 0) return [];
  const [freelancers, open] = await Promise.all([
    UserModel.find({ _id: { $in: contracts.map((contract) => contract.freelancer) } })
      .select({ fullName: 1 })
      .lean(),
    TransactionModel.find({
      "refs.milestone": { $in: milestones.map((milestone) => milestone._id) },
      kind: "MILESTONE_PAYMENT",
      status: "PENDING",
    })
      .select({ "refs.milestone": 1 })
      .lean(),
  ]);
  const names = new Map(freelancers.map((freelancer) => [toId(freelancer._id), freelancer.fullName]));
  const pendingIds = new Set(open.flatMap((tx) => (tx.refs.milestone ? [toId(tx.refs.milestone)] : [])));
  return milestones.flatMap((milestone) => {
    const contract = byId.get(toId(milestone.contract));
    if (!contract) return [];
    return [
      {
        milestoneId: toId(milestone._id),
        milestoneTitle: milestone.title,
        amount: milestone.amount,
        approvedAt: toIsoOrNull(milestone.approval?.at ?? null),
        contractId: toId(contract._id),
        contractTitle: contract.title,
        freelancerName: names.get(toId(contract.freelancer)) ?? "Former member",
        paymentMode: contract.paymentMode,
        paymentStatus: milestone.payment.status,
        checkoutPending: pendingIds.has(toId(milestone._id)),
        isDemo: Boolean(milestone.isDemo || contract.isDemo),
      },
    ];
  });
}

/** History rows for milestone payment and refund transactions (with milestone titles and the payer's invoices). */
async function paymentHistoryRows(docs: LeanDocument<TransactionAttrs>[]): Promise<PaymentHistoryRowDTO[]> {
  if (docs.length === 0) return [];
  const milestoneIds = docs.flatMap((doc) => (doc.refs.milestone ? [doc.refs.milestone] : []));
  const [milestones, invoices] = await Promise.all([
    MilestoneModel.find({ _id: { $in: milestoneIds } })
      .select({ title: 1 })
      .lean(),
    invoicesByTransaction(docs.map((doc) => doc._id)),
  ]);
  const titles = new Map(milestones.map((milestone) => [toId(milestone._id), milestone.title]));
  return docs.map((doc) => {
    const title = doc.refs.milestone ? titles.get(toId(doc.refs.milestone)) : undefined;
    const invoice = invoices.get(toId(doc._id)) ?? null;
    return {
      id: toId(doc._id),
      kind: doc.kind,
      amount: doc.amount,
      currency: doc.currency,
      status: doc.status,
      environment: doc.environment,
      description: doc.kind === "REFUND" ? `Refund${title ? `: ${title}` : ""}` : title ? `Milestone: ${title}` : "Milestone payment",
      createdAt: toIso(doc.createdAt),
      capturedAt: toIsoOrNull(doc.capturedAt ?? null),
      failureReason: doc.failureReason ?? null,
      invoiceId: invoice?.id ?? null,
      invoiceNumber: invoice?.number ?? null,
    };
  });
}

/**
 * Milestone payments made through FORGE by a client, with refunds, newest
 * first (kept apart from membership payments everywhere).
 */
export async function listMilestonePaymentHistory(userId: string, limit = 50): Promise<PaymentHistoryRowDTO[]> {
  if (!isObjectIdString(userId)) return [];
  await connectDB();
  const docs = await TransactionModel.find({
    user: userId,
    $or: [{ kind: "MILESTONE_PAYMENT" }, { kind: "REFUND", "refs.milestone": { $ne: null } }],
    status: { $ne: "CREATED" },
  })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
  return paymentHistoryRows(docs);
}

/**
 * Milestone payments clients made to a freelancer through FORGE (captured,
 * or captured and later refunded), and the refunds of those payments, newest
 * first. Checkouts that never completed are the client's business and are not
 * listed. The invoices are the client's, so rows carry none.
 */
export async function listFreelancerPaymentHistory(userId: string, limit = 50): Promise<PaymentHistoryRowDTO[]> {
  const subject = await subjectOf(userId);
  if (!subject) return [];
  const docs = await TransactionModel.find({
    counterparty: userId,
    isDemo: subject.isDemo,
    $or: [
      { kind: "MILESTONE_PAYMENT", status: { $in: ["CAPTURED", "REFUNDED"] } },
      { kind: "REFUND", "refs.milestone": { $ne: null } },
    ],
  })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
  const rows = await paymentHistoryRows(docs);
  return rows.map((row) => ({ ...row, invoiceId: null, invoiceNumber: null }));
}
