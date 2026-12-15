import "server-only";
import type { ClientSession } from "mongoose";
import { PAYMENT_ENVIRONMENT_LABELS } from "@/lib/domain/enums";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { recordAudit } from "@/server/audit";
import { can } from "@/server/auth/rbac";
import type { Actor } from "@/server/auth/viewer";
import { countedMembershipEnvironments } from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toId } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, DemoRestrictedError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { InvoiceModel } from "@/server/models/invoice";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel, type TransactionAttrs } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { notify } from "@/server/notifications";
import { razorpayApi } from "@/server/payments/razorpay";
import { billingPathFor, environmentOf, requireRazorpay } from "@/server/services/billing/shared";
import { markMilestonePaymentRefunded } from "@/server/services/contracts/service";

/**
 * Refunds (docs/ARCHITECTURE.md §21, §22). `refundTransaction` is the admin
 * path (admin.payments.manage): a full refund of a CAPTURED Razorpay payment
 * through the Refunds API. `recordProviderRefund` is the webhook path
 * (refund.processed, including refunds started in the Razorpay dashboard).
 * Both record the refund once (unique `razorpayRefundId`) as a REFUND
 * transaction. A partial refund changes nothing else: the payment stays
 * CAPTURED and the membership keeps running. Once the refunds of a payment add
 * up to its amount (one full refund, or several partial ones from the Razorpay
 * dashboard), the payment becomes REFUNDED (conditional CAPTURED → REFUNDED),
 * its invoice is voided, a milestone it paid is unpaid again, and the
 * membership period it bought is removed (see `removeRefundedPeriod`).
 */

type LeanTransaction = LeanDocument<TransactionAttrs>;
const REFUNDABLE_KINDS = new Set(["SUBSCRIPTION_PAYMENT", "MILESTONE_PAYMENT"]);

interface RefundRecord {
  original: LeanTransaction;
  refundId: string;
  amount: number;
  reason: string;
  actor: Actor | null;
}

/**
 * What a full refund did to the membership: "ENDED" (access ended at once),
 * "SHORTENED" (the paid period was removed and the membership now ends
 * earlier, at `periodEnd`) or "UNCHANGED" (nothing of the period was left to
 * remove, or no membership was running).
 */
export interface RefundMembershipEffect {
  effect: "ENDED" | "SHORTENED" | "UNCHANGED";
  previousPeriodEnd: Date | null;
  periodEnd: Date | null;
}

const UNCHANGED: RefundMembershipEffect = { effect: "UNCHANGED", previousPeriodEnd: null, periodEnd: null };

/**
 * Removes exactly the membership period a fully refunded payment bought (its
 * `membership.periodStart`–`periodEnd`, recorded at fulfilment):
 * - the part of that period still to come is taken out and the membership
 *   end moves back by that much: an unstarted prepaid renewal disappears
 *   whole; for the period running now, the rest of it goes;
 * - time added after it (a later prepaid renewal, or complimentary days a
 *   Super Admin granted) is kept and simply starts earlier;
 * - when nothing is left, access ends at once (EXPIRED, endedReason REFUNDED);
 * - a period that has already ended changes nothing, nor does a payment made
 *   in a Razorpay mode that does not count in this process.
 * Payments captured before periods were recorded end the membership at once,
 * as they always did.
 */
async function removeRefundedPeriod(original: LeanTransaction, now: Date, session: ClientSession | null): Promise<RefundMembershipEffect> {
  const subscription = await SubscriptionModel.findOne(
    original.refs.subscription ? { _id: original.refs.subscription } : { user: original.user, isDemo: false },
  )
    .session(session)
    .lean();
  const currentEnd = subscription?.currentPeriodEnd ?? null;
  if (!subscription || subscription.status !== "ACTIVE" || !currentEnd || currentEnd <= now) return UNCHANGED;

  const end = async (): Promise<RefundMembershipEffect> => {
    const updated = await SubscriptionModel.updateOne(
      { _id: subscription._id, status: "ACTIVE" },
      { $set: { status: "EXPIRED", endedReason: "REFUNDED", currentPeriodEnd: now, cancelAtPeriodEnd: false } },
      { session: session ?? undefined },
    );
    return updated.modifiedCount > 0 ? { effect: "ENDED", previousPeriodEnd: currentEnd, periodEnd: now } : UNCHANGED;
  };

  const paidStart = original.membership?.periodStart ?? null;
  const paidEnd = original.membership?.periodEnd ?? null;
  if (!paidStart || !paidEnd) return end();
  if (!countedMembershipEnvironments().includes(original.environment)) return UNCHANGED;

  // The part of the paid period that is still to come (and still part of this membership).
  const removeFrom = Math.max(paidStart.getTime(), now.getTime());
  const removeTo = Math.min(paidEnd.getTime(), currentEnd.getTime());
  const removedMs = removeTo - removeFrom;
  if (removedMs <= 0) return UNCHANGED;
  const newEnd = new Date(currentEnd.getTime() - removedMs);
  if (newEnd.getTime() <= now.getTime()) return end();

  const set: Record<string, unknown> = { currentPeriodEnd: newEnd };
  // The refunded period was running: what follows it starts now.
  if (paidStart.getTime() <= now.getTime()) set.currentPeriodStart = now;
  set.periodsPaid = await TransactionModel.countDocuments({
    user: original.user,
    kind: "SUBSCRIPTION_PAYMENT",
    environment: original.environment,
    status: "CAPTURED",
    isDemo: false,
  }).session(session);
  // The membership now shows the plan and price of the latest payment that still counts.
  if (subscription.source === "PAYMENT" && subscription.lastTransaction?.equals(original._id)) {
    const previous = await TransactionModel.findOne({
      user: original.user,
      kind: "SUBSCRIPTION_PAYMENT",
      environment: original.environment,
      status: "CAPTURED",
      isDemo: false,
      _id: { $ne: original._id },
    })
      .sort({ capturedAt: -1 })
      .session(session)
      .lean();
    if (previous?.membership) {
      set.plan = previous.membership.plan;
      set.priceApplied = previous.amount;
      set.introApplied = Boolean(previous.membership.introApplied);
      set.lastTransaction = previous._id;
    }
  }
  const updated = await SubscriptionModel.updateOne(
    { _id: subscription._id, status: "ACTIVE", currentPeriodEnd: currentEnd },
    { $set: set },
    { session: session ?? undefined },
  );
  return updated.modifiedCount > 0 ? { effect: "SHORTENED", previousPeriodEnd: currentEnd, periodEnd: newEnd } : UNCHANGED;
}

