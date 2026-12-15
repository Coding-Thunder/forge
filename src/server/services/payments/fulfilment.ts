import "server-only";
import type { ClientSession, Types } from "mongoose";
import { absoluteUrl, type RazorpayConfig } from "@/lib/env";
import { SUBSCRIPTION_PLAN_LABELS, type PaymentReviewReason, type TransactionKind } from "@/lib/domain/enums";
import { formatDate } from "@/lib/format";
import { isDuplicateKeyError } from "@/server/actions/_lib/errors";
import type { Actor } from "@/server/auth/viewer";
import { countedMembershipEnvironments } from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import type { LeanDocument } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import { emailTemplates, queueEmail } from "@/server/email";
import { NotFoundError, PaymentVerificationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { ContractModel } from "@/server/models/contract";
import { MilestoneModel } from "@/server/models/milestone";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel, type TransactionAttrs } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { notify } from "@/server/notifications";
import { razorpayApi, RazorpayApiError, verifyPaymentSignature, type RazorpayPayment } from "@/server/payments/razorpay";
import { issueInvoice } from "@/server/services/billing/invoices";
import { nextPaidPeriod, RENEWAL_WINDOW_MS } from "@/server/services/billing/period";
import { billingPathFor, cleanFailureReason, countIntroPaymentsUsed, environmentOf, requireRazorpay } from "@/server/services/billing/shared";
import { STALE_CHECKOUT_REASON } from "@/server/services/billing/subscriptions";
import type { CheckoutInspectionDTO } from "@/server/services/billing/types";
import { markMilestonePaidOnPlatform } from "@/server/services/contracts/service";
import { getPlatformSettings } from "@/server/services/settings";

/**
 * Payment fulfilment (docs/ARCHITECTURE.md §21): the ONLY place a payment
 * activates a membership or pays a milestone.
 *
 * `fulfilOrder` runs after the caller checked a signature (the Checkout
 * signature in `verifyCheckoutPayment`, or the webhook signature in the
 * webhook route) and then:
 * 1. finds the FORGE transaction for the order (same Razorpay environment);
 * 2. fetches the payment from Razorpay and requires the same order, amount
 *    and currency; fetches the order and requires the transaction's receipt,
 *    user, amount and currency (the order belongs to the transaction's user);
 * 3. captures a payment that is only authorized;
 * 4. in one database transaction, moves the transaction CREATED|PENDING|FAILED
 *    → CAPTURED with a conditional update (so a checkout callback racing the
 *    webhook, or a repeated webhook, fulfils exactly once), extends the
 *    membership or marks the milestone paid, issues the invoice, and queues
 *    the notification and receipt email (sent only after commit).
 * A payment that is still pending marks the transaction PENDING; a failed one
 * marks it FAILED. Neither grants anything.
 */

/** Who asked: Checkout's success callback, a webhook, or reconciliation (the hourly job or "Check again"). */
export type FulfilmentSource = "CHECKOUT" | "WEBHOOK" | "RECONCILIATION";

export interface FulfilmentResult {
  status: "CAPTURED" | "PENDING" | "FAILED" | "IGNORED";
  transactionId: string | null;
  /** True when this call found the payment already fulfilled and changed nothing. */
  alreadyFulfilled: boolean;
  /** Why the call was ignored or failed (for logs and webhook records). */
  reason: string | null;
}

type LeanTransaction = LeanDocument<TransactionAttrs>;

const PAYABLE_KINDS: ReadonlySet<TransactionKind> = new Set(["SUBSCRIPTION_PAYMENT", "MILESTONE_PAYMENT"]);
const OPEN_STATUSES = ["CREATED", "PENDING"] as const;
/** Statuses a verified captured payment may complete (FAILED: a retry inside the same order, or a late success). */
const CLAIMABLE_STATUSES = ["CREATED", "PENDING", "FAILED"] as const;

function result(
  status: FulfilmentResult["status"],
  transactionId: string | null,
  options: { alreadyFulfilled?: boolean; reason?: string | null } = {},
): FulfilmentResult {
  return { status, transactionId, alreadyFulfilled: options.alreadyFulfilled ?? false, reason: options.reason ?? null };
}

