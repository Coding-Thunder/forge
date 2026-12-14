import "server-only";
import { Types, type ClientSession } from "mongoose";
import { razorpayConfig } from "@/lib/env";
import type { SubscriptionPlan } from "@/lib/domain/enums";
import { formatDate } from "@/lib/format";
import { isDuplicateKeyError } from "@/server/actions/_lib/errors";
import { recordAudit } from "@/server/audit";
import type { Actor, Viewer } from "@/server/auth/viewer";
import {
  countedMembershipEnvironments,
  currentPaymentEnvironment,
  getMembership,
  type Membership,
} from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toId, toIso } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, DemoRestrictedError, EmailNotVerifiedError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { notify } from "@/server/notifications";
import { razorpayApi, RazorpayApiError } from "@/server/payments/razorpay";
import {
  inspectOwnCheckout,
  reportOwnCheckoutFailure,
  verifyCheckoutPayment,
} from "@/server/services/payments/fulfilment";
import { getPlatformSettings } from "@/server/services/settings";
import { invoicesByTransaction } from "./invoices";
import { addCalendarMonthsIst, renewalOpensAt } from "./period";
import { chargedPricing, chargeFor, planOption, quotePlan } from "./pricing";
import {
  assertCanBuyMembership,
  billingPathFor,
  checkoutAvailability,
  countIntroPaymentsUsed,
  environmentOf,
  isMemberRole,
  requireOpenCheckout,
} from "./shared";
import type {
  CheckoutInspectionDTO,
  CheckoutOrderDTO,
  CheckoutStatusDTO,
  MembershipHistoryItemDTO,
  MembershipOverviewDTO,
  PlanOptionDTO,
  RenewalWindowDTO,
} from "./types";

export type { CheckoutOrderDTO, PlanOptionDTO } from "./types";

/**
 * The FORGE membership (docs/ARCHITECTURE.md §18, §22): plans, checkout and
 * the membership record. The payment side of the Payment Shield.
 *
 * - Prices come from `platformSettings` on the server; the client only names a
 *   plan (`createMembershipOrder`). The browser's success callback only hands
 *   over the ids and signature (`verifyMembershipPayment`); activation happens
 *   in `fulfilOrder` after the provider confirms the payment.
 * - A new period can be bought when no period is running, or when the running
 *   one ends within 31 days (it then extends from the current end).
 * - Complimentary memberships and revocations are SUPER_ADMIN actions,
 *   audited and notified; complimentary periods create no transaction or
 *   invoice and are never revenue.
 */

const HISTORY_LIMIT = 24;
const ORDER_DESCRIPTION: Record<SubscriptionPlan, string> = {
  MONTHLY: "FORGE membership, 1 month",
  ANNUAL: "FORGE membership, 12 months",
};

function renewalWindow(membership: Membership, now: Date): RenewalWindowDTO {
  if (membership.status !== "ACTIVE" || !membership.periodEnd) return { allowed: true, opensAt: null };
  const opensAt = renewalOpensAt(new Date(membership.periodEnd));
  return opensAt.getTime() <= now.getTime() ? { allowed: true, opensAt: null } : { allowed: false, opensAt: opensAt.toISOString() };
}

/** Introductory payments used in the environment new checkouts would use (TEST and LIVE never mix). */
async function introPaymentsUsedFor(userId: string): Promise<number> {
  const environment = currentPaymentEnvironment();
  if (!environment) return 0;
  return countIntroPaymentsUsed(userId, environment);
}

async function membershipHistory(userId: string): Promise<{ items: MembershipHistoryItemDTO[]; lastFailureReason: string | null }> {
  const docs = await TransactionModel.find({ user: userId, kind: "SUBSCRIPTION_PAYMENT", isDemo: false })
    .sort({ createdAt: -1 })
    .limit(HISTORY_LIMIT)
    .select({ amount: 1, status: 1, createdAt: 1, environment: 1, failureReason: 1, membership: 1 })
    .lean();
  const invoices = await invoicesByTransaction(docs.map((doc) => doc._id));
  const items = docs.map((doc) => {
    const invoice = invoices.get(toId(doc._id)) ?? null;
    return {
      transactionId: toId(doc._id),
      amount: doc.amount,
      status: doc.status,
      createdAt: toIso(doc.createdAt),
      invoiceId: invoice?.id ?? null,
      invoiceNumber: invoice?.number ?? null,
      plan: doc.membership?.plan ?? null,
      environment: doc.environment,
      failureReason: doc.failureReason ?? null,
    };
  });
  const latest = items[0];
  return { items, lastFailureReason: latest?.status === "FAILED" ? latest.failureReason : null };
}

