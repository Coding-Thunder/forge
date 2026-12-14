import type { Types } from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { recheckMembershipPaymentAction } from "@/server/actions/billing";
import { InvoiceModel } from "@/server/models/invoice";
import { MilestoneModel } from "@/server/models/milestone";
import { NotificationModel } from "@/server/models/notification";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { razorpayApi } from "@/server/payments/razorpay";
import { runMaintenance } from "@/server/services/billing/maintenance";
import { createMembershipOrder, recheckMembershipPayment, verifyMembershipPayment } from "@/server/services/billing/membership";
import { createMilestonePaymentOrder } from "@/server/services/payments/milestones";
import {
  RECONCILE_MAX_AGE_MS,
  RECONCILE_MIN_AGE_MS,
  reconcilePendingPayments,
} from "@/server/services/payments/reconciliation";
import { actorFromUser, createActor, createContract, createMilestone } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { createPasswordUser, signIn } from "../auth/helpers";
import { startBillingSimulator, type BillingSimulator } from "../billing/razorpay-harness";

/**
 * Payment reconciliation (docs/ARCHITECTURE.md §21): when Razorpay's webhook
 * never arrives, the hourly job and "Check again" ask Razorpay (here the
 * in-process simulator, never the real API) for the order's payments and
 * settle the checkout through the same idempotent path as the webhook.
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

const MINUTE = 60 * 1000;

async function unpaidFreelancer() {
  return createActor({ role: "FREELANCER", membership: "none" });
}

/** Moves a checkout's creation time back (the model treats createdAt as immutable). */
async function age(transactionId: string | Types.ObjectId, ms: number): Promise<void> {
  const tx = await TransactionModel.findById(transactionId).lean();
  if (!tx) throw new Error("no such checkout");
  await TransactionModel.collection.updateOne({ _id: tx._id }, { $set: { createdAt: new Date(tx.createdAt.getTime() - ms) } });
}

/** Leaves this order's payments authorized (not captured) in the simulator. */
async function withoutAutoCapture(orderId: string): Promise<void> {
  const response = await fetch(`${simulator.url}/sim/config`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scope: { orderId }, autoCapture: false }),
  });
  expect(response.ok).toBe(true);
}