/** Razorpay's payment and order must match the transaction exactly; otherwise nothing is granted. */
async function assertProviderRecordsMatch(tx: LeanTransaction, payment: RazorpayPayment, config: RazorpayConfig): Promise<void> {
  const orderId = tx.razorpayOrderId ?? "";
  const transactionId = tx._id.toHexString();
  const mismatches: string[] = [];
  if (payment.order_id !== orderId) mismatches.push("payment.order_id");
  if (payment.amount !== tx.amount) mismatches.push("payment.amount");
  if (payment.currency !== tx.currency) mismatches.push("payment.currency");
  if (mismatches.length === 0) {
    const order = await razorpayApi.fetchOrder(orderId, config);
    if (order.id !== orderId) mismatches.push("order.id");
    if (order.amount !== tx.amount) mismatches.push("order.amount");
    if (order.currency !== tx.currency) mismatches.push("order.currency");
    if (order.receipt !== transactionId) mismatches.push("order.receipt");
    // FORGE writes the payer's id into every order it creates: a missing or different id is never accepted.
    if (order.notes.userId !== tx.user.toHexString()) mismatches.push("order.notes.userId");
  }
  if (mismatches.length > 0) {
    logger.error("payments.provider_mismatch", { transactionId, orderId, paymentId: payment.id, mismatches });
    throw new PaymentVerificationError("We could not match this payment to your checkout, so nothing was activated. Contact support if money left your account.");
  }
}

export function failureReasonOf(payment: RazorpayPayment): string {
  return cleanFailureReason(payment.error_description ?? payment.error_reason ?? null);
}

/** Captures an authorized payment; a concurrent capture (auto-capture or the webhook) is read back instead. */
async function captureIfAuthorized(payment: RazorpayPayment, tx: LeanTransaction, config: RazorpayConfig): Promise<RazorpayPayment> {
  if (payment.status !== "authorized") return payment;
  try {
    return await razorpayApi.capturePayment(payment.id, { amount: tx.amount, currency: tx.currency }, config);
  } catch (error) {
    if (error instanceof RazorpayApiError && error.kind === "rejected") {
      const latest = await razorpayApi.fetchPayment(payment.id, config);
      if (latest.status === "captured" || latest.status === "authorized") return latest;
    }
    throw error;
  }
}

