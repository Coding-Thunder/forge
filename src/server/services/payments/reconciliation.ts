import "server-only";
import { razorpayConfig, type RazorpayConfig } from "@/lib/env";
import type { TransactionKind } from "@/lib/domain/enums";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { NotFoundError } from "@/server/errors";
import { logger } from "@/server/logger";
import { TransactionModel, type TransactionAttrs } from "@/server/models/transaction";
import { razorpayApi } from "@/server/payments/razorpay";
import { environmentOf, requireRazorpay } from "@/server/services/billing/shared";
import { failureReasonOf, fulfilOrder, markCheckoutPending, markPaymentFailed } from "./fulfilment";

/**
 * Payment reconciliation (docs/ARCHITECTURE.md §21): asks Razorpay what
 * happened to a checkout FORGE has not seen finish (a webhook that never
 * arrived, a browser closed mid-payment) and settles it through the same
 * idempotent paths the webhook uses:
 * - a captured payment is fulfilled with `fulfilOrder`;
 * - an authorized one is captured, then fulfilled (`fulfilOrder` captures);
 * - a payment still being made keeps the checkout PENDING;
 * - only failed attempts mark an open checkout FAILED with Razorpay's reason;
 * - no payment at all changes nothing (the stale checkout job closes it after
 *   24 hours).
 * A checkout already fulfilled is never fulfilled again (no second period,
 * invoice or receipt). Runs from the hourly maintenance job
 * (`reconcilePendingPayments`) and from "Check again" on the payment status
 * page (`recheckOwnCheckout`, owner only, rate-limited by its action).
 */

type LeanTransaction = LeanDocument<TransactionAttrs>;

/** Checkouts younger than this are left to Checkout and the webhook. */
export const RECONCILE_MIN_AGE_MS = 10 * 60 * 1000;
/** Checkouts older than this are no longer checked. */
export const RECONCILE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Checkouts asked about per maintenance run (least recently checked first). */
export const RECONCILE_BATCH_LIMIT = 50;

const RECONCILABLE_KINDS: readonly TransactionKind[] = ["SUBSCRIPTION_PAYMENT", "MILESTONE_PAYMENT"];
const RECONCILABLE_STATUSES = ["CREATED", "PENDING", "FAILED"] as const;

export type ReconcileOutcome = "FULFILLED" | "ALREADY_FULFILLED" | "PENDING" | "FAILED" | "NO_PAYMENT" | "SKIPPED";

export interface ReconcileResult {
  outcome: ReconcileOutcome;
  /** The checkout's state changed (fulfilled, or newly marked failed or pending). */
  changed: boolean;
}

/** Reconciles one checkout with Razorpay's records of its order (see the module comment). */
export async function reconcileCheckout(tx: LeanTransaction, config: RazorpayConfig): Promise<ReconcileResult> {
  if (tx.status === "CAPTURED" || tx.status === "REFUNDED") return { outcome: "ALREADY_FULFILLED", changed: false };
  const orderId = tx.razorpayOrderId;
  if (
    !orderId ||
    tx.isDemo ||
    tx.provider !== "RAZORPAY" ||
    !RECONCILABLE_KINDS.includes(tx.kind) ||
    tx.environment !== environmentOf(config)
  ) {
    return { outcome: "SKIPPED", changed: false };
  }

  const payments = await razorpayApi.fetchOrderPayments(orderId, config);
  await TransactionModel.updateOne({ _id: tx._id }, { $set: { lastReconciledAt: new Date() } });

  const paid = payments.find((payment) => payment.status === "captured") ?? payments.find((payment) => payment.status === "authorized");
  if (paid) {
    const outcome = await fulfilOrder(orderId, paid.id, "RECONCILIATION");
    if (outcome.status === "CAPTURED") {
      return outcome.alreadyFulfilled ? { outcome: "ALREADY_FULFILLED", changed: false } : { outcome: "FULFILLED", changed: true };
    }
    if (outcome.status === "PENDING") return { outcome: "PENDING", changed: tx.status !== "PENDING" };
    if (outcome.status === "FAILED") return { outcome: "FAILED", changed: tx.status !== "FAILED" };
    return { outcome: "SKIPPED", changed: false };
  }
  if (payments.some((payment) => payment.status === "created")) {
    await markCheckoutPending(tx._id);
    const after = await TransactionModel.findById(tx._id).select({ status: 1 }).lean();
    return { outcome: "PENDING", changed: after?.status !== tx.status };
  }
  const failed = payments.find((payment) => payment.status === "failed");
  if (failed) {
    const marked = await markPaymentFailed(orderId, failureReasonOf(failed), { notifyUser: true });
    return { outcome: "FAILED", changed: marked.changed };
  }
  return { outcome: "NO_PAYMENT", changed: false };
}

/**
 * The hourly job: CREATED, PENDING and FAILED Razorpay checkouts of real
 * accounts in this process's Razorpay mode, 10 minutes to 7 days old, at most
 * `limit` per run, least recently checked first. Does nothing without
 * Razorpay keys. Returns how many checkouts changed.
 */
export async function reconcilePendingPayments(now: Date = new Date(), limit: number = RECONCILE_BATCH_LIMIT): Promise<number> {
  const config = razorpayConfig();
  if (!config) return 0;
  await connectDB();
  const candidates = await TransactionModel.find({
    provider: "RAZORPAY",
    kind: { $in: [...RECONCILABLE_KINDS] },
    status: { $in: [...RECONCILABLE_STATUSES] },
    isDemo: false,
    environment: environmentOf(config),
    razorpayOrderId: { $type: "string" },
    createdAt: { $gte: new Date(now.getTime() - RECONCILE_MAX_AGE_MS), $lte: new Date(now.getTime() - RECONCILE_MIN_AGE_MS) },
  })
    .sort({ lastReconciledAt: 1, createdAt: 1 })
    .limit(limit)
    .lean();
  let changed = 0;
  for (const tx of candidates) {
    try {
      if ((await reconcileCheckout(tx, config)).changed) changed += 1;
    } catch (error) {
      logger.warn("payments.reconcile_failed", { transactionId: tx._id.toHexString(), error });
    }
  }
  if (changed > 0) logger.info("payments.reconciled", { checked: candidates.length, changed });
  return changed;
}

/**
 * "Check again" on the payment status page: reconciles the actor's own
 * membership checkout now. Anyone else's checkout is NotFound.
 */
export async function recheckOwnCheckout(actor: Actor, transactionId: string, kind: TransactionKind): Promise<ReconcileResult> {
  const config = requireRazorpay();
  if (!isObjectIdString(transactionId)) throw new NotFoundError("We could not find this checkout.");
  await connectDB();
  const tx = await TransactionModel.findOne({ _id: transactionId, kind, provider: "RAZORPAY" }).lean();
  if (!tx || tx.user.toHexString() !== actor.id) throw new NotFoundError("We could not find this checkout.");
  const result = await reconcileCheckout(tx, config);
  logger.info("payments.rechecked", { transactionId, outcome: result.outcome });
  return result;
}