/** What the earlier refunds of a payment add up to (paise). */
async function refundedSoFar(originalId: LeanTransaction["_id"], session: ClientSession | null): Promise<number> {
  const refunds = await TransactionModel.find({ kind: "REFUND", refundOf: originalId }).select({ amount: 1 }).session(session).lean();
  return refunds.reduce((total, refund) => total + refund.amount, 0);
}

/** Records a processed refund once. Returns false when it was already recorded. */
async function recordRefund(record: RefundRecord): Promise<boolean> {
  const now = new Date();
  return withTransaction(async (session) => {
    const already = await TransactionModel.exists({ razorpayRefundId: record.refundId }).session(session);
    if (already) return false;
    // Writing the payment first makes two refunds of it recorded at the same time conflict, so one retries and sees the other.
    await TransactionModel.updateOne(
      { _id: record.original._id },
      { $set: { updatedAt: now } },
      { session: session ?? undefined, timestamps: false },
    );
    const fullRefund = (await refundedSoFar(record.original._id, session)) + record.amount >= record.original.amount;
    if (fullRefund) {
      const marked = await TransactionModel.findOneAndUpdate(
        { _id: record.original._id, status: "CAPTURED" },
        { $set: { status: "REFUNDED" } },
        { session, returnDocument: "after" },
      ).lean();
      if (!marked) return false;
      await InvoiceModel.updateOne(
        { transaction: record.original._id, status: "PAID" },
        { $set: { status: "VOID" } },
        { session: session ?? undefined },
      );
    }
    await TransactionModel.create(
      [
        {
          user: record.original.user,
          counterparty: record.original.counterparty ?? null,
          kind: "REFUND",
          amount: record.amount,
          currency: record.original.currency,
          status: "REFUNDED",
          provider: "RAZORPAY",
          environment: record.original.environment,
          razorpayRefundId: record.refundId,
          capturedAt: now,
          refundOf: record.original._id,
          refs: {
            subscription: record.original.refs.subscription ?? null,
            contract: record.original.refs.contract ?? null,
            milestone: record.original.refs.milestone ?? null,
          },
          notes: record.reason.slice(0, 1000),
          isDemo: false,
        },
      ],
      { session },
    );

    const membership =
      fullRefund && record.original.kind === "SUBSCRIPTION_PAYMENT" ? await removeRefundedPeriod(record.original, now, session) : UNCHANGED;
    const endedMembership = membership.effect === "ENDED";
    // A milestone whose payment was refunded in full is unpaid again (F5 owns the milestone state).
    const reopenedMilestone =
      fullRefund && record.original.kind === "MILESTONE_PAYMENT" && record.original.refs.milestone
        ? await markMilestonePaymentRefunded(toId(record.original.refs.milestone), toId(record.original._id), session)
        : false;

    await recordAudit({
      actor: record.actor,
      action: "payments.refund",
      targetType: "transaction",
      targetId: toId(record.original._id),
      targetUserId: toId(record.original.user),
      metadata: {
        refundId: record.refundId,
        amount: record.amount,
        full: fullRefund,
        kind: record.original.kind,
        reason: record.reason,
        endedMembership,
        membershipEffect: fullRefund && record.original.kind === "SUBSCRIPTION_PAYMENT" ? membership.effect : null,
        previousPeriodEnd: membership.previousPeriodEnd?.toISOString() ?? null,
        periodEnd: membership.periodEnd?.toISOString() ?? null,
        reopenedMilestone,
        source: record.actor ? "admin" : "razorpay",
      },
      session,
    });

    const user = await UserModel.findById(record.original.user).select({ role: 1 }).session(session).lean();
    const amountText = formatMoney(record.amount);
    if (record.original.kind === "SUBSCRIPTION_PAYMENT") {
      const refunded = `We refunded ${amountText} for your FORGE membership on ${formatDate(now)}.`;
      const effect =
        membership.effect === "ENDED"
          ? " The period it paid for was removed, so your membership has ended."
          : membership.effect === "SHORTENED" && membership.periodEnd
            ? ` The period it paid for was removed, so your membership now ends on ${formatDate(membership.periodEnd)}.`
            : "";
      await notify({
        userId: toId(record.original.user),
        type: membership.effect === "ENDED" ? "SUBSCRIPTION_EXPIRED" : "ACCOUNT_UPDATED",
        title: "Your membership payment was refunded",
        body: `${refunded}${effect} Banks usually show refunds within 5 to 7 working days.`,
        link: billingPathFor(user?.role ?? null),
        email: { subject: "Your FORGE membership payment was refunded", category: "BILLING" },
        session,
      });
    } else {
      await notify({
        userId: toId(record.original.user),
        type: "ACCOUNT_UPDATED",
        title: "Your milestone payment was refunded",
        body: `We refunded ${amountText} of a milestone payment on ${formatDate(now)}. Banks usually show refunds within 5 to 7 working days.${
          reopenedMilestone ? " The milestone shows as unpaid again." : ""
        }`,
        link: billingPathFor(user?.role ?? null),
        email: { subject: "Your FORGE payment was refunded", category: "BILLING" },
        session,
      });
      if (record.original.counterparty) {
        await notify({
          userId: toId(record.original.counterparty),
          type: "ACCOUNT_UPDATED",
          title: "A milestone payment to you was refunded",
          body: `The client's milestone payment of ${formatMoney(record.original.amount)} was ${fullRefund ? "refunded in full" : `partly refunded (${amountText})`} on ${formatDate(now)}, so it no longer counts as paid through FORGE${fullRefund ? "" : " in full"}.`,
          link: record.original.refs.contract ? `/dashboard/projects/${toId(record.original.refs.contract)}` : "/dashboard/earnings",
          email: { subject: "A FORGE milestone payment was refunded", category: "BILLING" },
          session,
        });
      }
    }
    return true;
  });
}