/** Fulfils a verified payment for `orderId` (see the module comment). Idempotent. */
export async function fulfilOrder(orderId: string, paymentId: string, source: FulfilmentSource): Promise<FulfilmentResult> {
  const config = requireRazorpay();
  await connectDB();
  const tx = await TransactionModel.findOne({ razorpayOrderId: orderId, provider: "RAZORPAY" }).lean();
  if (!tx) {
    logger.warn("payments.fulfil_unknown_order", { orderId, source });
    return result("IGNORED", null, { reason: "unknown_order" });
  }
  const transactionId = tx._id.toHexString();
  if (tx.isDemo || !PAYABLE_KINDS.has(tx.kind)) return result("IGNORED", transactionId, { reason: "not_payable" });
  if (tx.environment !== environmentOf(config)) {
    logger.warn("payments.environment_mismatch", { transactionId, orderId, source, environment: tx.environment });
    return result("IGNORED", transactionId, { reason: "environment_mismatch" });
  }
  if (tx.status === "CAPTURED" || tx.status === "REFUNDED") {
    if (tx.razorpayPaymentId === paymentId) return result("CAPTURED", transactionId, { alreadyFulfilled: true });
    logger.error("payments.second_payment_for_order", { transactionId, orderId, paymentId, source });
    return result("IGNORED", transactionId, { reason: "order_already_paid" });
  }

  let payment = await razorpayApi.fetchPayment(paymentId, config);
  await assertProviderRecordsMatch(tx, payment, config);

  if (payment.status === "failed") {
    await markPaymentFailed(orderId, failureReasonOf(payment), { notifyUser: source !== "CHECKOUT" });
    return result("FAILED", transactionId, { reason: "payment_failed" });
  }
  if (payment.status === "refunded") return result("IGNORED", transactionId, { reason: "payment_refunded" });
  payment = await captureIfAuthorized(payment, tx, config);
  if (payment.status !== "captured") {
    await markCheckoutPending(tx._id);
    logger.info("payments.pending", { transactionId, orderId, paymentId, source, providerStatus: payment.status });
    return result("PENDING", transactionId, { reason: `payment_${payment.status}` });
  }

  const fulfilled = await withTransaction(async (session) => {
    const now = new Date();
    const before = await TransactionModel.findOneAndUpdate(
      { _id: tx._id, status: { $in: [...CLAIMABLE_STATUSES] } },
      {
        $set: {
          status: "CAPTURED",
          razorpayPaymentId: paymentId,
          signatureVerifiedAt: now,
          capturedAt: now,
          failureReason: null,
        },
      },
      { session, returnDocument: "before" },
    ).lean();
    if (!before) return false;
    const claimed: LeanTransaction = {
      ...before,
      status: "CAPTURED",
      razorpayPaymentId: paymentId,
      signatureVerifiedAt: now,
      capturedAt: now,
      failureReason: null,
    };
    if (claimed.kind === "SUBSCRIPTION_PAYMENT") await activateMembershipPeriod(claimed, before, now, session);
    else await settleMilestonePayment(claimed, now, session);
    return true;
  });

  if (!fulfilled) return result("CAPTURED", transactionId, { alreadyFulfilled: true });
  logger.info("payments.fulfilled", { transactionId, kind: tx.kind, source, environment: tx.environment });
  return result("CAPTURED", transactionId);
}

/**
 * Why a captured membership payment needs an admin's review: its checkout
 * was replaced by a newer one or had expired, or the conditions it was priced
 * on no longer hold now that it is paid (the introductory payments were used
 * up meanwhile, or another payment already took the membership beyond the
 * renewal window). The payment is granted either way.
 */
async function reviewReasonsFor(
  tx: LeanTransaction,
  before: Pick<LeanTransaction, "status" | "failureReason" | "supersededBy">,
  context: { now: Date; runningPeriodEnd: Date | null; introPeriodsUsed: number },
): Promise<PaymentReviewReason[]> {
  const reasons: PaymentReviewReason[] = [];
  if (before.supersededBy) reasons.push("SUPERSEDED_CHECKOUT");
  else if (before.status === "FAILED" && before.failureReason === STALE_CHECKOUT_REASON) reasons.push("EXPIRED_CHECKOUT");
  if (tx.membership?.introApplied) {
    const { pricing } = await getPlatformSettings();
    // The count includes this payment, which is CAPTURED within this transaction.
    if (context.introPeriodsUsed > pricing.introPeriods) reasons.push("INTRO_LIMIT_REACHED");
  }
  if (context.runningPeriodEnd && context.runningPeriodEnd.getTime() - context.now.getTime() > RENEWAL_WINDOW_MS) {
    reasons.push("OUTSIDE_RENEWAL_WINDOW");
  }
  return reasons;
}

/**
 * Extends (or starts) the user's membership by the period the transaction
 * bought, at the price actually paid, and records that period on the
 * transaction. The price, the introductory price and the renewal window were
 * decided when the order was created; they are checked again here, and a
 * payment that no longer fits them (or whose checkout was replaced or had
 * expired) is still granted but flagged for review (`review`). Fulfilments
 * for one member are serialised by the write to their membership record: a
 * concurrent one conflicts, is retried by the driver and sees this one.
 */