describe("reconcilePendingPayments (hourly job)", () => {
  it("fulfils a captured payment whose webhook never arrived", async () => {
    const { actor, user } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await simulator.pay(order.orderId); // captured at Razorpay; no webhook delivered, no verify call
    await age(order.transactionId, 11 * MINUTE);

    expect(await reconcilePendingPayments()).toBe(1);

    const tx = await TransactionModel.findById(order.transactionId).lean();
    expect(tx).toMatchObject({ status: "CAPTURED" });
    expect(tx?.lastReconciledAt).toBeInstanceOf(Date);
    expect(tx?.review ?? null).toBeNull();
    expect(await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean()).toMatchObject({ status: "ACTIVE" });
    expect(await InvoiceModel.countDocuments({ user: user._id })).toBe(1);
    expect(await NotificationModel.countDocuments({ user: user._id, type: "SUBSCRIPTION_ACTIVATED" })).toBe(1);
    // Nothing left to do on the next run.
    expect(await reconcilePendingPayments()).toBe(0);
  });

  it("captures an authorized payment, then fulfils it", async () => {
    const { actor, user } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await withoutAutoCapture(order.orderId);
    const paid = await simulator.pay(order.orderId);
    expect(simulator.sim.state.payment(paid.paymentId ?? "").status).toBe("authorized");
    await age(order.transactionId, 11 * MINUTE);

    expect(await reconcilePendingPayments()).toBe(1);

    expect(simulator.sim.state.payment(paid.paymentId ?? "").status).toBe("captured");
    expect(await TransactionModel.findById(order.transactionId).lean()).toMatchObject({ status: "CAPTURED", razorpayPaymentId: paid.paymentId });
    expect((await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean())?.status).toBe("ACTIVE");
  });

  it("fails a checkout whose only payment failed, and tells the member", async () => {
    const { actor, user } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await simulator.pay(order.orderId, "fail");
    await age(order.transactionId, 11 * MINUTE);

    expect(await reconcilePendingPayments()).toBe(1);

    const tx = await TransactionModel.findById(order.transactionId).lean();
    expect(tx?.status).toBe("FAILED");
    expect(tx?.failureReason).toBeTruthy();
    expect((await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean())?.status).toBe("FAILED");
    expect(await NotificationModel.countDocuments({ user: user._id, type: "PAYMENT_FAILED" })).toBe(1);
    expect(await InvoiceModel.countDocuments({ user: user._id })).toBe(0);
  });

  it("changes nothing when Razorpay holds no payment for the order", async () => {
    const { actor } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await age(order.transactionId, 11 * MINUTE);

    expect(await reconcilePendingPayments()).toBe(0);

    const tx = await TransactionModel.findById(order.transactionId).lean();
    expect(tx?.status).toBe("CREATED");
    expect(tx?.lastReconciledAt).toBeInstanceOf(Date);
  });

  it("keeps a checkout with a payment still in progress pending", async () => {
    const { actor } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await simulator.pay(order.orderId, "pending");
    await age(order.transactionId, 11 * MINUTE);

    expect(await reconcilePendingPayments()).toBe(1);
    expect((await TransactionModel.findById(order.transactionId).lean())?.status).toBe("PENDING");
    expect(await reconcilePendingPayments()).toBe(0);
  });

  it("asks only about checkouts 10 minutes to 7 days old, at most `limit` per run, least recently checked first", async () => {
    const fetchSpy = vi.spyOn(razorpayApi, "fetchOrderPayments");
    const checkouts = [];
    for (const ageMs of [5 * MINUTE, 11 * MINUTE, 3 * 24 * 60 * MINUTE, RECONCILE_MAX_AGE_MS + MINUTE]) {
      const { actor } = await unpaidFreelancer();
      const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
      await age(order.transactionId, ageMs);
      checkouts.push(order);
    }
    const [tooNew, eligible, older, tooOld] = checkouts;
    expect(RECONCILE_MIN_AGE_MS).toBe(10 * MINUTE);

    await reconcilePendingPayments(new Date(), 1);
    // Never checked before: the oldest eligible one goes first.
    expect(fetchSpy.mock.calls.map(([orderId]) => orderId)).toEqual([older?.orderId]);
    await reconcilePendingPayments(new Date(), 1);
    expect(fetchSpy.mock.calls.map(([orderId]) => orderId)).toEqual([older?.orderId, eligible?.orderId]);
    await reconcilePendingPayments(new Date(), 10);
    const asked = new Set(fetchSpy.mock.calls.map(([orderId]) => orderId));
    expect(asked.has(tooNew?.orderId)).toBe(false);
    expect(asked.has(tooOld?.orderId)).toBe(false);
  });

  it("does nothing without Razorpay keys", async () => {
    const { actor } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await simulator.pay(order.orderId);
    await age(order.transactionId, 11 * MINUTE);
    vi.unstubAllEnvs();
    resetEnvCache();
    const fetchSpy = vi.spyOn(razorpayApi, "fetchOrderPayments");
    expect(await reconcilePendingPayments()).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect((await TransactionModel.findById(order.transactionId).lean())?.status).toBe("CREATED");
  });

  it("settles a milestone checkout too, so a lost webhook never blocks the milestone", async () => {
    const client = await createActor({ role: "CLIENT" });
    const freelancer = await createActor({ role: "FREELANCER" });
    const contract = await createContract({ client: client.user._id, freelancer: freelancer.user._id, paymentMode: "RAZORPAY", status: "ACTIVE" });
    const milestone = await createMilestone({ contract: contract._id, amount: 300_000, status: "APPROVED", payment: { status: "UNPAID" } });
    const order = await createMilestonePaymentOrder(client.actor, milestone._id.toHexString());
    await simulator.pay(order.orderId);
    await TransactionModel.updateOne({ _id: order.transactionId }, { $set: { status: "PENDING" } });
    await age(order.transactionId, 2 * 60 * MINUTE);

    expect(await reconcilePendingPayments()).toBe(1);
    expect((await TransactionModel.findById(order.transactionId).lean())?.status).toBe("CAPTURED");
    expect((await MilestoneModel.findById(milestone._id).lean())?.payment.status).toBe("PAID_ON_PLATFORM");
  });

  it("runs in the hourly maintenance job", async () => {
    const { actor } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await simulator.pay(order.orderId);
    await age(order.transactionId, 30 * MINUTE);
    const report = await runMaintenance();
    expect(report.reconciledPayments).toBe(1);
    expect(report.failed).toEqual([]);
    expect((await TransactionModel.findById(order.transactionId).lean())?.status).toBe("CAPTURED");
  });
});

