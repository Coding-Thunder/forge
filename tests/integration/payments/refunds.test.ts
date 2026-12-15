import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { razorpayState, resetEnvCache } from "@/lib/env";
import { getMembership } from "@/server/billing/entitlements";
import { AuditLogModel } from "@/server/models/audit-log";
import { InvoiceModel } from "@/server/models/invoice";
import { NotificationModel } from "@/server/models/notification";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { hmacSha256Hex } from "@/server/payments/razorpay";
import {
  createMembershipOrder,
  getMembershipOverview,
  grantComplimentaryMembership,
  revokeMembership,
  verifyMembershipPayment,
} from "@/server/services/billing/membership";
import { addCalendarMonthsIst } from "@/server/services/billing/period";
import { refundTransaction } from "@/server/services/payments/refunds";
import { handleRazorpayWebhook } from "@/server/services/payments/webhooks";
import { createActor, createSubscription, createTransaction, daysFromNow } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { startBillingSimulator, TEST_KEY_ID, TEST_KEY_SECRET, type BillingSimulator } from "../billing/razorpay-harness";

/**
 * Refunds, revocations and complimentary memberships (docs/ARCHITECTURE.md
 * §18, §21, §22), and the rule that Razorpay TEST and LIVE records never mix.
 * Refunds and revocations end access immediately.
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

/** An unpaid account that buys a monthly membership through Checkout. */
async function paidMember(role: "CLIENT" | "FREELANCER" = "FREELANCER") {
  const { actor, user } = await createActor({ role, membership: "none" });
  const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
  const paid = await simulator.pay(order.orderId);
  await verifyMembershipPayment(actor, { orderId: order.orderId, paymentId: paid.paymentId ?? "", signature: paid.signature ?? "" });
  return { actor, user, order, paymentId: paid.paymentId ?? "" };
}

function membershipOf(userId: string, role: "CLIENT" | "FREELANCER" = "FREELANCER") {
  return getMembership({ id: userId, role, isDemo: false });
}

async function staff(role: "ADMIN" | "SUPER_ADMIN") {
  return (await createActor({ role, username: null })).actor;
}