async function activateMembershipPeriod(
  tx: LeanTransaction,
  before: Pick<LeanTransaction, "status" | "failureReason" | "supersededBy">,
  now: Date,
  session: ClientSession | null,
): Promise<void> {
  const plan = tx.membership?.plan;
  if (!plan) throw new Error(`Subscription payment ${tx._id.toHexString()} has no plan`);
  const counted = countedMembershipEnvironments();
  const existing = await SubscriptionModel.findOne({ user: tx.user, isDemo: false }).session(session).lean();
  const running =
    existing &&
    existing.status === "ACTIVE" &&
    existing.currentPeriodEnd instanceof Date &&
    existing.currentPeriodEnd > now &&
    counted.includes(existing.environment)
      ? existing
      : null;
  const period = nextPaidPeriod(plan, now, running?.currentPeriodEnd ?? null);
  const [periodsPaid, introPeriodsUsed] = await Promise.all([
    TransactionModel.countDocuments({
      user: tx.user,
      kind: "SUBSCRIPTION_PAYMENT",
      environment: tx.environment,
      status: "CAPTURED",
      isDemo: false,
    }).session(session),
    countIntroPaymentsUsed(tx.user, tx.environment, session),
  ]);
  const reviewReasons = await reviewReasonsFor(tx, before, {
    now,
    runningPeriodEnd: running?.currentPeriodEnd ?? null,
    introPeriodsUsed,
  });

  const subscription = await SubscriptionModel.findOneAndUpdate(
    { user: tx.user, isDemo: false },
    {
      $set: {
        plan,
        source: "PAYMENT",
        environment: tx.environment,
        priceApplied: tx.amount,
        introApplied: Boolean(tx.membership?.introApplied),
        status: "ACTIVE",
        endedReason: null,
        currentPeriodStart: running?.currentPeriodStart ?? period.start,
        currentPeriodEnd: period.end,
        cancelAtPeriodEnd: false,
        cancelledAt: null,
        periodsPaid,
        introPeriodsUsed,
        lastTransaction: tx._id,
        revokedAt: null,
        revokedBy: null,
      },
      $setOnInsert: { user: tx.user, isDemo: false },
    },
    { upsert: true, session, returnDocument: "after", setDefaultsOnInsert: true, runValidators: true },
  ).lean();
  if (!subscription) throw new Error("activateMembershipPeriod: the subscription was not saved");

  await TransactionModel.updateOne(
    { _id: tx._id },
    {
      $set: {
        "refs.subscription": subscription._id,
        "membership.periodStart": period.start,
        "membership.periodEnd": period.end,
        ...(reviewReasons.length > 0 ? { review: { reasons: reviewReasons, flaggedAt: now, resolvedAt: null, resolvedBy: null } } : {}),
      },
    },
    { session: session ?? undefined },
  );
  if (reviewReasons.length > 0) {
    logger.warn("payments.flagged_for_review", { transactionId: tx._id.toHexString(), reasons: reviewReasons });
  }
  await UserModel.updateOne({ _id: tx.user }, { $set: { subscription: subscription._id } }, { session: session ?? undefined });

  const planLabel = SUBSCRIPTION_PLAN_LABELS[plan];
  const description = `FORGE ${planLabel.toLowerCase()}, ${formatDate(period.start)} to ${formatDate(period.end)}`;
  const invoice = await issueInvoice(
    { transaction: tx, description, issuedAt: now, subscriptionId: subscription._id },
    session,
  );
  await TransactionModel.updateOne({ _id: tx._id }, { $set: { "refs.invoice": invoice.id } }, { session: session ?? undefined });

  const user = await UserModel.findById(tx.user).select({ fullName: 1, email: 1, role: 1 }).session(session).lean();
  if (!user) return;
  const userId = tx.user.toHexString();
  await notify({
    userId,
    type: "SUBSCRIPTION_ACTIVATED",
    title: "Your FORGE membership is active",
    body: `Thank you for your payment. Your membership is paid until ${formatDate(period.end)}. Your invoice ${invoice.number} is in your billing history.`,
    link: billingPathFor(user.role),
    data: { transactionId: tx._id.toHexString(), invoiceId: invoice.id.toHexString() },
    email: false,
    session,
  });
  const receipt = emailTemplates.receipt({
    name: user.fullName,
    invoiceNumber: invoice.number,
    description,
    amountMinor: tx.amount,
    paidAt: now,
    invoiceUrl: absoluteUrl(`/invoices/${invoice.id.toHexString()}`),
    paymentReference: tx.razorpayPaymentId ?? null,
  });
  await queueEmail({ to: user.email, ...receipt, category: "BILLING" }, session);
}