/** Plans, prices, the viewer's membership and payment history (read-only; safe in support view). */
export async function getMembershipOverview(viewer: Viewer): Promise<MembershipOverviewDTO> {
  await connectDB();
  const now = new Date();
  const [settings, introUsed, history] = await Promise.all([
    getPlatformSettings(),
    isMemberRole(viewer.role) && !viewer.isDemo ? introPaymentsUsedFor(viewer.id) : Promise.resolve(0),
    isMemberRole(viewer.role) && !viewer.isDemo
      ? membershipHistory(viewer.id)
      : Promise.resolve({ items: [], lastFailureReason: null }),
  ]);
  const checkout = checkoutAvailability();
  const config = razorpayConfig();
  const plans: PlanOptionDTO[] = [
    planOption("MONTHLY", settings.pricing, introUsed, settings.billing),
    planOption("ANNUAL", settings.pricing, introUsed, settings.billing),
  ];
  return {
    membership: viewer.membership,
    plans,
    paymentsConfigured: checkout.open,
    testMode: config?.mode === "test",
    history: history.items,
    checkout,
    renewal: renewalWindow(viewer.membership, now),
    pricing: chargedPricing(settings.pricing, settings.billing),
    limits: { ...settings.plans.member },
    tax: { ratePercent: settings.billing.taxRatePercent, included: settings.billing.pricesIncludeTax },
    emailVerified: viewer.emailVerified,
    isDemo: viewer.isDemo,
    lastFailureReason: history.lastFailureReason,
  };
}

/**
 * The account's one real membership record, created PENDING at the first
 * checkout (unique per user). A record whose first checkout failed waits for
 * the new one again.
 */
