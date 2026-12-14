import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getMembership } from "@/server/billing/entitlements";
import { AuditLogModel } from "@/server/models/audit-log";
import { NotificationModel } from "@/server/models/notification";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { createMembershipOrder, grantComplimentaryMembership, verifyMembershipPayment } from "@/server/services/billing/membership";
import { addCalendarMonthsIst } from "@/server/services/billing/period";
import { recordProviderRefund, refundTransaction } from "@/server/services/payments/refunds";
import { actorFromUser, createActor, createSubscription, createTransaction, daysFromNow } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { startBillingSimulator, type BillingSimulator } from "../billing/razorpay-harness";

/**
 * What a membership refund does (docs/ARCHITECTURE.md §21, /refund-policy,
 * /terms, docs/RAZORPAY.md): a partial refund keeps access; a full refund
 * removes exactly the period that payment bought (recorded on the payment at
 * fulfilment). An unstarted prepaid renewal disappears and the end moves back;
 * for the running period the rest of it goes, and access ends at once when
 * nothing follows it; time after it (a later paid period, complimentary days
 * a Super Admin granted) stays.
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

const SECOND = 1000;
const MONTH_TOLERANCE = 5 * SECOND;

type Member = Awaited<ReturnType<typeof createActor>>;

/** Buys one monthly period through Checkout (starting now, or after the running period). */
async function buyMonth(member: Member) {
  const actor = actorFromUser(member.user);
  const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
  const paid = await simulator.pay(order.orderId);
  await verifyMembershipPayment(actor, { orderId: order.orderId, paymentId: paid.paymentId ?? "", signature: paid.signature ?? "" });
  const tx = await TransactionModel.findById(order.transactionId).orFail().lean();
  const start = tx.membership?.periodStart;
  const end = tx.membership?.periodEnd;
  if (!start || !end) throw new Error("the payment's period was not recorded");
  return { transactionId: order.transactionId, paymentId: paid.paymentId ?? "", start, end };
}

async function subscriptionOf(member: Member) {
  return SubscriptionModel.findOne({ user: member.user._id, isDemo: false }).orFail().lean();
}

async function staff(role: "ADMIN" | "SUPER_ADMIN") {
  return (await createActor({ role, username: null })).actor;
}

/** Asserts `actual` is `expected` give or take the few seconds a test takes. */
function expectAbout(actual: Date | null | undefined, expected: number): void {
  expect(actual).toBeInstanceOf(Date);
  expect(Math.abs((actual?.getTime() ?? 0) - expected)).toBeLessThan(MONTH_TOLERANCE);
}

