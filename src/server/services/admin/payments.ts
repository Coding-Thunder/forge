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
  type SubscriptionPlan,
  type TransactionKind,
  type TransactionStatus,
  type WebhookEventStatus,
  type WithdrawalMethod,
  type WithdrawalStatus,
} from "@/lib/domain/enums";
import { absoluteUrl, env, razorpayState, type RazorpayState } from "@/lib/env";
import type { PageParams, Paginated } from "@/lib/pagination";
import type { DataRealmFilter } from "@/lib/validation/admin";
import { searchParamEnum, searchParamObjectId, type SearchParamsRecord } from "@/lib/validation/common";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { paginateModel, type LeanDocument } from "@/server/db/pagination";
import { NotFoundError } from "@/server/errors";
import { InvoiceModel } from "@/server/models/invoice";
import { TransactionModel, type TransactionAttrs } from "@/server/models/transaction";
import { WebhookEventModel, type WebhookEventAttrs } from "@/server/models/webhook-event";
import { WithdrawalModel, type WithdrawalAttrs } from "@/server/models/withdrawal";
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

// Payment configuration (§21) ------------------------------------------------------------------

/** Razorpay webhook events FORGE processes; enable exactly these in the Razorpay dashboard. */
export const RAZORPAY_WEBHOOK_EVENTS = [
  "payment.authorized",
  "payment.captured",
  "payment.failed",
  "order.paid",
  "refund.processed",
] as const;

export interface PaymentConfigurationDTO {
  state: RazorpayState;
  title: string;
  explanation: string;
  nextStep: string | null;
  /** Mode of the configured key id (never the key itself). */
  keyMode: "test" | "live" | null;
  webhookSecretSet: boolean;
  webhookUrl: string;
  webhookEvents: readonly string[];
  lastWebhook: { event: string; status: WebhookEventStatus | null; receivedAt: string; error: string | null } | null;
  /** Captured (or later refunded) Razorpay payments on real records, by environment. */
  capturedPayments: { LIVE: number; TEST: number };
}

const STATE_COPY: Record<RazorpayState, { title: string; explanation: string; nextStep: string | null }> = {
  "not-configured": {
    title: "Payments are not configured",
    explanation: "No Razorpay keys are set for this deployment, so nobody can pay for a membership or a milestone.",
    nextStep:
      "Add RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET as secrets on the hosting platform, then redeploy.",
  },
  "live-keys-ignored": {
    title: "Live keys are ignored here",
    explanation:
      "This process holds live Razorpay keys but is not a production deployment, so it does not use them and no real payment can start.",
    nextStep: "Only a production deployment uses live keys. Use test keys for development and testing.",
  },
  "checkout-closed": {
    title: "Checkout is not open yet",
    explanation:
      "Live keys are configured, so existing payments are verified and webhooks are processed, but new checkouts stay closed.",
    nextStep:
      "After Razorpay approves the merchant account and the webhook below is set up, set RAZORPAY_LIVE_CHECKOUT_ENABLED=true and redeploy.",
  },
  ready: {
    title: "Checkout is open",
    explanation: "Members can pay for memberships through Razorpay, and payments are verified on the server.",
    nextStep: null,
  },
};

export async function getPaymentConfiguration(viewer: AdminViewer): Promise<PaymentConfigurationDTO> {
  assertAdminPermission(viewer, "admin.payments.read");
  await connectDB();
  const settings = env();
  const keyId = settings.RAZORPAY_KEY_ID ?? "";
  const keyMode = keyId.startsWith("rzp_live_") ? "live" : keyId.startsWith("rzp_test_") ? "test" : null;
  const state = razorpayState();
  const [lastWebhook, captured] = await Promise.all([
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
  ]);
  const capturedPayments = { LIVE: 0, TEST: 0 };
  for (const row of captured) if (row._id === "LIVE" || row._id === "TEST") capturedPayments[row._id] = row.count;
  return {
    state,
    ...STATE_COPY[state],
    keyMode,
    webhookSecretSet: Boolean(settings.RAZORPAY_WEBHOOK_SECRET),
    webhookUrl: absoluteUrl("/api/webhooks/razorpay"),
    webhookEvents: RAZORPAY_WEBHOOK_EVENTS,
    lastWebhook: lastWebhook
      ? {
          event: lastWebhook.event,
          status: lastWebhook.status ?? null,
          receivedAt: toIso(lastWebhook.receivedAt),
          error: lastWebhook.error ?? null,
        }
      : null,
    capturedPayments,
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
  realm: DataRealmFilter;
}

export function parseAdminTransactionFilters(query: SearchParamsRecord): AdminTransactionFilters {
  return {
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
    loadUserRefs([tx.user, tx.counterparty]),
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
    }),
  });
}
