import "server-only";
import { Types, type ClientSession } from "mongoose";
import { razorpayConfig, type RazorpayConfig } from "@/lib/env";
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
import type { LeanDocument } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, DemoRestrictedError, EmailNotVerifiedError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel, type TransactionAttrs } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { notify } from "@/server/notifications";
import { razorpayApi, RazorpayApiError } from "@/server/payments/razorpay";
import {
  inspectOwnCheckout,
  reportOwnCheckoutFailure,
  verifyCheckoutPayment,
} from "@/server/services/payments/fulfilment";
import { recheckOwnCheckout, type ReconcileOutcome } from "@/server/services/payments/reconciliation";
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

/** An open checkout this recent, for the same plan and amount, is handed out again instead of being replaced. */
export const CHECKOUT_REUSE_WINDOW_MS = 30 * 60 * 1000;
/** The failure reason of a checkout replaced by a newer one (`supersededBy` points at it). */
export const SUPERSEDED_CHECKOUT_REASON = "Replaced by a newer checkout.";
const OPEN_CHECKOUT_STATUSES = ["CREATED", "PENDING"] as const;
/** Two checkouts started at the same moment: the loser looks again (reuse or replace) this many times. */
const ORDER_ATTEMPTS = 3;

type LeanCheckout = LeanDocument<TransactionAttrs>;

/** What a new checkout would charge for; an open checkout is reusable only when all of it matches. */
interface CheckoutTerms {
  plan: SubscriptionPlan;
  amount: number;
  introApplied: boolean;
  environment: "TEST" | "LIVE";
}

/** The member's open (CREATED or PENDING) checkout; the database allows at most one. */
function openCheckoutFilter(userId: string) {
  return { user: new Types.ObjectId(userId), kind: "SUBSCRIPTION_PAYMENT" as const, status: { $in: [...OPEN_CHECKOUT_STATUSES] }, isDemo: false };
}

/**
 * An open checkout can be handed out again when no payment attempt is in
 * flight on it (CREATED), it is for the same plan, price and Razorpay mode,
 * and it was started less than 30 minutes ago.
 */
function isReusableCheckout(open: LeanCheckout, terms: CheckoutTerms, now: Date): boolean {
  return (
    open.status === "CREATED" &&
    Boolean(open.razorpayOrderId) &&
    open.environment === terms.environment &&
    open.amount === terms.amount &&
    open.membership?.plan === terms.plan &&
    Boolean(open.membership?.introApplied) === terms.introApplied &&
    now.getTime() - open.createdAt.getTime() < CHECKOUT_REUSE_WINDOW_MS
  );
}

/**
 * Prepares a database written before `one_open_membership_checkout` existed
 * (`pnpm db:init`, §21), where a member may hold several open checkouts: the
 * newest stays open and the older ones are marked FAILED as replaced by it,
 * exactly as starting a new checkout does. A payment that still arrives for
 * one of them is fulfilled and flagged for review. Returns how many closed.
 */
export async function closeExtraOpenCheckouts(): Promise<number> {
  await connectDB();
  const groups = await TransactionModel.aggregate<{ _id: Types.ObjectId; open: Types.ObjectId[] }>([
    { $match: { kind: "SUBSCRIPTION_PAYMENT", status: { $in: [...OPEN_CHECKOUT_STATUSES] }, isDemo: false } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $group: { _id: "$user", open: { $push: "$_id" } } },
    { $match: { "open.1": { $exists: true } } },
  ]);
  let closed = 0;
  for (const group of groups) {
    const [newest, ...older] = group.open;
    if (!newest || older.length === 0) continue;
    const result = await TransactionModel.updateMany(
      { _id: { $in: older }, status: { $in: [...OPEN_CHECKOUT_STATUSES] } },
      { $set: { status: "FAILED", failureReason: SUPERSEDED_CHECKOUT_REASON, supersededBy: newest } },
    );
    closed += result.modifiedCount;
  }
  if (closed > 0) logger.info("membership.extra_open_checkouts_closed", { count: closed, members: groups.length });
  return closed;
}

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

/** The browser's view of a checkout (a new one, or an open one handed out again). */
function checkoutOrderDto(
  tx: { _id: Types.ObjectId; razorpayOrderId?: string | null; amount: number; currency: CheckoutOrderDTO["currency"] },
  plan: SubscriptionPlan,
  actor: Actor,
  config: RazorpayConfig,
  sellerName: string,
): CheckoutOrderDTO {
  return {
    transactionId: tx._id.toHexString(),
    orderId: tx.razorpayOrderId ?? "",
    keyId: config.keyId,
    amount: tx.amount,
    currency: tx.currency,
    name: sellerName || "FORGE",
    description: ORDER_DESCRIPTION[plan],
    prefill: { name: actor.fullName, email: actor.email },
    checkoutUrl: config.checkoutUrl,
    testMode: config.mode === "test",
  };
}