describe("refundTransaction", () => {
  it("refunds a membership payment through Razorpay and ends the membership immediately", async () => {
    const { user, order, paymentId } = await paidMember();
    expect((await membershipOf(user._id.toHexString())).hasAccess).toBe(true);
    const admin = await staff("ADMIN");

    await refundTransaction(admin, order.transactionId, { reason: "Paid twice by mistake" });

    expect(simulator.sim.state.payment(paymentId)).toMatchObject({ status: "refunded", amount_refunded: 7_900 });
    expect((await TransactionModel.findById(order.transactionId).lean())?.status).toBe("REFUNDED");
    const refund = await TransactionModel.findOne({ kind: "REFUND", refundOf: order.transactionId }).lean();
    expect(refund).toMatchObject({ status: "REFUNDED", amount: 7_900, environment: "TEST", provider: "RAZORPAY", notes: "Paid twice by mistake" });
    expect(refund?.razorpayRefundId).toMatch(/^rfnd_/);

    const subscription = await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean();
    expect(subscription).toMatchObject({ status: "EXPIRED", endedReason: "REFUNDED" });
    expect(subscription?.currentPeriodEnd?.getTime()).toBeLessThanOrEqual(Date.now());
    expect(await membershipOf(user._id.toHexString())).toMatchObject({ status: "EXPIRED", hasAccess: false });
    expect((await InvoiceModel.findOne({ transaction: order.transactionId }).lean())?.status).toBe("VOID");

    const audit = await AuditLogModel.findOne({ action: "payments.refund", targetId: order.transactionId }).lean();
    expect(audit?.actor?.toHexString()).toBe(admin.id);
    expect(audit?.metadata).toMatchObject({ full: true, endedMembership: true, source: "admin", amount: 7_900 });
    expect(await NotificationModel.countDocuments({ user: user._id, title: "Your membership payment was refunded" })).toBe(1);

    const processed = simulator.events(order.orderId).find((event) => event.event === "refund.processed");
    if (!processed) throw new Error("no refund.processed event");
    expect(await simulator.deliver(processed)).toEqual({ status: 200, body: { received: true, status: "IGNORED" } });
    expect(await TransactionModel.countDocuments({ kind: "REFUND" })).toBe(1);

    const again = await catchError(refundTransaction(admin, order.transactionId, { reason: "Second attempt" }));
    expect(again).toMatchObject({ code: "CONFLICT", message: "This payment has already been refunded." });
  });

  it("records a refund started in the Razorpay dashboard from the refund.processed webhook, once", async () => {
    const { user, order, paymentId } = await paidMember("CLIENT");
    const response = await fetch(`${simulator.url}/v1/payments/${paymentId}/refund`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${TEST_KEY_ID}:${TEST_KEY_SECRET}`).toString("base64")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    expect(response.status).toBe(200);
    const processed = simulator.events(order.orderId).find((event) => event.event === "refund.processed");
    if (!processed) throw new Error("no refund.processed event");

    expect(await simulator.deliver(processed)).toEqual({ status: 200, body: { received: true, status: "PROCESSED" } });
    expect(await simulator.deliver(processed)).toEqual({ status: 200, body: { received: true, duplicate: true } });
    expect(await TransactionModel.countDocuments({ kind: "REFUND", refundOf: order.transactionId })).toBe(1);
    expect(await membershipOf(user._id.toHexString(), "CLIENT")).toMatchObject({ status: "EXPIRED", hasAccess: false });
    const audit = await AuditLogModel.findOne({ action: "payments.refund", targetId: order.transactionId }).lean();
    expect(audit).toMatchObject({ actor: null });
    expect(audit?.metadata).toMatchObject({ source: "razorpay" });
  });

  it("treats partial refunds from the Razorpay dashboard as a full refund once they add up to the payment", async () => {
    const { user, order, paymentId } = await paidMember();
    const userId = user._id.toHexString();
    const refundEvents = () => simulator.events(order.orderId).filter((event) => event.event === "refund.processed");

    await simulator.refund(paymentId, 3_000);
    const [first] = refundEvents();
    if (!first) throw new Error("no refund.processed event");
    expect(await simulator.deliver(first)).toEqual({ status: 200, body: { received: true, status: "PROCESSED" } });
    expect((await TransactionModel.findById(order.transactionId).lean())?.status).toBe("CAPTURED");
    expect((await InvoiceModel.findOne({ transaction: order.transactionId }).lean())?.status).toBe("PAID");
    expect(await membershipOf(userId)).toMatchObject({ status: "ACTIVE", hasAccess: true });

    await simulator.refund(paymentId);
    const second = refundEvents().at(1);
    if (!second) throw new Error("no second refund.processed event");
    expect(await simulator.deliver(second)).toEqual({ status: 200, body: { received: true, status: "PROCESSED" } });
    const refunds = await TransactionModel.find({ kind: "REFUND", refundOf: order.transactionId }).lean();
    expect(refunds.map((refund) => refund.amount).sort((a, b) => a - b)).toEqual([3_000, 4_900]);
    expect((await TransactionModel.findById(order.transactionId).lean())?.status).toBe("REFUNDED");
    expect((await InvoiceModel.findOne({ transaction: order.transactionId }).lean())?.status).toBe("VOID");
    expect(await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean()).toMatchObject({ status: "EXPIRED", endedReason: "REFUNDED" });
    expect(await membershipOf(userId)).toMatchObject({ status: "EXPIRED", hasAccess: false });
  });

  it("records two partial refunds that arrive at the same time as a full refund", async () => {
    const { order, paymentId } = await paidMember();
    await simulator.refund(paymentId, 2_500);
    await simulator.refund(paymentId);
    const events = simulator.events(order.orderId).filter((event) => event.event === "refund.processed");
    expect(events).toHaveLength(2);

    const responses = await Promise.all(events.map((event) => simulator.deliver(event)));
    for (const response of responses) expect(response).toEqual({ status: 200, body: { received: true, status: "PROCESSED" } });
    expect(await TransactionModel.countDocuments({ kind: "REFUND", refundOf: order.transactionId })).toBe(2);
    expect((await TransactionModel.findById(order.transactionId).lean())?.status).toBe("REFUNDED");
    expect((await InvoiceModel.findOne({ transaction: order.transactionId }).lean())?.status).toBe("VOID");
  });

  it("refuses non-admins, missing reasons, demo payments, unfinished payments and off-platform records", async () => {
    const { order } = await paidMember();
    const { actor: client } = await createActor({ role: "CLIENT" });
    const admin = await staff("ADMIN");

    expect(await catchError(refundTransaction(client, order.transactionId, { reason: "Not mine to refund" }))).toMatchObject({ code: "FORBIDDEN" });
    expect(await catchError(refundTransaction(admin, order.transactionId, { reason: " x " }))).toMatchObject({ code: "VALIDATION" });
    expect(await catchError(refundTransaction(admin, "not-an-id", { reason: "Duplicate payment" }))).toMatchObject({ code: "NOT_FOUND" });

    const demo = await createTransaction({ isDemo: true });
    expect(await catchError(refundTransaction(admin, demo._id.toHexString(), { reason: "Duplicate payment" }))).toMatchObject({
      code: "DEMO_RESTRICTED",
    });
    const open = await createTransaction({ status: "CREATED", razorpayPaymentId: null, capturedAt: null, signatureVerifiedAt: null });
    expect(await catchError(refundTransaction(admin, open._id.toHexString(), { reason: "Duplicate payment" }))).toMatchObject({
      code: "CONFLICT",
      message: "Only captured payments can be refunded.",
    });
    const payout = await createTransaction({
      kind: "WITHDRAWAL_PAYOUT",
      provider: "MANUAL",
      environment: "NONE",
      status: "RECORDED",
      razorpayOrderId: null,
      razorpayPaymentId: null,
    });
    expect(await catchError(refundTransaction(admin, payout._id.toHexString(), { reason: "Duplicate payment" }))).toMatchObject({
      code: "VALIDATION",
    });

    expect((await TransactionModel.findById(order.transactionId).lean())?.status).toBe("CAPTURED");
    expect(await TransactionModel.countDocuments({ kind: "REFUND" })).toBe(0);
  });
});

describe("revokeMembership", () => {
  it("ends a running membership immediately, audited and notified", async () => {
    const { user } = await createActor({ role: "CLIENT" });
    const superAdmin = await staff("SUPER_ADMIN");
    const userId = user._id.toHexString();
    expect((await membershipOf(userId, "CLIENT")).hasAccess).toBe(true);

    await revokeMembership(superAdmin, userId, { reason: "Repeated policy violations" });

    const subscription = await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean();
    expect(subscription).toMatchObject({ status: "EXPIRED", endedReason: "REVOKED" });
    expect(subscription?.revokedBy?.toHexString()).toBe(superAdmin.id);
    expect(await membershipOf(userId, "CLIENT")).toMatchObject({ status: "EXPIRED", hasAccess: false });
    const audit = await AuditLogModel.findOne({ action: "membership.revoke", targetType: "subscription" }).lean();
    expect(audit?.metadata).toMatchObject({ reason: "Repeated policy violations", source: "PAYMENT" });
    expect(await NotificationModel.countDocuments({ user: user._id, type: "SUBSCRIPTION_EXPIRED" })).toBe(1);

    expect(await catchError(revokeMembership(superAdmin, userId, { reason: "Again" }))).toMatchObject({
      code: "CONFLICT",
      message: "This account has no running membership to revoke.",
    });
  });

  it("is for Super Admins only, and only for real member accounts", async () => {
    const { user: member } = await createActor({ role: "FREELANCER" });
    const memberId = member._id.toHexString();
    const superAdmin = await staff("SUPER_ADMIN");

    expect(await catchError(revokeMembership(await staff("ADMIN"), memberId, { reason: "Policy violation" }))).toMatchObject({
      code: "FORBIDDEN",
    });
    const { user: demo } = await createActor({ role: "CLIENT", isDemo: true });
    expect(await catchError(revokeMembership(superAdmin, demo._id.toHexString(), { reason: "Policy violation" }))).toMatchObject({
      code: "DEMO_RESTRICTED",
    });
    const { user: admin } = await createActor({ role: "ADMIN", username: null });
    expect(await catchError(revokeMembership(superAdmin, admin._id.toHexString(), { reason: "Policy violation" }))).toMatchObject({
      code: "VALIDATION",
    });
    expect(await catchError(revokeMembership(superAdmin, "0123456789abcdef01234567", { reason: "Policy violation" }))).toMatchObject({
      code: "NOT_FOUND",
    });
    expect(await catchError(revokeMembership(superAdmin, memberId, { reason: "no" }))).toMatchObject({ code: "VALIDATION" });
    expect((await membershipOf(memberId)).hasAccess).toBe(true);
  });
});

describe("grantComplimentaryMembership", () => {
  it("grants months without a payment, an invoice or revenue, audited and notified", async () => {
    const { user } = await createActor({ role: "FREELANCER", membership: "none" });
    const superAdmin = await staff("SUPER_ADMIN");
    const userId = user._id.toHexString();

    await grantComplimentaryMembership(superAdmin, userId, { months: 3, reason: "Launch partner" });

    const subscription = await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean();
    expect(subscription).toMatchObject({
      status: "ACTIVE",
      source: "COMPLIMENTARY",
      environment: "NONE",
      priceApplied: 0,
      grantNote: "Launch partner",
    });
    expect(subscription?.grantedBy?.toHexString()).toBe(superAdmin.id);
    expect(subscription?.currentPeriodEnd).toEqual(addCalendarMonthsIst(subscription?.currentPeriodStart ?? new Date(0), 3));
    expect((await UserModel.findById(user._id).lean())?.subscription?.toHexString()).toBe(subscription?._id.toHexString());
    expect(await membershipOf(userId)).toMatchObject({ status: "ACTIVE", hasAccess: true, source: "COMPLIMENTARY" });
    expect(await TransactionModel.countDocuments({ user: user._id })).toBe(0);
    expect(await InvoiceModel.countDocuments({ user: user._id })).toBe(0);
    expect(await AuditLogModel.countDocuments({ action: "membership.grant_complimentary" })).toBe(1);
    expect(await NotificationModel.countDocuments({ user: user._id, type: "SUBSCRIPTION_ACTIVATED" })).toBe(1);
  });

  it("extends a running paid period from its end", async () => {
    const { user } = await createActor({ role: "CLIENT" });
    const runningEnd = daysFromNow(10);
    await createSubscription({ user: user._id, currentPeriodEnd: runningEnd });

    await grantComplimentaryMembership(await staff("SUPER_ADMIN"), user._id.toHexString(), { months: 1, reason: "Service credit" });
    const subscription = await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean();
    expect(subscription?.currentPeriodEnd).toEqual(addCalendarMonthsIst(runningEnd, 1));
    expect(subscription?.source).toBe("COMPLIMENTARY");
  });

  it("refuses admins, demo accounts, month counts outside 1 to 24 and missing reasons", async () => {
    const { user } = await createActor({ role: "FREELANCER", membership: "none" });
    const userId = user._id.toHexString();
    const superAdmin = await staff("SUPER_ADMIN");

    expect(await catchError(grantComplimentaryMembership(await staff("ADMIN"), userId, { months: 1, reason: "Service credit" }))).toMatchObject({
      code: "FORBIDDEN",
    });
    for (const months of [0, 25, 1.5]) {
      expect(await catchError(grantComplimentaryMembership(superAdmin, userId, { months, reason: "Service credit" }))).toMatchObject({
        code: "VALIDATION",
      });
    }
    expect(await catchError(grantComplimentaryMembership(superAdmin, userId, { months: 1, reason: "  " }))).toMatchObject({ code: "VALIDATION" });
    const { user: demo } = await createActor({ role: "FREELANCER", isDemo: true });
    expect(
      await catchError(grantComplimentaryMembership(superAdmin, demo._id.toHexString(), { months: 1, reason: "Service credit" })),
    ).toMatchObject({ code: "DEMO_RESTRICTED" });
    expect(await SubscriptionModel.countDocuments({ user: user._id })).toBe(0);
  });
});

describe("TEST and LIVE separation", () => {
  it("counts introductory payments per Razorpay environment", async () => {
    const { actor, user } = await createActor({ role: "FREELANCER", membership: "none" });
    for (let i = 0; i < 2; i += 1) {
      await createTransaction({ user: user._id, amount: 7_900, environment: "LIVE", membership: { plan: "MONTHLY", introApplied: true } });
    }
    expect((await createMembershipOrder(actor, { plan: "MONTHLY" })).amount).toBe(7_900);
  });

  it("does not refund a payment from the other environment", async () => {
    const live = await createTransaction({ environment: "LIVE", membership: { plan: "MONTHLY", introApplied: false } });
    const error = await catchError(refundTransaction(await staff("ADMIN"), live._id.toHexString(), { reason: "Duplicate payment" }));
    expect(error).toMatchObject({ code: "CONFLICT" });
    expect((await TransactionModel.findById(live._id).lean())?.status).toBe("CAPTURED");
  });

  it("never uses live keys outside a real production deployment", async () => {
    const { order } = await paidMember();
    vi.unstubAllEnvs();
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_live_FixtureNotReal1");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "live-secret-fixture-not-real");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "live-webhook-fixture-not-real");
    resetEnvCache();
    expect(razorpayState()).toBe("live-keys-ignored");

    const { actor } = await createActor({ role: "CLIENT", membership: "none" });
    expect(await catchError(createMembershipOrder(actor, { plan: "MONTHLY" }))).toMatchObject({ code: "PAYMENTS_NOT_CONFIGURED" });
    expect((await getMembershipOverview(actor)).checkout).toMatchObject({ open: false, state: "live-keys-ignored" });
    const rawBody = JSON.stringify({ event: "payment.captured", payload: {} });
    const webhook = await handleRazorpayWebhook({
      rawBody,
      signature: hmacSha256Hex("live-webhook-fixture-not-real", rawBody),
      eventId: "evt_LIVEignored00001",
    });
    expect(webhook.status).toBe(503);
    expect(await catchError(refundTransaction(await staff("ADMIN"), order.transactionId, { reason: "Duplicate payment" }))).toMatchObject({
      code: "PAYMENTS_NOT_CONFIGURED",
    });
  });

  it("with live keys in production, TEST checkouts are neither fulfilled nor refunded", async () => {
    const { order, paymentId } = await paidMember();
    const pending = await createTransaction({
      status: "CREATED",
      environment: "TEST",
      razorpayOrderId: "order_TESTpending00001",
      razorpayPaymentId: null,
      capturedAt: null,
      signatureVerifiedAt: null,
      membership: { plan: "MONTHLY", introApplied: true },
    });
    vi.unstubAllEnvs();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION", "false");
    vi.stubEnv("APP_URL", "https://forge.example.test");
    vi.stubEnv("EMAIL_TRANSPORT", "resend");
    vi.stubEnv("RESEND_API_KEY", "re_fixture_not_a_key");
    vi.stubEnv("STORAGE_DRIVER", "s3");
    vi.stubEnv("S3_PUBLIC_URL", "https://files.forge.example.test");
    vi.stubEnv("S3_BUCKET", "forge-fixture");
    vi.stubEnv("S3_ACCESS_KEY", "fixture-access-key");
    vi.stubEnv("S3_SECRET_KEY", "fixture-secret-key");
    vi.stubEnv("CRON_SECRET", "forge-fixture-cron-secret-000001");
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_live_FixtureNotReal1");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "live-secret-fixture-not-real");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "live-webhook-fixture-not-real");
    resetEnvCache();
    expect(razorpayState()).toBe("checkout-closed");

    const rawBody = JSON.stringify({
      event: "payment.captured",
      payload: { payment: { entity: { id: "pay_TESTpending00001", order_id: "order_TESTpending00001", status: "captured" } } },
    });
    const webhook = await handleRazorpayWebhook({
      rawBody,
      signature: hmacSha256Hex("live-webhook-fixture-not-real", rawBody),
      eventId: "evt_TESTunderLIVE001",
    });
    expect(webhook).toEqual({ status: 200, body: { received: true, status: "IGNORED" } });
    expect((await TransactionModel.findById(pending._id).lean())?.status).toBe("CREATED");

    const refund = await catchError(refundTransaction(await staff("ADMIN"), order.transactionId, { reason: "Duplicate payment" }));
    expect(refund).toMatchObject({ code: "CONFLICT" });
    expect(simulator.sim.state.payment(paymentId).amount_refunded).toBe(0);

    const { actor } = await createActor({ role: "CLIENT", membership: "none" });
    expect(await catchError(createMembershipOrder(actor, { plan: "MONTHLY" }))).toMatchObject({
      code: "PAYMENTS_NOT_CONFIGURED",
      message: "Checkout is not open yet.",
    });
  });
});
