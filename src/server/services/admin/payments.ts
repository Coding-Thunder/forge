import "server-only";
import type { QueryFilter, Types } from "mongoose";
import {
  PAYMENT_ENVIRONMENTS,
  PAYMENT_PROVIDERS,
  TRANSACTION_KINDS,
  TRANSACTION_STATUSES,
  WEBHOOK_EVENT_STATUSES,
  WITHDRAWAL_STATUSES,
  type PaymentEnvironment,
  type PaymentProvider,
  type PaymentReviewReason,
  type SubscriptionPlan,
  type TransactionKind,
  type TransactionStatus,
  type WebhookEventStatus,
  type WithdrawalMethod,
  type WithdrawalStatus,
} from "@/lib/domain/enums";
import { absoluteUrl, env } from "@/lib/env";
import type { PageParams, Paginated } from "@/lib/pagination";
import type { DataRealmFilter } from "@/lib/validation/admin";
import { searchParamEnum, searchParamObjectId, type SearchParamsRecord } from "@/lib/validation/common";
import { connectDB } from "@/server/db/connect";
import { isTestModeVisible } from "@/server/services/analytics/shared";
import { isObjectIdString, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { paginateModel, type LeanDocument } from "@/server/db/pagination";
import { NotFoundError } from "@/server/errors";
import { InvoiceModel } from "@/server/models/invoice";
import { TransactionModel, type TransactionAttrs } from "@/server/models/transaction";
import { WebhookEventModel, type WebhookEventAttrs } from "@/server/models/webhook-event";
import { WithdrawalModel, type WithdrawalAttrs } from "@/server/models/withdrawal";
import { RAZORPAY_WEBHOOK_PATH, razorpayConfigurationFor, type RazorpayConfigurationSummary } from "@/server/payments/configuration";
import {
  assertAdminPermission,
  loadUserRefs,
  parseDataRealm,
  realmFilter,
  userRefOrMissing,
  type AdminUserRefDTO,
  type AdminViewer,
} from "./shared";

/**
 * Payments in the admin console (F8, admin.payments.read). Live, test and
 * off-platform records are always labelled and never added together.
 * Refunds and withdrawal decisions go through F7's services (the actions in
 * `src/server/actions/admin/payments.ts`); this module only reads.
 */

/**
 * Captured payments flagged for an admin's review and not yet marked reviewed
 * (§21; uses the partial review index).
 */
const NEEDS_REVIEW_FILTER: QueryFilter<TransactionAttrs> = {
  isDemo: false,
  "review.flaggedAt": { $type: "date" },
  "review.resolvedAt": null,
};

// Payment configuration (§21) ------------------------------------------------------------------

export interface PaymentConfigurationDTO extends RazorpayConfigurationSummary {
  lastWebhook: { event: string; status: WebhookEventStatus | null; receivedAt: string; error: string | null } | null;
  /** Captured (or later refunded) Razorpay payments on real records, by environment. */
  capturedPayments: { LIVE: number; TEST: number };
  /** False in a real production deployment without TEST records: the panel then shows live payments only. */
  testModeVisible: boolean;
  /** Captured payments flagged for an admin's review (late or no-longer-eligible membership payments, §21). */
  paymentsToReview: number;
}

export async function getPaymentConfiguration(viewer: AdminViewer): Promise<PaymentConfigurationDTO> {
  assertAdminPermission(viewer, "admin.payments.read");
  await connectDB();
  const [lastWebhook, captured, paymentsToReview] = await Promise.all([
    WebhookEventModel.findOne({ provider: "RAZORPAY" }).sort({ receivedAt: -1 }).lean(),
    TransactionModel.aggregate<{ _id: PaymentEnvironment; count: number }>([
      {
        $match: {
          isDemo: false,
          provider: "RAZORPAY",
          kind: { $in: ["SUBSCRIPTION_PAYMENT", "MILESTONE_PAYMENT"] },
          status: { $in: ["CAPTURED", "REFUNDED"] },
          environment: { $in: ["LIVE", "TEST"] },
        },
      },
      { $group: { _id: "$environment", count: { $sum: 1 } } },
    ]),
    TransactionModel.countDocuments(NEEDS_REVIEW_FILTER),
  ]);
  const capturedPayments = { LIVE: 0, TEST: 0 };
  for (const row of captured) if (row._id === "LIVE" || row._id === "TEST") capturedPayments[row._id] = row.count;
  return {
    ...razorpayConfigurationFor(env(), absoluteUrl(RAZORPAY_WEBHOOK_PATH)),
    lastWebhook: lastWebhook
      ? {
          event: lastWebhook.event,
          status: lastWebhook.status ?? null,
          receivedAt: toIso(lastWebhook.receivedAt),
          error: lastWebhook.error ?? null,
        }
      : null,
    capturedPayments,
    testModeVisible: isTestModeVisible(capturedPayments.TEST),
    paymentsToReview,
  };
}

// Transactions ------------------------------------------------------------------------------------

type LeanTransaction = LeanDocument<TransactionAttrs>;

export interface AdminTransactionFilters {
  kind?: TransactionKind;
  status?: TransactionStatus;
  provider?: PaymentProvider;
  environment?: PaymentEnvironment;
  userId?: string;
  /** "open": only payments waiting for an admin's review. */
  review?: "open";
  realm: DataRealmFilter;
}

export function parseAdminTransactionFilters(query: SearchParamsRecord): AdminTransactionFilters {
  return {
    review: searchParamEnum(query.review, ["open"] as const),
    kind: searchParamEnum(query.kind, TRANSACTION_KINDS),
    status: searchParamEnum(query.status, TRANSACTION_STATUSES),
    provider: searchParamEnum(query.provider, PAYMENT_PROVIDERS),
    environment: searchParamEnum(query.environment, PAYMENT_ENVIRONMENTS),
    userId: searchParamObjectId(query.user),
    realm: parseDataRealm(query.data),
  };
}

export interface AdminTransactionListItemDTO {
  id: string;
  kind: TransactionKind;
  amount: number;
  status: TransactionStatus;
  provider: PaymentProvider;
  environment: PaymentEnvironment;
  user: AdminUserRefDTO | null;
  counterparty: AdminUserRefDTO | null;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  createdAt: string;
  capturedAt: string | null;
  isDemo: boolean;
  /** A captured Razorpay payment of a refundable kind on a real record. */
  refundable: boolean;
  /** Flagged for an admin's review and not yet marked reviewed (§21). */
  needsReview: boolean;
}

export interface AdminPaymentReviewDTO {
  reasons: PaymentReviewReason[];
  flaggedAt: string;
  resolvedAt: string | null;
  resolvedBy: AdminUserRefDTO | null;
}

export interface AdminTransactionDetailDTO extends AdminTransactionListItemDTO {
  failureReason: string | null;
  notes: string | null;
  plan: SubscriptionPlan | null;
  introApplied: boolean;
  breakdown: { subtotal: number; tax: number; taxLabel: string | null } | null;
  refs: {
    subscriptionId: string | null;
    contractId: string | null;
    milestoneId: string | null;
    withdrawalId: string | null;
  };
  invoice: { id: string; number: string; status: string } | null;
  refundOf: string | null;
  razorpayRefundId: string | null;
  refunds: Array<{ id: string; amount: number; razorpayRefundId: string | null; createdAt: string }>;
  /** The membership period a captured membership payment bought (absent on older records). */
  membershipPeriod: { start: string; end: string } | null;
  /** The newer checkout that replaced this one (§21). */
  supersededBy: string | null;
  review: AdminPaymentReviewDTO | null;
}

const REFUNDABLE_KINDS: readonly TransactionKind[] = ["SUBSCRIPTION_PAYMENT", "MILESTONE_PAYMENT"];

function isRefundable(tx: LeanTransaction): boolean {
  return REFUNDABLE_KINDS.includes(tx.kind) && tx.status === "CAPTURED" && tx.provider === "RAZORPAY" && !tx.isDemo;
}

function idOrNull(value: Types.ObjectId | null | undefined): string | null {
  return value ? value.toHexString() : null;
}

function toListItem(tx: LeanTransaction, users: Map<string, AdminUserRefDTO>): AdminTransactionListItemDTO {
  return {
    id: tx._id.toHexString(),
    kind: tx.kind,
    amount: tx.amount,
    status: tx.status,
    provider: tx.provider,
    environment: tx.environment,
    user: userRefOrMissing(users, tx.user),
    counterparty: userRefOrMissing(users, tx.counterparty),
    razorpayOrderId: tx.razorpayOrderId ?? null,
    razorpayPaymentId: tx.razorpayPaymentId ?? null,
    createdAt: toIso(tx.createdAt),
    capturedAt: toIsoOrNull(tx.capturedAt),
    isDemo: Boolean(tx.isDemo),
    refundable: isRefundable(tx),
    needsReview: Boolean(tx.review?.flaggedAt && !tx.review.resolvedAt && !tx.isDemo),
  };
}

export async function listAdminTransactions(
  viewer: AdminViewer,
  filters: AdminTransactionFilters,
  params: PageParams,
): Promise<Paginated<AdminTransactionListItemDTO>> {
  assertAdminPermission(viewer, "admin.payments.read");
  await connectDB();
  const query: QueryFilter<TransactionAttrs> = { ...realmFilter(filters.realm) };
  if (filters.kind) query.kind = filters.kind;
  if (filters.status) query.status = filters.status;
  if (filters.provider) query.provider = filters.provider;
  if (filters.environment) query.environment = filters.environment;
  if (filters.review === "open") Object.assign(query, NEEDS_REVIEW_FILTER);
  if (filters.userId) {
    const user = toObjectId(filters.userId);
    query.$or = [{ user }, { counterparty: user }];
  }
  const page = await paginateModel(TransactionModel, query, { params, sort: { createdAt: -1 }, map: (tx) => tx });
  const users = await loadUserRefs(page.items.flatMap((tx) => [tx.user, tx.counterparty]));
  return { ...page, items: page.items.map((tx) => toListItem(tx, users)) };
}

export async function getAdminTransaction(viewer: AdminViewer, transactionId: string): Promise<AdminTransactionDetailDTO> {
  assertAdminPermission(viewer, "admin.payments.read");
  if (!isObjectIdString(transactionId)) throw new NotFoundError("Transaction not found.");
  await connectDB();
  const tx = await TransactionModel.findById(toObjectId(transactionId)).lean<LeanTransaction>();
  if (!tx) throw new NotFoundError("Transaction not found.");
  const [users, refunds, invoice] = await Promise.all([
    loadUserRefs([tx.user, tx.counterparty, tx.review?.resolvedBy]),
    TransactionModel.find({ refundOf: tx._id, kind: "REFUND" }).sort({ createdAt: 1 }).lean<LeanTransaction[]>(),
    InvoiceModel.findOne({ transaction: tx._id }).select({ number: 1, status: 1 }).lean(),
  ]);
  return {
    ...toListItem(tx, users),
    failureReason: tx.failureReason ?? null,
    notes: tx.notes ?? null,
    plan: tx.membership?.plan ?? null,
    introApplied: Boolean(tx.membership?.introApplied),
    breakdown: tx.breakdown
      ? { subtotal: tx.breakdown.subtotal, tax: tx.breakdown.tax, taxLabel: tx.breakdown.taxLabel ?? null }
      : null,
    refs: {
      subscriptionId: idOrNull(tx.refs?.subscription),
      contractId: idOrNull(tx.refs?.contract),
      milestoneId: idOrNull(tx.refs?.milestone),
      withdrawalId: idOrNull(tx.refs?.withdrawal),
    },
    invoice: invoice ? { id: invoice._id.toHexString(), number: invoice.number, status: invoice.status } : null,
    refundOf: idOrNull(tx.refundOf),
    razorpayRefundId: tx.razorpayRefundId ?? null,
    refunds: refunds.map((refund) => ({
      id: refund._id.toHexString(),
      amount: refund.amount,
      razorpayRefundId: refund.razorpayRefundId ?? null,
      createdAt: toIso(refund.createdAt),
    })),
    membershipPeriod:
      tx.membership?.periodStart && tx.membership.periodEnd
        ? { start: toIso(tx.membership.periodStart), end: toIso(tx.membership.periodEnd) }
        : null,
    supersededBy: idOrNull(tx.supersededBy),
    review: tx.review?.flaggedAt
      ? {
          reasons: tx.review.reasons,
          flaggedAt: toIso(tx.review.flaggedAt),
          resolvedAt: toIsoOrNull(tx.review.resolvedAt),
          resolvedBy: userRefOrMissing(users, tx.review.resolvedBy),
        }
      : null,
  };
}

// Withdrawals --------------------------------------------------------------------------------------

type LeanWithdrawal = LeanDocument<WithdrawalAttrs>;

/** "open" (requested or approved, oldest first) unless a status is chosen. */
export type AdminWithdrawalStatusFilter = WithdrawalStatus | "open" | "all";

export interface AdminWithdrawalFilters {
  status: AdminWithdrawalStatusFilter;
  realm: DataRealmFilter;
}

export function parseAdminWithdrawalFilters(query: SearchParamsRecord): AdminWithdrawalFilters {
  return {
    status: searchParamEnum(query.wstatus, [...WITHDRAWAL_STATUSES, "all"] as const) ?? "open",
    realm: parseDataRealm(query.data),
  };
}

export interface AdminWithdrawalListItemDTO {
  id: string;
  freelancer: AdminUserRefDTO | null;
  amount: number;
  status: WithdrawalStatus;
  method: WithdrawalMethod;
  payoutDetailsMasked: string;
  reference: string | null;
  rejectionReason: string | null;
  processedBy: AdminUserRefDTO | null;
  processedAt: string | null;
  createdAt: string;
  isDemo: boolean;
}

export async function listAdminWithdrawals(
  viewer: AdminViewer,
  filters: AdminWithdrawalFilters,
  params: PageParams,
): Promise<Paginated<AdminWithdrawalListItemDTO>> {
  assertAdminPermission(viewer, "admin.payments.read");
  await connectDB();
  const query: QueryFilter<WithdrawalAttrs> = { ...realmFilter(filters.realm) };
  if (filters.status === "open") query.status = { $in: ["REQUESTED", "APPROVED"] };
  else if (filters.status !== "all") query.status = filters.status;
  const page = await paginateModel(WithdrawalModel, query, {
    params,
    sort: filters.status === "open" ? { createdAt: 1 } : { createdAt: -1 },
    map: (withdrawal: LeanWithdrawal) => withdrawal,
  });
  const users = await loadUserRefs(page.items.flatMap((withdrawal) => [withdrawal.freelancer, withdrawal.processedBy]));
  return {
    ...page,
    items: page.items.map((withdrawal) => ({
      id: withdrawal._id.toHexString(),
      freelancer: userRefOrMissing(users, withdrawal.freelancer),
      amount: withdrawal.amount,
      status: withdrawal.status,
      method: withdrawal.method,
      payoutDetailsMasked: withdrawal.payoutDetailsMasked,
      reference: withdrawal.reference ?? null,
      rejectionReason: withdrawal.rejectionReason ?? null,
      processedBy: userRefOrMissing(users, withdrawal.processedBy),
      processedAt: toIsoOrNull(withdrawal.processedAt),
      createdAt: toIso(withdrawal.createdAt),
      isDemo: Boolean(withdrawal.isDemo),
    })),
  };
}

// Webhook events ----------------------------------------------------------------------------------

/** A webhook status, or "PENDING" for events received but not finished. */
export type WebhookStatusFilter = WebhookEventStatus | "PENDING";

export function parseWebhookStatusFilter(query: SearchParamsRecord): WebhookStatusFilter | undefined {
  return searchParamEnum(query.hstatus, [...WEBHOOK_EVENT_STATUSES, "PENDING"] as const);
}

export interface WebhookEventListItemDTO {
  id: string;
  eventId: string;
  event: string;
  status: WebhookEventStatus | null;
  error: string | null;
  receivedAt: string;
  processedAt: string | null;
  /** Repeat deliveries recognised as duplicates (not handled again). */
  duplicateCount: number;
  lastDuplicateAt: string | null;
}

export async function listWebhookEvents(
  viewer: AdminViewer,
  status: WebhookStatusFilter | undefined,
  params: PageParams,
): Promise<Paginated<WebhookEventListItemDTO>> {
  assertAdminPermission(viewer, "admin.payments.read");
  await connectDB();
  const query: QueryFilter<WebhookEventAttrs> = { provider: "RAZORPAY" };
  if (status === "PENDING") query.status = null;
  else if (status) query.status = status;
  return paginateModel(WebhookEventModel, query, {
    params,
    sort: { receivedAt: -1 },
    projection: { payloadHash: 0 },
    map: (event) => ({
      id: event._id.toHexString(),
      eventId: event.eventId,
      event: event.event,
      status: event.status ?? null,
      error: event.error ?? null,
      receivedAt: toIso(event.receivedAt),
      processedAt: toIsoOrNull(event.processedAt),
      duplicateCount: event.duplicateCount ?? 0,
      lastDuplicateAt: toIsoOrNull(event.lastDuplicateAt),
    }),
  });
}