async function ensureMembershipRecord(
  userId: string,
  defaults: { plan: SubscriptionPlan; environment: "TEST" | "LIVE"; priceApplied: number; introApplied: boolean },
  session: ClientSession | null,
): Promise<Types.ObjectId> {
  const record = await SubscriptionModel.findOneAndUpdate(
    { user: userId, isDemo: false },
    {
      $setOnInsert: {
        user: new Types.ObjectId(userId),
        plan: defaults.plan,
        source: "PAYMENT",
        environment: defaults.environment,
        priceApplied: defaults.priceApplied,
        introApplied: defaults.introApplied,
        status: "PENDING",
        isDemo: false,
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true, session },
  )
    .select({ _id: 1, status: 1 })
    .lean();
  if (!record) throw new Error("ensureMembershipRecord: the membership record was not saved");
  if (record.status === "FAILED") {
    await SubscriptionModel.updateOne({ _id: record._id, status: "FAILED" }, { $set: { status: "PENDING" } }, { session: session ?? undefined });
  }
  return record._id;
}

/**
 * Starts a membership checkout: membership-exempt (§18), CLIENT or FREELANCER
 * only, verified email, real accounts only, and only when no period is
 * running or the running one ends within 31 days. The amount comes from the
 * settings; the Razorpay order's receipt is the new transaction id.
 */
export async function createMembershipOrder(actor: Actor, input: { plan: SubscriptionPlan }): Promise<CheckoutOrderDTO> {
  assertCanBuyMembership(actor);
  if (!actor.emailVerified) throw new EmailNotVerifiedError("Verify your email address before paying. Your receipts are sent there.");
  if (input.plan !== "MONTHLY" && input.plan !== "ANNUAL") {
    throw new ValidationError(undefined, { plan: ["Choose the monthly or the annual membership."] });
  }
  const config = requireOpenCheckout();
  await connectDB();
  const now = new Date();
  const membership = await getMembership({ id: actor.id, role: actor.role, isDemo: actor.isDemo }, now);
  const window = renewalWindow(membership, now);
  if (!window.allowed && membership.periodEnd && window.opensAt) {
    throw new ConflictError(
      `Your membership is paid until ${formatDate(membership.periodEnd)}. You can buy the next period from ${formatDate(window.opensAt)}.`,
    );
  }

  const environment = environmentOf(config);
  const settings = await getPlatformSettings();
  const introUsed = await countIntroPaymentsUsed(actor.id, environment);
  const quote = quotePlan(input.plan, settings.pricing, introUsed);
  const charge = chargeFor(quote.price, settings.billing);
  const transactionId = new Types.ObjectId();

  const order = await razorpayApi.createOrder(
    {
      amount: charge.total,
      currency: settings.pricing.currency,
      receipt: transactionId.toHexString(),
      notes: {
        userId: actor.id,
        plan: input.plan,
        environment,
        kind: "SUBSCRIPTION_PAYMENT",
        transactionId: transactionId.toHexString(),
      },
    },
    config,
  );
  if (order.amount !== charge.total || order.currency !== settings.pricing.currency) {
    logger.error("membership.order_mismatch", { transactionId: transactionId.toHexString(), orderId: order.id });
    throw new RazorpayApiError("invalid_response");
  }

  const record = () =>
    withTransaction(async (session) => {
      const subscriptionId = await ensureMembershipRecord(
        actor.id,
        { plan: input.plan, environment, priceApplied: charge.total, introApplied: quote.introApplies },
        session,
      );
      await TransactionModel.create(
        [
          {
            _id: transactionId,
            user: actor.id,
            kind: "SUBSCRIPTION_PAYMENT",
            amount: charge.total,
            currency: settings.pricing.currency,
            status: "CREATED",
            provider: "RAZORPAY",
            environment,
            razorpayOrderId: order.id,
            refs: { subscription: subscriptionId },
            membership: { plan: input.plan, introApplied: quote.introApplies },
            breakdown: { subtotal: charge.subtotal, tax: charge.tax, taxLabel: charge.label },
            isDemo: false,
          },
        ],
        { session },
      );
    });
  try {
    await record();
  } catch (error) {
    // Two first checkouts raced to create the membership record: the second attempt reuses it.
    if (!isDuplicateKeyError(error)) throw error;
    await record();
  }
  logger.info("membership.order_created", { transactionId: transactionId.toHexString(), plan: input.plan, environment });

  return {
    transactionId: transactionId.toHexString(),
    orderId: order.id,
    keyId: config.keyId,
    amount: charge.total,
    currency: settings.pricing.currency,
    name: settings.billing.sellerName || "FORGE",
    description: ORDER_DESCRIPTION[input.plan],
    prefill: { name: actor.fullName, email: actor.email },
    checkoutUrl: config.checkoutUrl,
    testMode: config.mode === "test",
  };
}

/** Checkout's success callback → signature check → `fulfilOrder`. ACTIVE once captured, PENDING while Razorpay confirms. */
export async function verifyMembershipPayment(
  actor: Actor,
  input: { orderId: string; paymentId: string; signature: string },
): Promise<{ status: "ACTIVE" | "PENDING"; transactionId: string }> {
  assertCanBuyMembership(actor);
  const verified = await verifyCheckoutPayment(actor, input, "SUBSCRIPTION_PAYMENT");
  return { status: verified.status === "CAPTURED" ? "ACTIVE" : "PENDING", transactionId: verified.transactionId };
}

/** Marks the actor's own open checkout FAILED with Razorpay's reason (idempotent; never touches a captured payment). */
export async function reportCheckoutFailure(actor: Actor, input: { orderId: string; reason: string }): Promise<void> {
  assertCanBuyMembership(actor);
  await reportOwnCheckoutFailure(actor, input, "SUBSCRIPTION_PAYMENT");
}

/** After Checkout closes without success: PAID, PENDING (status page) or NOT_PAID. Never activates anything. */
export async function inspectMembershipCheckout(actor: Actor, input: { orderId: string }): Promise<CheckoutInspectionDTO> {
  assertCanBuyMembership(actor);
  return inspectOwnCheckout(actor, input.orderId, "SUBSCRIPTION_PAYMENT");
}

/** A membership checkout's state for its owner (NotFound for anyone else). */
export async function getCheckoutStatus(viewer: Viewer, transactionId: string): Promise<CheckoutStatusDTO> {
  if (!isObjectIdString(transactionId)) throw new NotFoundError("We could not find this checkout.");
  await connectDB();
  const tx = await TransactionModel.findOne({ _id: transactionId, kind: "SUBSCRIPTION_PAYMENT" }).lean();
  if (!tx || toId(tx.user) !== viewer.id) throw new NotFoundError("We could not find this checkout.");
  const membership = await getMembership({ id: viewer.id, role: viewer.role, isDemo: viewer.isDemo });
  const status = tx.status === "CAPTURED" || tx.status === "REFUNDED" ? "CAPTURED" : tx.status === "FAILED" ? "FAILED" : "PENDING";
  const invoices = await invoicesByTransaction([tx._id]);
  return {
    status,
    membership,
    transactionId: toId(tx._id),
    transactionStatus: tx.status,
    failureReason: tx.failureReason ?? null,
    amount: tx.amount,
    plan: tx.membership?.plan ?? null,
    createdAt: toIso(tx.createdAt),
    invoiceId: invoices.get(toId(tx._id))?.id ?? null,
    testMode: tx.environment === "TEST",
  };
}

/** The actor's running (ACTIVE, not ended) membership record, or a ConflictError. */
async function runningMembershipRecord(actor: Actor, now: Date) {
  const record = await SubscriptionModel.findOne({
    user: actor.id,
    isDemo: false,
    status: "ACTIVE",
    currentPeriodEnd: { $gt: now },
    environment: { $in: countedMembershipEnvironments() },
  }).lean();
  if (!record) throw new ConflictError("You have no active membership to change.");
  return record;
}

/** Stops renewal reminders; access continues until the paid period ends (idempotent). */
export async function cancelMembership(actor: Actor): Promise<void> {
  assertCanBuyMembership(actor);
  await connectDB();
  const now = new Date();
  const record = await runningMembershipRecord(actor, now);
  if (record.cancelAtPeriodEnd) return;
  await withTransaction(async (session) => {
    const updated = await SubscriptionModel.findOneAndUpdate(
      { _id: record._id, status: "ACTIVE", cancelAtPeriodEnd: false },
      { $set: { cancelAtPeriodEnd: true, cancelledAt: now } },
      { session, returnDocument: "after" },
    ).lean();
    if (!updated) return;
    await recordAudit({
      actor,
      action: "membership.cancel",
      targetType: "subscription",
      targetId: toId(record._id),
      targetUserId: actor.id,
      metadata: { periodEnd: record.currentPeriodEnd?.toISOString() ?? null, source: record.source },
      session,
    });
  });
}

/** Undoes `cancelMembership` while the period is still running (idempotent). */
export async function resumeMembership(actor: Actor): Promise<void> {
  assertCanBuyMembership(actor);
  await connectDB();
  const now = new Date();
  const record = await runningMembershipRecord(actor, now);
  if (!record.cancelAtPeriodEnd) return;
  await withTransaction(async (session) => {
    const updated = await SubscriptionModel.findOneAndUpdate(
      { _id: record._id, status: "ACTIVE", cancelAtPeriodEnd: true },
      { $set: { cancelAtPeriodEnd: false, cancelledAt: null } },
      { session, returnDocument: "after" },
    ).lean();
    if (!updated) return;
    await recordAudit({
      actor,
      action: "membership.resume",
      targetType: "subscription",
      targetId: toId(record._id),
      targetUserId: actor.id,
      metadata: { periodEnd: record.currentPeriodEnd?.toISOString() ?? null },
      session,
    });
  });
}

/* ---------- SUPER_ADMIN ---------- */

function assertSuperAdmin(actor: Actor): void {
  if (actor.role !== "SUPER_ADMIN") throw new ForbiddenError("Only a Super Admin can change memberships.");
}

/** A real CLIENT or FREELANCER account that a Super Admin may grant or revoke a membership for. */
async function memberTarget(userId: string, session: ClientSession | null = null) {
  if (!isObjectIdString(userId)) throw new NotFoundError("Account not found.");
  const user = await UserModel.findById(userId)
    .select({ role: 1, isDemo: 1, deletedAt: 1, fullName: 1, email: 1 })
    .session(session)
    .lean();
  if (!user || user.deletedAt) throw new NotFoundError("Account not found.");
  if (user.isDemo) throw new DemoRestrictedError("Demo accounts are part of the simulated marketplace and never hold a membership.");
  if (!isMemberRole(user.role)) throw new ValidationError("Only client and freelancer accounts need a membership.");
  return user;
}

function checkReason(reason: string): string {
  const text = reason.trim();
  if (text.length < 3 || text.length > 500) throw new ValidationError(undefined, { reason: ["Give a reason of 3 to 500 characters."] });
  return text;
}

/**
 * SUPER_ADMIN: grants `months` (1–24) of complimentary membership, from the
 * end of a running period or from now. No transaction, no invoice, never
 * revenue; source COMPLIMENTARY, environment NONE. Audited and notified.
 */
export async function grantComplimentaryMembership(actor: Actor, userId: string, input: { months: number; reason: string }): Promise<void> {
  assertSuperAdmin(actor);
  if (!Number.isInteger(input.months) || input.months < 1 || input.months > 24) {
    throw new ValidationError(undefined, { months: ["Grant 1 to 24 months."] });
  }
  const reason = checkReason(input.reason);
  await connectDB();
  const target = await memberTarget(userId);
  const now = new Date();
  const periodEnd = await withTransaction(async (session) => {
    const existing = await SubscriptionModel.findOne({ user: userId, isDemo: false }).session(session).lean();
    const running =
      existing &&
      existing.status === "ACTIVE" &&
      existing.currentPeriodEnd instanceof Date &&
      existing.currentPeriodEnd > now &&
      countedMembershipEnvironments().includes(existing.environment)
        ? existing
        : null;
    const start = running?.currentPeriodEnd ?? now;
    const end = addCalendarMonthsIst(start, input.months);
    const subscription = await SubscriptionModel.findOneAndUpdate(
      { user: userId, isDemo: false },
      {
        $set: {
          plan: existing?.plan ?? (input.months >= 12 ? "ANNUAL" : "MONTHLY"),
          source: "COMPLIMENTARY",
          environment: "NONE",
          priceApplied: 0,
          introApplied: false,
          status: "ACTIVE",
          endedReason: null,
          currentPeriodStart: running?.currentPeriodStart ?? now,
          currentPeriodEnd: end,
          cancelAtPeriodEnd: false,
          cancelledAt: null,
          grantedBy: new Types.ObjectId(actor.id),
          grantNote: reason,
          revokedAt: null,
          revokedBy: null,
        },
        $setOnInsert: { user: new Types.ObjectId(userId), isDemo: false },
      },
      { upsert: true, session, returnDocument: "after", setDefaultsOnInsert: true, runValidators: true },
    ).lean();
    if (!subscription) throw new Error("grantComplimentaryMembership: the membership was not saved");
    await UserModel.updateOne({ _id: userId }, { $set: { subscription: subscription._id } }, { session: session ?? undefined });
    await recordAudit({
      actor,
      action: "membership.grant_complimentary",
      targetType: "subscription",
      targetId: toId(subscription._id),
      targetUserId: userId,
      metadata: { months: input.months, reason, periodEnd: end.toISOString(), extendedFrom: start.toISOString() },
      session,
    });
    await notify({
      userId,
      type: "SUBSCRIPTION_ACTIVATED",
      title: "You have a complimentary FORGE membership",
      body: `FORGE added a complimentary membership to your account until ${formatDate(end)}. No payment is needed for this period.`,
      link: billingPathFor(target.role),
      email: { subject: "Your FORGE membership is active", category: "BILLING" },
      session,
    });
    return end;
  });
  logger.info("membership.complimentary_granted", { userId, months: input.months, periodEnd: periodEnd.toISOString() });
}

/** SUPER_ADMIN: ends a running membership immediately (endedReason REVOKED). Audited and notified. */
export async function revokeMembership(actor: Actor, userId: string, input: { reason: string }): Promise<void> {
  assertSuperAdmin(actor);
  const reason = checkReason(input.reason);
  await connectDB();
  const target = await memberTarget(userId);
  const now = new Date();
  await withTransaction(async (session) => {
    const updated = await SubscriptionModel.findOneAndUpdate(
      { user: userId, isDemo: false, status: "ACTIVE", currentPeriodEnd: { $gt: now } },
      {
        $set: {
          status: "EXPIRED",
          endedReason: "REVOKED",
          currentPeriodEnd: now,
          cancelAtPeriodEnd: false,
          revokedAt: now,
          revokedBy: new Types.ObjectId(actor.id),
        },
      },
      { session, returnDocument: "before" },
    ).lean();
    if (!updated) throw new ConflictError("This account has no running membership to revoke.");
    await recordAudit({
      actor,
      action: "membership.revoke",
      targetType: "subscription",
      targetId: toId(updated._id),
      targetUserId: userId,
      metadata: { reason, previousPeriodEnd: updated.currentPeriodEnd?.toISOString() ?? null, source: updated.source },
      session,
    });
    await notify({
      userId,
      type: "SUBSCRIPTION_EXPIRED",
      title: "Your FORGE membership has ended",
      body: `FORGE ended your membership on ${formatDate(now)}. Your profile and history stay in your account. If you think this is a mistake, contact support.`,
      link: billingPathFor(target.role),
      email: { subject: "Your FORGE membership has ended", category: "BILLING" },
      session,
    });
  });
  logger.info("membership.revoked", { userId });
}