describe("membership refunds", () => {
  it("keeps access after a partial refund", async () => {
    const member = await createActor({ role: "FREELANCER", membership: "none" });
    const period = await buyMonth(member);
    await simulator.refund(period.paymentId, 2_000);
    const processed = simulator.events((await TransactionModel.findById(period.transactionId).orFail().lean()).razorpayOrderId ?? "")
      .filter((event) => event.event === "refund.processed")
      .at(0);
    if (!processed) throw new Error("no refund.processed event");
    await simulator.deliver(processed);

    expect((await TransactionModel.findById(period.transactionId).lean())?.status).toBe("CAPTURED");
    const subscription = await subscriptionOf(member);
    expect(subscription).toMatchObject({ status: "ACTIVE" });
    expect(subscription.currentPeriodEnd).toEqual(period.end);
  });

  it("ends access at once when the refunded payment bought the running period and nothing follows it", async () => {
    const member = await createActor({ role: "CLIENT", membership: "none" });
    const period = await buyMonth(member);
    const before = Date.now();
    await refundTransaction(await staff("ADMIN"), period.transactionId, { reason: "Paid by mistake" });

    const subscription = await subscriptionOf(member);
    expect(subscription).toMatchObject({ status: "EXPIRED", endedReason: "REFUNDED" });
    expect(subscription.currentPeriodEnd?.getTime()).toBeGreaterThanOrEqual(before);
    expect(await getMembership({ id: member.user._id.toHexString(), role: "CLIENT", isDemo: false })).toMatchObject({ hasAccess: false });
    expect(await NotificationModel.findOne({ user: member.user._id, type: "SUBSCRIPTION_EXPIRED" }).lean()).toMatchObject({
      title: "Your membership payment was refunded",
    });
    const audit = await AuditLogModel.findOne({ action: "payments.refund", targetId: period.transactionId }).lean();
    expect(audit?.metadata).toMatchObject({ membershipEffect: "ENDED", endedMembership: true });
  });

  it("removes a prepaid renewal that has not started and moves the end back", async () => {
    const member = await createActor({ role: "FREELANCER", membership: "none" });
    const first = await buyMonth(member);
    const renewal = await buyMonth(member);
    expect(renewal.start).toEqual(first.end);
    expect((await subscriptionOf(member)).currentPeriodEnd).toEqual(renewal.end);

    await refundTransaction(await staff("ADMIN"), renewal.transactionId, { reason: "Renewed twice" });

    const subscription = await subscriptionOf(member);
    expect(subscription).toMatchObject({ status: "ACTIVE", periodsPaid: 1 });
    expect(subscription.currentPeriodEnd).toEqual(first.end);
    expect(subscription.currentPeriodStart).toEqual(first.start);
    expect(subscription.lastTransaction?.toHexString()).toBe(first.transactionId);
    const notice = await NotificationModel.findOne({ user: member.user._id, title: "Your membership payment was refunded" }).lean();
    expect(notice?.type).toBe("ACCOUNT_UPDATED");
    expect(notice?.body).toContain("so your membership now ends on");
    const audit = await AuditLogModel.findOne({ action: "payments.refund", targetId: renewal.transactionId }).lean();
    expect(audit?.metadata).toMatchObject({ membershipEffect: "SHORTENED", endedMembership: false });
  });

  it("removes the rest of the running period and starts the prepaid renewal now", async () => {
    const member = await createActor({ role: "FREELANCER", membership: "none" });
    const first = await buyMonth(member);
    const renewal = await buyMonth(member);
    const renewalLength = renewal.end.getTime() - renewal.start.getTime();

    const refundedAt = Date.now();
    await refundTransaction(await staff("ADMIN"), first.transactionId, { reason: "Refund the first month" });

    const subscription = await subscriptionOf(member);
    expect(subscription.status).toBe("ACTIVE");
    expectAbout(subscription.currentPeriodStart, refundedAt);
    expectAbout(subscription.currentPeriodEnd, refundedAt + renewalLength);
  });

  it("keeps complimentary days a Super Admin granted after the refunded period", async () => {
    const member = await createActor({ role: "CLIENT", membership: "none" });
    const paid = await buyMonth(member);
    await grantComplimentaryMembership(await staff("SUPER_ADMIN"), member.user._id.toHexString(), { months: 1, reason: "Service credit" });
    const granted = await subscriptionOf(member);
    expect(granted.currentPeriodEnd).toEqual(addCalendarMonthsIst(paid.end, 1));
    const complimentaryLength = (granted.currentPeriodEnd?.getTime() ?? 0) - paid.end.getTime();

    const refundedAt = Date.now();
    await refundTransaction(await staff("ADMIN"), paid.transactionId, { reason: "Refund the paid month" });

    const subscription = await subscriptionOf(member);
    expect(subscription).toMatchObject({ status: "ACTIVE", source: "COMPLIMENTARY" });
    expectAbout(subscription.currentPeriodEnd, refundedAt + complimentaryLength);
  });

  it("keeps complimentary days granted before a paid renewal that is refunded", async () => {
    const member = await createActor({ role: "FREELANCER", membership: "none" });
    await grantComplimentaryMembership(await staff("SUPER_ADMIN"), member.user._id.toHexString(), { months: 1, reason: "Launch partner" });
    const complimentaryEnd = (await subscriptionOf(member)).currentPeriodEnd;
    const paid = await buyMonth(member);
    expect(paid.start).toEqual(complimentaryEnd);

    await refundTransaction(await staff("ADMIN"), paid.transactionId, { reason: "Changed their mind" });

    const subscription = await subscriptionOf(member);
    expect(subscription.status).toBe("ACTIVE");
    expect(subscription.currentPeriodEnd).toEqual(complimentaryEnd);
  });

  it("changes nothing when the refunded payment's period has already ended", async () => {
    const member = await createActor({ role: "FREELANCER", membership: "none" });
    await createSubscription({ user: member.user._id, currentPeriodEnd: daysFromNow(10) });
    const old = await createTransaction({
      user: member.user._id,
      amount: 9_900,
      membership: { plan: "MONTHLY", introApplied: false, periodStart: daysFromNow(-80), periodEnd: daysFromNow(-50) },
    });
    const before = await subscriptionOf(member);

    expect(await recordProviderRefund({ id: "rfnd_testPeriodOver01", paymentId: old.razorpayPaymentId ?? "", amount: 9_900 })).toBe(true);

    expect((await TransactionModel.findById(old._id).lean())?.status).toBe("REFUNDED");
    const after = await subscriptionOf(member);
    expect(after.status).toBe("ACTIVE");
    expect(after.currentPeriodEnd).toEqual(before.currentPeriodEnd);
  });

  it("ends access at once for a payment captured before periods were recorded", async () => {
    const member = await createActor({ role: "CLIENT", membership: "none" });
    await createSubscription({ user: member.user._id, currentPeriodEnd: daysFromNow(20) });
    const legacy = await createTransaction({ user: member.user._id, amount: 9_900, membership: { plan: "MONTHLY", introApplied: false } });

    await recordProviderRefund({ id: "rfnd_testLegacy0001", paymentId: legacy.razorpayPaymentId ?? "", amount: 9_900 });

    expect(await subscriptionOf(member)).toMatchObject({ status: "EXPIRED", endedReason: "REFUNDED" });
  });
});