/** Records a captured milestone payment through the contracts domain (F5) and issues the client's receipt. */
async function settleMilestonePayment(tx: LeanTransaction, now: Date, session: ClientSession | null): Promise<void> {
  const milestoneId = tx.refs.milestone;
  if (!milestoneId) throw new Error(`Milestone payment ${tx._id.toHexString()} has no milestone`);
  const milestone = await MilestoneModel.findById(milestoneId).select({ title: 1, contract: 1 }).session(session).lean();
  if (!milestone) throw new Error(`Milestone payment ${tx._id.toHexString()}: the milestone does not exist`);
  const contract = await ContractModel.findById(milestone.contract)
    .select({ title: 1, client: 1, freelancer: 1 })
    .session(session)
    .lean();
  if (!contract) throw new Error(`Milestone payment ${tx._id.toHexString()}: the contract does not exist`);

  // The contracts domain (F5) records the payment on the milestone, in this transaction.
  await markMilestonePaidOnPlatform(milestoneId.toHexString(), tx._id.toHexString(), session);

  const description = `Milestone "${milestone.title}" of contract "${contract.title}", paid to the freelancer through FORGE`;
  const invoice = await issueInvoice(
    { transaction: tx, description, issuedAt: now, contractId: contract._id, milestoneId },
    session,
  );
  await TransactionModel.updateOne({ _id: tx._id }, { $set: { "refs.invoice": invoice.id } }, { session: session ?? undefined });

  const contractPath = `/dashboard/projects/${contract._id.toHexString()}`;
  await notify({
    userId: contract.freelancer.toHexString(),
    type: "PAYMENT_RECEIVED",
    title: "Milestone paid through FORGE",
    body: `The client paid "${milestone.title}" (${contract.title}) through FORGE.`,
    link: contractPath,
    data: { transactionId: tx._id.toHexString(), milestoneId: milestoneId.toHexString() },
    email: { subject: `Milestone paid: ${milestone.title}`, category: "CONTRACTS" },
    session,
  });
  const payer = await UserModel.findById(tx.user).select({ fullName: 1, email: 1 }).session(session).lean();
  if (!payer) return;
  const receipt = emailTemplates.receipt({
    name: payer.fullName,
    invoiceNumber: invoice.number,
    description,
    amountMinor: tx.amount,
    paidAt: now,
    invoiceUrl: absoluteUrl(`/invoices/${invoice.id.toHexString()}`),
    paymentReference: tx.razorpayPaymentId ?? null,
  });
  await queueEmail({ to: payer.email, ...receipt, category: "BILLING" }, session);
}

/**
 * Marks the open (CREATED or PENDING) transaction of `orderId` FAILED with the
 * reason. Never touches a captured, refunded or already failed transaction.
 * A membership record that was never activated becomes FAILED too.
 */
export async function markPaymentFailed(
  orderId: string,
  reason: string,
  options: { notifyUser?: boolean; userId?: string } = {},
): Promise<{ changed: boolean; transactionId: string | null }> {
  await connectDB();
  const filter = options.userId ? { razorpayOrderId: orderId, user: options.userId } : { razorpayOrderId: orderId };
  const tx = await TransactionModel.findOne(filter).select({ _id: 1, user: 1, kind: 1 }).lean();
  if (!tx) return { changed: false, transactionId: null };
  const failureReason = cleanFailureReason(reason);
  const changed = await withTransaction(async (session) => {
    const updated = await TransactionModel.findOneAndUpdate(
      { _id: tx._id, status: { $in: [...OPEN_STATUSES] } },
      { $set: { status: "FAILED", failureReason } },
      { session, returnDocument: "after" },
    ).lean();
    if (!updated) return false;
    if (updated.kind === "SUBSCRIPTION_PAYMENT" && updated.refs.subscription) {
      const stillOpen = await TransactionModel.exists({
        "refs.subscription": updated.refs.subscription,
        status: { $in: [...OPEN_STATUSES] },
      }).session(session);
      if (!stillOpen) {
        await SubscriptionModel.updateOne(
          { _id: updated.refs.subscription, status: "PENDING" },
          { $set: { status: "FAILED", lastTransaction: updated._id } },
          { session: session ?? undefined },
        );
      }
    }
    if (options.notifyUser) {
      const user = await UserModel.findById(updated.user).select({ role: 1 }).session(session).lean();
      await notify({
        userId: updated.user.toHexString(),
        type: "PAYMENT_FAILED",
        title: "Your payment did not go through",
        body: `${failureReason} You can try again at any time.`,
        link: updated.kind === "SUBSCRIPTION_PAYMENT" ? "/membership" : billingPathFor(user?.role ?? null),
        data: { transactionId: updated._id.toHexString() },
        email: false,
        session,
      });
    }
    return true;
  });
  if (changed) logger.info("payments.failed", { transactionId: tx._id.toHexString(), orderId });
  return { changed, transactionId: tx._id.toHexString() };
}