describe("Check again (recheckMembershipPayment)", () => {
  it("settles the member's own checkout at once, whatever its age", async () => {
    const { actor, user } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    expect(await recheckMembershipPayment(actor, { transactionId: order.transactionId })).toEqual({ outcome: "NO_PAYMENT" });
    await simulator.pay(order.orderId);
    expect(await recheckMembershipPayment(actor, { transactionId: order.transactionId })).toEqual({ outcome: "FULFILLED" });
    expect((await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean())?.status).toBe("ACTIVE");
  });

  it("never fulfils a payment twice: no second period, invoice or notification", async () => {
    const { actor, user } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    const paid = await simulator.pay(order.orderId);
    await verifyMembershipPayment(actor, { orderId: order.orderId, paymentId: paid.paymentId ?? "", signature: paid.signature ?? "" });
    const before = await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean();

    expect(await recheckMembershipPayment(actor, { transactionId: order.transactionId })).toEqual({ outcome: "ALREADY_FULFILLED" });
    // The webhook arriving late, and the hourly job, change nothing either.
    for (const event of simulator.events(order.orderId)) await simulator.deliver(event);
    await age(order.transactionId, 11 * MINUTE);
    expect(await reconcilePendingPayments()).toBe(0);

    const after = await SubscriptionModel.findOne({ user: user._id, isDemo: false }).lean();
    expect(after?.currentPeriodEnd).toEqual(before?.currentPeriodEnd);
    expect(after?.periodsPaid).toBe(1);
    expect(await InvoiceModel.countDocuments({ user: user._id })).toBe(1);
    expect(await NotificationModel.countDocuments({ user: user._id, type: "SUBSCRIPTION_ACTIVATED" })).toBe(1);
  });

  it("is for the checkout's owner only", async () => {
    const { actor } = await unpaidFreelancer();
    const { actor: other } = await unpaidFreelancer();
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await expect(recheckMembershipPayment(other, { transactionId: order.transactionId })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(recheckMembershipPayment(other, { transactionId: "not-an-id" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("is rate-limited: 6 checks per 10 minutes", async () => {
    const member = await createPasswordUser({ role: "FREELANCER", membership: "none" });
    await signIn(member.email);
    const actor = actorFromUser(await UserModel.findById(member.userId).orFail());
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    const fetchSpy = vi.spyOn(razorpayApi, "fetchOrderPayments");

    for (let i = 0; i < 6; i += 1) {
      expect(await recheckMembershipPaymentAction({ transactionId: order.transactionId })).toEqual({ ok: true, data: { outcome: "NO_PAYMENT" } });
    }
    expect(await recheckMembershipPaymentAction({ transactionId: order.transactionId })).toMatchObject({
      ok: false,
      error: { code: "RATE_LIMITED" },
    });
    expect(fetchSpy).toHaveBeenCalledTimes(6);
  });
});