/**
 * admin.payments.manage: fully refunds a CAPTURED Razorpay payment (membership
 * or milestone) through the Refunds API, records a REFUND transaction, marks
 * the original REFUNDED and removes the membership period it bought (or
 * reopens the milestone it paid). Audited.
 */
export async function refundTransaction(actor: Actor, transactionId: string, input: { reason: string }): Promise<void> {
  if (!can(actor.role, "admin.payments.manage")) throw new ForbiddenError();
  const reason = input.reason.trim();
  if (reason.length < 3 || reason.length > 500) throw new ValidationError(undefined, { reason: ["Give a reason of 3 to 500 characters."] });
  if (!isObjectIdString(transactionId)) throw new NotFoundError("Payment not found.");
  await connectDB();
  const original = await TransactionModel.findById(transactionId).lean();
  if (!original) throw new NotFoundError("Payment not found.");
  if (original.isDemo) throw new DemoRestrictedError("Sample payments are simulated and can't be refunded.");
  if (original.provider !== "RAZORPAY" || !REFUNDABLE_KINDS.has(original.kind)) {
    throw new ValidationError("Only membership and milestone payments made through Razorpay can be refunded here.");
  }
  if (original.status !== "CAPTURED" || !original.razorpayPaymentId) {
    throw new ConflictError(original.status === "REFUNDED" ? "This payment has already been refunded." : "Only captured payments can be refunded.");
  }
  const config = requireRazorpay();
  if (original.environment !== environmentOf(config)) {
    throw new ConflictError(
      `This payment was made in ${PAYMENT_ENVIRONMENT_LABELS[original.environment].toLowerCase()}; refund it from a server that uses those Razorpay keys.`,
    );
  }

  const refund = await razorpayApi.createRefund(
    original.razorpayPaymentId,
    { notes: { transactionId, refundedBy: actor.id }, receipt: `refund_${transactionId}` },
    config,
  );
  const recorded = await recordRefund({ original, refundId: refund.id, amount: refund.amount, reason, actor });
  logger.info("payments.refunded", { transactionId, refundId: refund.id, recorded });
}

/**
 * Webhook path: a refund Razorpay processed (ours, or one started in the
 * Razorpay dashboard). Returns false when there is nothing to record.
 */
export async function recordProviderRefund(refund: { id: string; paymentId: string; amount: number }): Promise<boolean> {
  await connectDB();
  const original = await TransactionModel.findOne({ razorpayPaymentId: refund.paymentId, provider: "RAZORPAY" }).lean();
  if (!original || original.isDemo || !REFUNDABLE_KINDS.has(original.kind)) return false;
  if (original.status !== "CAPTURED" && original.status !== "REFUNDED") return false;
  return recordRefund({
    original,
    refundId: refund.id,
    amount: refund.amount,
    reason: "Refund processed by Razorpay.",
    actor: null,
  });
}