/**
 * Moves an unfinished checkout to PENDING while Razorpay holds a payment
 * attempt that may still complete: CREATED, or FAILED by an earlier attempt
 * on the same order (Razorpay lets the customer retry inside one order). A
 * membership record that was never activated follows it. Grants nothing.
 */
export async function markCheckoutPending(transactionId: Types.ObjectId): Promise<void> {
  try {
    await withTransaction(async (session) => {
      const updated = await TransactionModel.findOneAndUpdate(
        { _id: transactionId, status: { $in: ["CREATED", "FAILED"] } },
        { $set: { status: "PENDING", failureReason: null } },
        { session, returnDocument: "after" },
      ).lean();
      if (updated?.kind === "SUBSCRIPTION_PAYMENT" && updated.refs.subscription) {
        await SubscriptionModel.updateOne(
          { _id: updated.refs.subscription, status: "FAILED" },
          { $set: { status: "PENDING" } },
          { session: session ?? undefined },
        );
      }
    });
  } catch (error) {
    // A newer checkout of the same member is open (one open checkout per
    // member): this replaced one stays FAILED. A payment that still completes
    // on it is fulfilled from FAILED all the same.
    if (!isDuplicateKeyError(error)) throw error;
    logger.info("payments.pending_not_marked", { transactionId: transactionId.toHexString(), reason: "newer_checkout_open" });
  }
}

/* ---------- Checkout helpers shared by membership and milestone payments ---------- */

/** The actor's own transaction for `orderId` of `kind`, or NotFound (another user's order is never revealed). */
export async function ownCheckoutTransaction(actor: Actor, orderId: string, kind: TransactionKind): Promise<LeanTransaction> {
  await connectDB();
  const tx = await TransactionModel.findOne({ razorpayOrderId: orderId, kind, provider: "RAZORPAY" }).lean();
  if (!tx || tx.user.toHexString() !== actor.id) throw new NotFoundError("We could not find this checkout.");
  return tx;
}

/** Payment attempts that may still be captured (and then fulfilled by the webhook or a verified callback). */
const IN_FLIGHT_PAYMENT_STATUSES: ReadonlySet<RazorpayPayment["status"]> = new Set(["created", "authorized", "captured"]);

/**
 * Settles an unfinished checkout from Razorpay's own records of its order:
 * PENDING while a payment attempt may still complete, otherwise FAILED with
 * `reason` (or the reason Razorpay gave for a failed attempt). Never
 * activates anything: only `fulfilOrder` does.
 */
async function settleUnfinishedCheckout(tx: LeanTransaction, config: RazorpayConfig, reason: string): Promise<"PENDING" | "NOT_PAID"> {
  const orderId = tx.razorpayOrderId ?? "";
  const payments = await razorpayApi.fetchOrderPayments(orderId, config);
  if (payments.some((payment) => IN_FLIGHT_PAYMENT_STATUSES.has(payment.status))) {
    await markCheckoutPending(tx._id);
    return "PENDING";
  }
  const failed = payments.find((payment) => payment.status === "failed");
  await markPaymentFailed(orderId, failed ? failureReasonOf(failed) : reason, { userId: tx.user.toHexString() });
  return "NOT_PAID";
}

