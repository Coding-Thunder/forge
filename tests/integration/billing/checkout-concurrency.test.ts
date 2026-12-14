import type { Types } from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { InvoiceModel } from "@/server/models/invoice";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { markPaymentReviewedAction } from "@/server/actions/admin/payments";
import { AuditLogModel } from "@/server/models/audit-log";
import { getAdminTransaction, getPaymentConfiguration, listAdminTransactions } from "@/server/services/admin/payments";
import { assertSafeForDestructiveOperation } from "@/server/db/safety";
import {
  CHECKOUT_REUSE_WINDOW_MS,
  SUPERSEDED_CHECKOUT_REASON,
  closeExtraOpenCheckouts,
  createMembershipOrder,
  getCheckoutStatus,
} from "@/server/services/billing/membership";
import { addCalendarMonthsIst } from "@/server/services/billing/period";
import { markPaymentReviewed } from "@/server/services/payments/review";
import {
  actorFromUser,
  createActor,
  createAdminUser,
  createSubscription,
  createTransaction,
  daysFromNow,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { startBillingSimulator, type BillingSimulator } from "./razorpay-harness";

/**
 * One open membership checkout per member (docs/ARCHITECTURE.md §21, owner
 * decision 2026-12-14): enforced by a unique partial index; an open checkout
 * is reused (same plan and amount, under 30 minutes, no payment in flight) or
 * replaced; the price, the introductory price and the renewal window are
 * decided at order time and checked again at fulfilment; a payment that
 * arrives for a replaced or no-longer-eligible checkout is still granted, at
 * the price paid, and flagged for an admin's review.
 */

setupTestDatabase();

let simulator: BillingSimulator;

beforeAll(async () => {
  simulator = await startBillingSimulator();
});

afterAll(async () => {
  await simulator.close();
});

beforeEach(() => {
  simulator.useTestKeys();
});

async function unpaidFreelancer() {
  return createActor({ role: "FREELANCER", membership: "none" });
}

function openCheckouts(userId: Types.ObjectId) {
  return TransactionModel.find({ user: userId, kind: "SUBSCRIPTION_PAYMENT", status: { $in: ["CREATED", "PENDING"] } }).lean();
}

/** Moves a checkout's creation time back (the model treats createdAt as immutable). */
async function ageCheckout(transactionId: string, ms: number): Promise<void> {
  const tx = await TransactionModel.findById(transactionId).lean();
  if (!tx) throw new Error("no such checkout");
  await TransactionModel.collection.updateOne({ _id: tx._id }, { $set: { createdAt: new Date(tx.createdAt.getTime() - ms) } });
}

/** Razorpay captures the order and its webhooks arrive. */
async function payAndDeliver(orderId: string): Promise<void> {
  await simulator.pay(orderId);
  for (const event of simulator.events(orderId)) await simulator.deliver(event);
}

describe("one open membership checkout per member", () => {
  it("is enforced by the database, not only by the service", async () => {
    const { user } = await unpaidFreelancer();
    await createTransaction({ user: user._id, status: "CREATED", razorpayPaymentId: null, capturedAt: null });
    await expect(createTransaction({ user: user._id, status: "PENDING", razorpayPaymentId: null, capturedAt: null })).rejects.toMatchObject({
      code: 11000,
    });
    // Captured, failed and demo records are not open checkouts.
    await createTransaction({ user: user._id, status: "CAPTURED" });
    await createTransaction({ user: user._id, status: "FAILED", razorpayPaymentId: null, capturedAt: null });
    const { user: other } = await unpaidFreelancer();
    await createTransaction({ user: other._id, status: "CREATED", razorpayPaymentId: null, capturedAt: null });
    expect(await openCheckouts(user._id)).toHaveLength(1);
  });

  it("leaves one open checkout when several start at the same moment", async () => {
    const { actor, user } = await unpaidFreelancer();
    const orders = await Promise.all(Array.from({ length: 4 }, () => createMembershipOrder(actor, { plan: "MONTHLY" })));

    const open = await openCheckouts(user._id);
    expect(open).toHaveLength(1);
    // Same plan and amount: every click was handed the same checkout and Razorpay order.
    expect(new Set(orders.map((order) => order.transactionId))).toEqual(new Set([open[0]?._id.toHexString()]));
    expect(new Set(orders.map((order) => order.orderId))).toEqual(new Set([open[0]?.razorpayOrderId]));
    expect(await TransactionModel.countDocuments({ user: user._id })).toBe(1);
  });

  it("leaves one open checkout when different plans start at the same moment, and replaces the others", async () => {
    const { actor, user } = await unpaidFreelancer();
    const plans = ["MONTHLY", "ANNUAL", "MONTHLY", "ANNUAL"] as const;
    await Promise.all(plans.map((plan) => createMembershipOrder(actor, { plan })));

    const all = await TransactionModel.find({ user: user._id, kind: "SUBSCRIPTION_PAYMENT" }).lean();
    const open = all.filter((tx) => tx.status === "CREATED" || tx.status === "PENDING");
    expect(open).toHaveLength(1);
    for (const replaced of all.filter((tx) => tx.status === "FAILED")) {
      expect(replaced.failureReason).toBe(SUPERSEDED_CHECKOUT_REASON);
      expect(replaced.supersededBy).toBeTruthy();
    }
  });

  it("hands out the open checkout again for the same plan and amount", async () => {
    const { actor, user } = await unpaidFreelancer();
    const first = await createMembershipOrder(actor, { plan: "MONTHLY" });
    const again = await createMembershipOrder(actor, { plan: "MONTHLY" });
    expect(again).toEqual(first);
    expect(await TransactionModel.countDocuments({ user: user._id })).toBe(1);
  });

  it("replaces an open checkout for another plan, one older than 30 minutes, or one with a payment in flight", async () => {
    const { actor, user } = await unpaidFreelancer();
    const monthly = await createMembershipOrder(actor, { plan: "MONTHLY" });
    const annual = await createMembershipOrder(actor, { plan: "ANNUAL" });
    expect(annual.transactionId).not.toBe(monthly.transactionId);
    expect(await TransactionModel.findById(monthly.transactionId).lean()).toMatchObject({
      status: "FAILED",
      failureReason: SUPERSEDED_CHECKOUT_REASON,
    });
    expect((await TransactionModel.findById(monthly.transactionId).lean())?.supersededBy?.toHexString()).toBe(annual.transactionId);

    // Older than the reuse window.
    await ageCheckout(annual.transactionId, CHECKOUT_REUSE_WINDOW_MS + 60_000);
    const fresh = await createMembershipOrder(actor, { plan: "ANNUAL" });
    expect(fresh.transactionId).not.toBe(annual.transactionId);
    expect(fresh.orderId).not.toBe(annual.orderId);
    expect((await TransactionModel.findById(annual.transactionId).lean())?.supersededBy?.toHexString()).toBe(fresh.transactionId);

    // A payment attempt in flight (PENDING) is never handed out again.
    await TransactionModel.updateOne({ _id: fresh.transactionId }, { $set: { status: "PENDING" } });
    const next = await createMembershipOrder(actor, { plan: "ANNUAL" });
    expect(next.transactionId).not.toBe(fresh.transactionId);
    expect(await TransactionModel.findById(fresh.transactionId).lean()).toMatchObject({ status: "FAILED", failureReason: SUPERSEDED_CHECKOUT_REASON });

    expect(await openCheckouts(user._id)).toHaveLength(1);
    // The status page of a replaced checkout says so.
    expect(await getCheckoutStatus(actor, monthly.transactionId)).toMatchObject({ status: "FAILED", superseded: true });
    expect(await getCheckoutStatus(actor, next.transactionId)).toMatchObject({ status: "PENDING", superseded: false });
  });

  it("closes the extra open checkouts of a database written before the index existed (pnpm db:init)", async () => {
    await assertSafeForDestructiveOperation("drop a test index");
    await TransactionModel.collection.dropIndex("one_open_membership_checkout");
    const { user } = await unpaidFreelancer();
    const { user: other } = await unpaidFreelancer();
    try {
      const open = { razorpayPaymentId: null, capturedAt: null };
      const oldest = await createTransaction({ user: user._id, status: "PENDING", ...open });
      const older = await createTransaction({ user: user._id, status: "CREATED", ...open });
      const newest = await createTransaction({ user: user._id, status: "CREATED", ...open });
      const alone = await createTransaction({ user: other._id, status: "CREATED", ...open });
      const captured = await createTransaction({ user: user._id, status: "CAPTURED" });

      expect(await closeExtraOpenCheckouts()).toBe(2);
      for (const replaced of [oldest, older]) {
        const after = await TransactionModel.findById(replaced._id).lean();
        expect(after).toMatchObject({ status: "FAILED", failureReason: SUPERSEDED_CHECKOUT_REASON });
        expect(after?.supersededBy?.toHexString()).toBe(newest._id.toHexString());
      }
      expect((await TransactionModel.findById(newest._id).lean())?.status).toBe("CREATED");
      expect((await TransactionModel.findById(alone._id).lean())?.status).toBe("CREATED");
      expect((await TransactionModel.findById(captured._id).lean())?.status).toBe("CAPTURED");

      // The index can be built now; a second run finds nothing to close.
      await TransactionModel.createIndexes();
      expect(await closeExtraOpenCheckouts()).toBe(0);
      expect(await openCheckouts(user._id)).toHaveLength(1);
    } finally {
      // The later tests need the index whatever happened above.
      await TransactionModel.deleteMany({ user: { $in: [user._id, other._id] } });
      await TransactionModel.createIndexes();
    }
    const indexes = await TransactionModel.collection.indexes();
    expect(indexes.find((index) => index.name === "one_open_membership_checkout")).toMatchObject({ unique: true });
  });
});

describe("payments for replaced or no-longer-eligible checkouts", () => {
  it("grants a late payment for a replaced checkout at the price paid, and flags it for review", async () => {
    const { actor, user } = await unpaidFreelancer();
    const replacedOrder = await createMembershipOrder(actor, { plan: "MONTHLY" });
    const current = await createMembershipOrder(actor, { plan: "ANNUAL" });

    // An old Checkout tab still pays the replaced order: Razorpay captures it.
    await payAndDeliver(replacedOrder.orderId);

    const paid = await TransactionModel.findById(replacedOrder.transactionId).lean();
    expect(paid).toMatchObject({ status: "CAPTURED", amount: 7_900 });
    expect(paid?.review).toMatchObject({ reasons: ["SUPERSEDED_CHECKOUT"], resolvedAt: null });
    const subscription = await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean();
    expect(subscription).toMatchObject({ status: "ACTIVE", plan: "MONTHLY", priceApplied: 7_900 });
    expect(paid?.membership?.periodStart).toEqual(subscription?.currentPeriodStart);
    expect(paid?.membership?.periodEnd).toEqual(subscription?.currentPeriodEnd);
    expect(subscription?.currentPeriodEnd).toEqual(addCalendarMonthsIst(subscription?.currentPeriodStart ?? new Date(0), 1));
    expect(await InvoiceModel.countDocuments({ transaction: paid?._id })).toBe(1);
    // The newer checkout is untouched.
    expect((await TransactionModel.findById(current.transactionId).lean())?.status).toBe("CREATED");

    // /admin/payments shows it until an admin marks it reviewed.
    const admin = actorFromUser(await createAdminUser());
    expect((await getPaymentConfiguration(admin)).paymentsToReview).toBe(1);
    const toReview = await listAdminTransactions(admin, { review: "open", realm: "real" }, { page: 1, pageSize: 20 });
    expect(toReview.items.map((item) => item.id)).toEqual([replacedOrder.transactionId]);
    expect(toReview.items[0]?.needsReview).toBe(true);
    const detail = await getAdminTransaction(admin, replacedOrder.transactionId);
    expect(detail).toMatchObject({ supersededBy: current.transactionId, review: { reasons: ["SUPERSEDED_CHECKOUT"], resolvedAt: null } });
    expect(detail.membershipPeriod).toEqual({
      start: subscription?.currentPeriodStart?.toISOString(),
      end: subscription?.currentPeriodEnd?.toISOString(),
    });

    const result = await markPaymentReviewedAction({ transactionId: replacedOrder.transactionId });
    expect(result).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
    await markPaymentReviewed(admin, replacedOrder.transactionId);
    expect((await getPaymentConfiguration(admin)).paymentsToReview).toBe(0);
    expect((await listAdminTransactions(admin, { review: "open", realm: "real" }, { page: 1, pageSize: 20 })).total).toBe(0);
    const reviewed = await getAdminTransaction(admin, replacedOrder.transactionId);
    expect(reviewed.review).toMatchObject({ resolvedBy: { id: admin.id } });
    expect(reviewed.needsReview).toBe(false);
    expect(await AuditLogModel.countDocuments({ action: "payments.review_resolved", targetId: replacedOrder.transactionId })).toBe(1);
    await expect(markPaymentReviewed(admin, replacedOrder.transactionId)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(markPaymentReviewed(actor, current.transactionId)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(markPaymentReviewed(admin, current.transactionId)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("keeps the introductory price to 2 payments when replaced checkouts are paid at the same time", async () => {
    const { actor, user } = await unpaidFreelancer();
    const orders = [];
    for (let i = 0; i < 3; i += 1) {
      const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
      expect(order.amount).toBe(7_900);
      orders.push(order);
      await ageCheckout(order.transactionId, CHECKOUT_REUSE_WINDOW_MS + 60_000);
    }
    expect(await openCheckouts(user._id)).toHaveLength(1);

    // All three orders are paid at once (three Checkout tabs).
    await Promise.all(orders.map((order) => payAndDeliver(order.orderId)));

    const paid = await TransactionModel.find({ _id: { $in: orders.map((order) => order.transactionId) } }).lean();
    expect(paid.map((tx) => tx.status)).toEqual(["CAPTURED", "CAPTURED", "CAPTURED"]);
    const overLimit = paid.filter((tx) => tx.review?.reasons.includes("INTRO_LIMIT_REACHED"));
    expect(overLimit).toHaveLength(1);
    // Money is never lost: three months granted, one after the other.
    const subscription = await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean();
    expect(subscription).toMatchObject({ status: "ACTIVE", periodsPaid: 3, introPeriodsUsed: 3 });
    const ends = paid.map((tx) => tx.membership?.periodEnd?.getTime() ?? 0).sort((a, b) => a - b);
    expect(new Set(ends).size).toBe(3);
    expect(subscription?.currentPeriodEnd?.getTime()).toBe(ends[2]);
    expect(await InvoiceModel.countDocuments({ user: user._id })).toBe(3);

    // The next checkout is charged the regular price.
    const later = await SubscriptionModel.findOne({ user: user._id }).lean();
    await SubscriptionModel.updateOne({ _id: later?._id }, { $set: { currentPeriodEnd: daysFromNow(10) } });
    expect((await createMembershipOrder(actorFromUser(user), { plan: "MONTHLY" })).amount).toBe(9_900);
  });

  it("keeps the 31-day renewal window when two renewals are paid at the same time", async () => {
    const { user } = await createActor({ role: "FREELANCER" });
    const runningEnd = daysFromNow(20);
    await createSubscription({ user: user._id, currentPeriodEnd: runningEnd });
    const actor = actorFromUser(user);

    // Four renewals started at once leave one checkout.
    const parallel = await Promise.all(Array.from({ length: 4 }, () => createMembershipOrder(actor, { plan: "MONTHLY" })));
    expect(new Set(parallel.map((order) => order.transactionId)).size).toBe(1);
    expect(await openCheckouts(user._id)).toHaveLength(1);

    // A second renewal replaces the first after 30 minutes; both are paid at once.
    const first = parallel[0];
    if (!first) throw new Error("no checkout");
    await ageCheckout(first.transactionId, CHECKOUT_REUSE_WINDOW_MS + 60_000);
    const second = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await Promise.all([payAndDeliver(first.orderId), payAndDeliver(second.orderId)]);

    const paid = await TransactionModel.find({ _id: { $in: [first.transactionId, second.transactionId] } }).lean();
    expect(paid.map((tx) => tx.status)).toEqual(["CAPTURED", "CAPTURED"]);
    // Whichever was fulfilled second found the membership paid beyond the window.
    expect(paid.filter((tx) => tx.review?.reasons.includes("OUTSIDE_RENEWAL_WINDOW"))).toHaveLength(1);
    expect(paid.find((tx) => tx._id.toHexString() === first.transactionId)?.review?.reasons).toContain("SUPERSEDED_CHECKOUT");
    const subscription = await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean();
    expect(subscription?.currentPeriodEnd).toEqual(addCalendarMonthsIst(addCalendarMonthsIst(runningEnd, 1), 1));

    // With the membership paid beyond the window, a new checkout is refused.
    await expect(createMembershipOrder(actorFromUser(user), { plan: "MONTHLY" })).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
