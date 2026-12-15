import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { getMembership } from "@/server/billing/entitlements";
import { EmailOutboxModel } from "@/server/models/email-outbox";
import { InvoiceModel } from "@/server/models/invoice";
import { NotificationModel } from "@/server/models/notification";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { WebhookEventModel } from "@/server/models/webhook-event";
import { hmacSha256Hex } from "@/server/payments/razorpay";
import {
  createMembershipOrder,
  getCheckoutStatus,
  getMembershipOverview,
  inspectMembershipCheckout,
  reportCheckoutFailure,
  verifyMembershipPayment,
} from "@/server/services/billing/membership";
import { addCalendarMonthsIst } from "@/server/services/billing/period";
import { UNVERIFIED_PAYMENT_REASON } from "@/server/services/payments/fulfilment";
import { actorFromUser, createActor, createPlatformSettings, createSubscription, createTransaction, daysFromNow } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { startBillingSimulator, TEST_KEY_ID, TEST_KEY_SECRET, type BillingSimulator } from "./razorpay-harness";

/**
 * Membership checkout end to end against the in-process Razorpay simulator
 * (docs/ARCHITECTURE.md §18, §21): server-side prices, verification before
 * activation, provider cross-checks, idempotent fulfilment and the webhook.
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

async function unpaidFreelancer(overrides: Parameters<typeof createActor>[0] = {}) {
  return createActor({ role: "FREELANCER", membership: "none", ...overrides });
}

async function membershipOf(userId: string) {
  return getMembership({ id: userId, role: "FREELANCER", isDemo: false });
}

describe("createMembershipOrder", () => {
  it("charges the introductory monthly price from the settings and records a CREATED checkout", async () => {
    const { actor } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });

    expect(order).toMatchObject({ amount: 7_900, currency: "INR", keyId: TEST_KEY_ID, testMode: true, description: "FORGE membership, 1 month" });
    const providerOrder = simulator.sim.state.order(order.orderId);
    expect(providerOrder).toMatchObject({ amount: 7_900, currency: "INR", receipt: order.transactionId });
    expect(providerOrder.notes).toMatchObject({ userId: actor.id, plan: "MONTHLY" });

    const tx = await TransactionModel.findById(order.transactionId).lean();
    expect(tx).toMatchObject({ status: "CREATED", kind: "SUBSCRIPTION_PAYMENT", environment: "TEST", amount: 7_900, razorpayOrderId: order.orderId });
    expect(tx?.membership).toEqual({ plan: "MONTHLY", introApplied: true });
    expect((await membershipOf(actor.id)).status).toBe("PENDING");
  });

  it("follows the settings: the annual price, and the regular price once the intro payments are used", async () => {
    await createPlatformSettings({ pricing: { annual: 89_900 } });
    const { actor, user } = await unpaidFreelancer();
    expect((await createMembershipOrder(actor, { plan: "ANNUAL" })).amount).toBe(89_900);

    for (let i = 0; i < 2; i += 1) {
      await createTransaction({ user: user._id, amount: 7_900, membership: { plan: "MONTHLY", introApplied: true } });
    }
    expect((await createMembershipOrder(actor, { plan: "MONTHLY" })).amount).toBe(9_900);
  });

  it("counts refunded introductory payments as used, so a refund cannot reset the offer", async () => {
    const { actor, user } = await unpaidFreelancer();
    await createTransaction({ user: user._id, amount: 7_900, status: "REFUNDED", membership: { plan: "MONTHLY", introApplied: true } });
    await createTransaction({ user: user._id, amount: 7_900, status: "REFUNDED", membership: { plan: "MONTHLY", introApplied: true } });
    expect((await createMembershipOrder(actor, { plan: "MONTHLY" })).amount).toBe(9_900);
  });

  it("adds tax on top when the settings say prices exclude it", async () => {
    await createPlatformSettings({ billing: { taxRatePercent: 18, pricesIncludeTax: false } });
    const { actor } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    expect(order.amount).toBe(7_900 + 1_422);
    const tx = await TransactionModel.findById(order.transactionId).lean();
    expect(tx?.breakdown).toMatchObject({ subtotal: 7_900, tax: 1_422, taxLabel: "Tax 18%" });
  });

  it("refuses while payments are not configured and creates nothing", async () => {
    vi.unstubAllEnvs();
    resetEnvCache();
    const { actor } = await unpaidFreelancer();
    await expect(createMembershipOrder(actor, { plan: "MONTHLY" })).rejects.toMatchObject({ code: "PAYMENTS_NOT_CONFIGURED" });
    expect(await TransactionModel.countDocuments({ user: actor.id })).toBe(0);
    const overview = await getMembershipOverview(actor);
    expect(overview.checkout).toMatchObject({ open: false, state: "not-configured", message: "Payments are not configured yet." });
    expect(overview.paymentsConfigured).toBe(false);
  });

  it("refuses unverified email addresses, demo accounts and staff", async () => {
    const { actor: unverified } = await unpaidFreelancer({ emailVerified: false });
    await expect(createMembershipOrder(unverified, { plan: "MONTHLY" })).rejects.toMatchObject({ code: "EMAIL_NOT_VERIFIED" });

    const { actor: demo } = await createActor({ role: "CLIENT", isDemo: true });
    await expect(createMembershipOrder(demo, { plan: "MONTHLY" })).rejects.toMatchObject({ code: "DEMO_RESTRICTED" });

    const { actor: admin } = await createActor({ role: "ADMIN" });
    await expect(createMembershipOrder(admin, { plan: "MONTHLY" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await TransactionModel.countDocuments({})).toBe(0);
  });

  it("opens renewal only in the last 31 days of a running period", async () => {
    const { user } = await createActor({ role: "CLIENT" });
    await createSubscription({ user: user._id, currentPeriodEnd: daysFromNow(60) });
    const early = actorFromUser(user);
    await expect(createMembershipOrder(early, { plan: "MONTHLY" })).rejects.toMatchObject({ code: "CONFLICT" });

    await SubscriptionModel.updateOne({ user: user._id }, { $set: { currentPeriodEnd: daysFromNow(20) } });
    await expect(createMembershipOrder(actorFromUser(user), { plan: "MONTHLY" })).resolves.toMatchObject({ amount: expect.any(Number) });
  });
});

describe("verifyMembershipPayment", () => {
  it("activates the membership after a verified, captured payment, with an invoice and a notification", async () => {
    const { actor, user } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    const paid = await simulator.pay(order.orderId);

    const result = await verifyMembershipPayment(actor, { orderId: order.orderId, paymentId: paid.paymentId ?? "", signature: paid.signature ?? "" });
    expect(result).toEqual({ status: "ACTIVE", transactionId: order.transactionId });

    const tx = await TransactionModel.findById(order.transactionId).lean();
    expect(tx).toMatchObject({ status: "CAPTURED", razorpayPaymentId: paid.paymentId });
    const subscription = await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean();
    expect(subscription).toMatchObject({ status: "ACTIVE", source: "PAYMENT", environment: "TEST", plan: "MONTHLY", periodsPaid: 1, introPeriodsUsed: 1 });
    const start = subscription?.currentPeriodStart ?? new Date(0);
    expect(subscription?.currentPeriodEnd).toEqual(addCalendarMonthsIst(start, 1));
    expect((await UserModel.findById(user._id).lean())?.subscription?.toHexString()).toBe(subscription?._id.toHexString());

    const invoices = await InvoiceModel.find({ transaction: tx?._id }).lean();
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({ total: 7_900, environment: "TEST", status: "PAID" });
    expect(invoices[0]?.number).toMatch(/^FORGE-\d{4}-000001$/);
    expect(await NotificationModel.countDocuments({ user: user._id, type: "SUBSCRIPTION_ACTIVATED" })).toBe(1);
    // The receipt quotes Razorpay's payment id, which the refund policy asks for.
    const receipts = await EmailOutboxModel.find({ to: user.email, category: "BILLING" }).lean();
    expect(receipts).toHaveLength(1);
    expect(receipts[0]?.subject).toBe(`Receipt ${invoices[0]?.number}`);
    expect(paid.paymentId).toMatch(/^pay_/);
    expect(receipts[0]?.text).toContain(`Razorpay payment: ${paid.paymentId}`);

    const status = await getCheckoutStatus(actor, order.transactionId);
    expect(status).toMatchObject({ status: "CAPTURED", invoiceId: invoices[0]?._id.toHexString(), testMode: true });
    expect(status.membership.status).toBe("ACTIVE");
  });

  it("extends a running membership from its end, and verifying twice changes nothing", async () => {
    const { user } = await createActor({ role: "FREELANCER" });
    const runningEnd = daysFromNow(10);
    await createSubscription({ user: user._id, currentPeriodEnd: runningEnd });
    const actor = actorFromUser(user);
    const order = await createMembershipOrder(actor, { plan: "ANNUAL" });
    const paid = await simulator.pay(order.orderId);
    const input = { orderId: order.orderId, paymentId: paid.paymentId ?? "", signature: paid.signature ?? "" };

    await verifyMembershipPayment(actor, input);
    await verifyMembershipPayment(actor, input);
    const subscription = await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean();
    expect(subscription?.currentPeriodEnd).toEqual(addCalendarMonthsIst(runningEnd, 12));
    expect(await InvoiceModel.countDocuments({ user: user._id })).toBe(1);
  });

  it("refuses an invalid signature and grants nothing", async () => {
    const { actor } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    const forged = await simulator.pay(order.orderId, "invalid_signature");
    await expect(
      verifyMembershipPayment(actor, { orderId: order.orderId, paymentId: forged.paymentId ?? "", signature: forged.signature ?? "" }),
    ).rejects.toMatchObject({ code: "PAYMENT_VERIFICATION_FAILED" });
    // Razorpay holds no payment for the order, so the checkout is closed as not verified.
    expect(await TransactionModel.findById(order.transactionId).lean()).toMatchObject({ status: "FAILED", failureReason: UNVERIFIED_PAYMENT_REASON });
    expect((await membershipOf(actor.id)).hasAccess).toBe(false);
  });

  it("grants nothing for a wrong signature on a real payment, and waits for the webhook instead", async () => {
    const { actor, user } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    const paid = await simulator.pay(order.orderId);

    await expect(
      verifyMembershipPayment(actor, { orderId: order.orderId, paymentId: paid.paymentId ?? "", signature: "0".repeat(64) }),
    ).resolves.toEqual({ status: "PENDING", transactionId: order.transactionId });
    const pending = await TransactionModel.findById(order.transactionId).lean();
    expect(pending?.status).toBe("PENDING");
    expect(pending?.razorpayPaymentId ?? null).toBeNull();
    expect(await InvoiceModel.countDocuments({ user: user._id })).toBe(0);
    expect(await membershipOf(actor.id)).toMatchObject({ status: "PENDING", hasAccess: false });

    for (const event of simulator.events(order.orderId)) await simulator.deliver(event);
    expect((await membershipOf(actor.id)).status).toBe("ACTIVE");
    expect(await InvoiceModel.countDocuments({ user: user._id })).toBe(1);
  });

  it("never reveals or fulfils another user's checkout", async () => {
    const { actor: owner } = await unpaidFreelancer();
    const { actor: other } = await unpaidFreelancer();
    const order = await createMembershipOrder(owner, { plan: "MONTHLY" });
    const paid = await simulator.pay(order.orderId);
    const input = { orderId: order.orderId, paymentId: paid.paymentId ?? "", signature: paid.signature ?? "" };
    await expect(verifyMembershipPayment(other, input)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(getCheckoutStatus(other, order.transactionId)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await membershipOf(other.id)).hasAccess).toBe(false);
    expect((await TransactionModel.findById(order.transactionId).lean())?.status).toBe("CREATED");
  });

  it("grants nothing when Razorpay's records do not match the checkout", async () => {
    const { actor } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    const paid = await simulator.pay(order.orderId);
    const input = { orderId: order.orderId, paymentId: paid.paymentId ?? "", signature: paid.signature ?? "" };

    await TransactionModel.updateOne({ _id: order.transactionId }, { $set: { amount: 100 } });
    await expect(verifyMembershipPayment(actor, input)).rejects.toMatchObject({ code: "PAYMENT_VERIFICATION_FAILED" });
    await TransactionModel.updateOne({ _id: order.transactionId }, { $set: { amount: 7_900 } });

    const providerOrder = simulator.sim.state.order(order.orderId);
    const notes = { ...(providerOrder.notes as Record<string, string>) };
    providerOrder.notes = { ...notes, userId: "65f0c0ffee0000000000abcd" };
    await expect(verifyMembershipPayment(actor, input)).rejects.toMatchObject({ code: "PAYMENT_VERIFICATION_FAILED" });
    // An order without the payer's id is never accepted either.
    providerOrder.notes = Object.fromEntries(Object.entries(notes).filter(([key]) => key !== "userId"));
    await expect(verifyMembershipPayment(actor, input)).rejects.toMatchObject({ code: "PAYMENT_VERIFICATION_FAILED" });
    providerOrder.notes = { ...notes, userId: actor.id };

    // A correctly signed pair whose payment belongs to another order (a replayed payment id). The
    // other order is another member's: a member has one open checkout at a time (§21).
    const { actor: otherMember } = await unpaidFreelancer();
    const otherOrder = await createMembershipOrder(otherMember, { plan: "MONTHLY" });
    const otherPayment = await simulator.pay(otherOrder.orderId);
    const otherPaymentId = otherPayment.paymentId ?? "";
    const signature = hmacSha256Hex(TEST_KEY_SECRET, `${order.orderId}|${otherPaymentId}`);
    await expect(verifyMembershipPayment(actor, { orderId: order.orderId, paymentId: otherPaymentId, signature })).rejects.toMatchObject({
      code: "PAYMENT_VERIFICATION_FAILED",
    });

    expect((await TransactionModel.findById(order.transactionId).lean())?.status).toBe("CREATED");
    expect((await membershipOf(actor.id)).hasAccess).toBe(false);
  });

  it("captures a payment that is only authorized before activating", async () => {
    const { actor } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    const configured = await fetch(`${simulator.url}/sim/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: { orderId: order.orderId }, autoCapture: false }),
    });
    expect(configured.ok).toBe(true);
    const paid = await simulator.pay(order.orderId);
    expect(simulator.sim.state.payment(paid.paymentId ?? "").status).toBe("authorized");

    const result = await verifyMembershipPayment(actor, { orderId: order.orderId, paymentId: paid.paymentId ?? "", signature: paid.signature ?? "" });
    expect(result.status).toBe("ACTIVE");
    expect(simulator.sim.state.payment(paid.paymentId ?? "").status).toBe("captured");
  });

  it("keeps a pending payment pending until Razorpay confirms it through the webhook", async () => {
    const { actor } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    const pending = await simulator.pay(order.orderId, "pending");

    await expect(inspectMembershipCheckout(actor, { orderId: order.orderId })).resolves.toEqual({ outcome: "PENDING", transactionId: order.transactionId });
    expect((await TransactionModel.findById(order.transactionId).lean())?.status).toBe("PENDING");
    expect((await membershipOf(actor.id)).status).toBe("PENDING");
    expect((await getCheckoutStatus(actor, order.transactionId)).status).toBe("PENDING");

    await fetch(`${simulator.url}/sim/payments/${pending.paymentId}/complete`, { method: "POST" });
    for (const event of simulator.events(order.orderId)) await simulator.deliver(event);
    expect((await membershipOf(actor.id)).status).toBe("ACTIVE");
  });

  it("closes a checkout without a payment as not paid", async () => {
    const { actor } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await expect(inspectMembershipCheckout(actor, { orderId: order.orderId })).resolves.toMatchObject({ outcome: "NOT_PAID" });
    const tx = await TransactionModel.findById(order.transactionId).lean();
    expect(tx).toMatchObject({ status: "FAILED", failureReason: "Checkout was closed before a payment was made." });
    expect((await membershipOf(actor.id)).status).toBe("FAILED");
  });

  it("activates after a failed attempt followed by a successful one on the same order", async () => {
    const { actor } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await simulator.pay(order.orderId, "fail");
    await reportCheckoutFailure(actor, { orderId: order.orderId, reason: "Payment failed because the bank declined it." });
    expect((await membershipOf(actor.id)).status).toBe("FAILED");
    for (const event of simulator.events(order.orderId)) await simulator.deliver(event);

    const paid = await simulator.pay(order.orderId);
    const result = await verifyMembershipPayment(actor, { orderId: order.orderId, paymentId: paid.paymentId ?? "", signature: paid.signature ?? "" });
    expect(result.status).toBe("ACTIVE");
    expect((await TransactionModel.findById(order.transactionId).lean())).toMatchObject({ status: "CAPTURED", failureReason: null });
  });

  it("keeps the checkout pending while a retry after a failed attempt may still complete", async () => {
    const { actor } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await simulator.pay(order.orderId, "fail");
    await reportCheckoutFailure(actor, { orderId: order.orderId, reason: "Payment failed because the bank declined it." });
    for (const event of simulator.events(order.orderId)) await simulator.deliver(event);
    expect((await membershipOf(actor.id)).status).toBe("FAILED");
    const delivered = simulator.events(order.orderId).length;

    const retry = await simulator.pay(order.orderId, "pending");
    await expect(inspectMembershipCheckout(actor, { orderId: order.orderId })).resolves.toEqual({ outcome: "PENDING", transactionId: order.transactionId });
    expect(await TransactionModel.findById(order.transactionId).lean()).toMatchObject({ status: "PENDING", failureReason: null });
    expect(await membershipOf(actor.id)).toMatchObject({ status: "PENDING", hasAccess: false });
    expect((await SubscriptionModel.findOne({ user: actor.id, isDemo: false }).lean())?.status).toBe("PENDING");

    await fetch(`${simulator.url}/sim/payments/${retry.paymentId}/complete`, { method: "POST" });
    for (const event of simulator.events(order.orderId).slice(delivered)) await simulator.deliver(event);
    expect((await membershipOf(actor.id)).status).toBe("ACTIVE");
  });

  it("closes the checkout with Razorpay's reason when the only attempt failed", async () => {
    const { actor } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await simulator.pay(order.orderId, "fail");
    await expect(inspectMembershipCheckout(actor, { orderId: order.orderId })).resolves.toEqual({ outcome: "NOT_PAID", transactionId: order.transactionId });
    const tx = await TransactionModel.findById(order.transactionId).lean();
    expect(tx?.status).toBe("FAILED");
    expect(tx?.failureReason).not.toBe("Checkout was closed before a payment was made.");
    expect((await membershipOf(actor.id)).status).toBe("FAILED");
  });
});

describe("the checkout callback racing the webhook", () => {
  it("fulfils exactly once", async () => {
    const { actor, user } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    const paid = await simulator.pay(order.orderId);
    const events = simulator.events(order.orderId);
    expect(events.map((event) => event.event).sort()).toEqual(["order.paid", "payment.authorized", "payment.captured"]);

    const results = await Promise.all([
      verifyMembershipPayment(actor, { orderId: order.orderId, paymentId: paid.paymentId ?? "", signature: paid.signature ?? "" }),
      ...events.map((event) => simulator.deliver(event)),
    ]);
    expect(results[0]).toMatchObject({ status: "ACTIVE" });
    for (const response of results.slice(1)) expect(response).toMatchObject({ status: 200 });

    expect(await InvoiceModel.countDocuments({ user: user._id })).toBe(1);
    expect(await NotificationModel.countDocuments({ user: user._id, type: "SUBSCRIPTION_ACTIVATED" })).toBe(1);
    const subscription = await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean();
    expect(subscription?.periodsPaid).toBe(1);
    expect(subscription?.currentPeriodEnd).toEqual(addCalendarMonthsIst(subscription?.currentPeriodStart ?? new Date(0), 1));
    expect(await WebhookEventModel.countDocuments({ status: { $in: ["PROCESSED", "IGNORED"] } })).toBe(3);
  });

  it("treats a repeated event as a duplicate", async () => {
    const { actor } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await simulator.pay(order.orderId);
    const captured = simulator.events(order.orderId).find((event) => event.event === "payment.captured");
    if (!captured) throw new Error("no payment.captured event");

    await expect(simulator.deliver(captured)).resolves.toMatchObject({ status: 200, body: { received: true } });
    await expect(simulator.deliver(captured)).resolves.toEqual({ status: 200, body: { received: true, duplicate: true } });
    expect(await WebhookEventModel.countDocuments({ eventId: captured.id })).toBe(1);
    expect(await InvoiceModel.countDocuments({})).toBe(1);
  });
});