export const UNVERIFIED_PAYMENT_REASON = "We could not verify this payment.";

/**
 * After a callback with an invalid signature: the signature proves nothing,
 * but Razorpay's records of the order do. A payment that may still complete
 * keeps the checkout PENDING (the webhook confirms it); otherwise the checkout
 * is closed as FAILED. Null when nothing could be settled.
 */
async function settleAfterInvalidSignature(tx: LeanTransaction, config: RazorpayConfig): Promise<"PENDING" | "NOT_PAID" | null> {
  if (tx.status === "CAPTURED" || tx.status === "REFUNDED") return null;
  try {
    return await settleUnfinishedCheckout(tx, config, UNVERIFIED_PAYMENT_REASON);
  } catch (error) {
    logger.warn("payments.unverified_checkout_not_settled", { transactionId: tx._id.toHexString(), error });
    return null;
  }
}

/**
 * Checkout's success callback: checks the signature (timing-safe), then
 * fulfils through the provider. CAPTURED or PENDING; anything else throws.
 * With an invalid signature nothing is fulfilled: the result is PENDING only
 * when Razorpay itself holds a payment for the order that may still complete.
 */
export async function verifyCheckoutPayment(
  actor: Actor,
  input: { orderId: string; paymentId: string; signature: string },
  kind: TransactionKind,
): Promise<{ status: "CAPTURED" | "PENDING"; transactionId: string }> {
  const config = requireRazorpay();
  const tx = await ownCheckoutTransaction(actor, input.orderId, kind);
  const transactionId = tx._id.toHexString();
  if (!verifyPaymentSignature(input, config.keySecret)) {
    logger.warn("payments.invalid_checkout_signature", { transactionId, orderId: input.orderId });
    if ((await settleAfterInvalidSignature(tx, config)) === "PENDING") return { status: "PENDING", transactionId };
    throw new PaymentVerificationError("We could not verify this payment, so nothing was activated. If money left your account, contact support with your payment reference.");
  }
  const outcome = await fulfilOrder(input.orderId, input.paymentId, "CHECKOUT");
  if (outcome.status === "CAPTURED") return { status: "CAPTURED", transactionId };
  if (outcome.status === "PENDING") return { status: "PENDING", transactionId };
  if (outcome.status === "FAILED") {
    throw new PaymentVerificationError("The payment did not go through. You can try again.");
  }
  throw new PaymentVerificationError("We could not confirm this payment, so nothing was activated. Contact support if money left your account.");
}

/** Browser-reported Checkout failure for the actor's own open transaction (idempotent). */
export async function reportOwnCheckoutFailure(actor: Actor, input: { orderId: string; reason: string }, kind: TransactionKind): Promise<void> {
  const tx = await ownCheckoutTransaction(actor, input.orderId, kind);
  await markPaymentFailed(input.orderId, input.reason, { userId: actor.id });
  logger.info("payments.checkout_failure_reported", { transactionId: tx._id.toHexString() });
}

export const CHECKOUT_CLOSED_REASON = "Checkout was closed before a payment was made.";

/**
 * After Checkout closes without a success callback: PAID when the payment was
 * already fulfilled (by the webhook), PENDING when Razorpay holds a payment
 * attempt that may still complete (the status page waits for the webhook),
 * otherwise NOT_PAID: the open transaction is closed as not paid. Nothing is
 * ever activated here.
 */
export async function inspectOwnCheckout(actor: Actor, orderId: string, kind: TransactionKind): Promise<CheckoutInspectionDTO> {
  const config = requireRazorpay();
  const tx = await ownCheckoutTransaction(actor, orderId, kind);
  const transactionId = tx._id.toHexString();
  if (tx.status === "CAPTURED" || tx.status === "REFUNDED") return { outcome: "PAID", transactionId };
  return { outcome: await settleUnfinishedCheckout(tx, config, CHECKOUT_CLOSED_REASON), transactionId };
}