/**
 * Starts a membership checkout: membership-exempt (§18), CLIENT or FREELANCER
 * only, verified email, real accounts only, and only when no period is
 * running or the running one ends within 31 days. The amount, the
 * introductory price and the renewal window are decided here, on the server;
 * the Razorpay order's receipt is the new transaction id.
 *
 * A member has at most ONE open checkout (a unique partial index on
 * transactions). Starting a checkout while one is open hands the open one out
 * again when it is for the same plan and amount, has no payment attempt in
 * flight and is less than 30 minutes old; otherwise the open one is marked
 * FAILED ("Replaced by a newer checkout.", `supersededBy`) in the same
 * database transaction that records the new one. A payment that still arrives
 * for a replaced checkout is recorded and granted, and flagged for review
 * (see `fulfilOrder`).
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
  const terms: CheckoutTerms = { plan: input.plan, amount: charge.total, introApplied: quote.introApplies, environment };
  const sellerName = settings.billing.sellerName;

  const open = await TransactionModel.findOne(openCheckoutFilter(actor.id)).lean();
  if (open && isReusableCheckout(open, terms, now)) {
    logger.info("membership.order_reused", { transactionId: open._id.toHexString(), plan: input.plan });
    return checkoutOrderDto(open, input.plan, actor, config, sellerName);
  }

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

  // Records the new checkout and replaces the open one, unless a checkout that
  // can be reused appeared meanwhile (a second click, another tab): then that
  // one is returned and the Razorpay order just created is never used.
  const record = () =>
    withTransaction(async (session): Promise<LeanCheckout | null> => {
      const current = await TransactionModel.find(openCheckoutFilter(actor.id)).session(session).lean();
      const reusable = current.find((candidate) => isReusableCheckout(candidate, terms, new Date()));
      if (reusable) return reusable;
      const subscriptionId = await ensureMembershipRecord(
        actor.id,
        { plan: input.plan, environment, priceApplied: charge.total, introApplied: quote.introApplies },
        session,
      );
      if (current.length > 0) {
        await TransactionModel.updateMany(
          { _id: { $in: current.map((candidate) => candidate._id) }, status: { $in: [...OPEN_CHECKOUT_STATUSES] } },
          { $set: { status: "FAILED", failureReason: SUPERSEDED_CHECKOUT_REASON, supersededBy: transactionId } },
          { session: session ?? undefined },
        );
      }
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
      if (current.length > 0) {
        logger.info("membership.checkout_superseded", {
          transactionIds: current.map((candidate) => candidate._id.toHexString()),
          supersededBy: transactionId.toHexString(),
        });
      }
      return null;
    });

  for (let attempt = 1; ; attempt += 1) {
    try {
      const reused = await record();
      if (reused) {
        logger.info("membership.order_reused", { transactionId: reused._id.toHexString(), plan: input.plan });
        return checkoutOrderDto(reused, input.plan, actor, config, sellerName);
      }
      break;
    } catch (error) {
      // Another checkout (or the first membership record) was written at the
      // same moment: look again, then reuse or replace it.
      if (!isDuplicateKeyError(error) || attempt >= ORDER_ATTEMPTS) throw error;
    }
  }
  logger.info("membership.order_created", { transactionId: transactionId.toHexString(), plan: input.plan, environment });
  return checkoutOrderDto(
    { _id: transactionId, razorpayOrderId: order.id, amount: charge.total, currency: settings.pricing.currency },
    input.plan,
    actor,
    config,
    sellerName,
  );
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

/**
 * "Check again" on the payment status page: asks Razorpay about the actor's
 * own checkout now and settles it like the webhook would (§21). The action
 * rate-limits it.
 */
export async function recheckMembershipPayment(actor: Actor, input: { transactionId: string }): Promise<{ outcome: ReconcileOutcome }> {
  assertCanBuyMembership(actor);
  const result = await recheckOwnCheckout(actor, input.transactionId, "SUBSCRIPTION_PAYMENT");
  return { outcome: result.outcome };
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
    superseded: status === "FAILED" && Boolean(tx.supersededBy),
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
