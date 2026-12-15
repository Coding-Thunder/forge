import type { Types } from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { EmailOutboxModel } from "@/server/models/email-outbox";
import { InvoiceModel } from "@/server/models/invoice";
import { MilestoneModel } from "@/server/models/milestone";
import { NotificationModel } from "@/server/models/notification";
import { TransactionModel } from "@/server/models/transaction";
import {
  getClientSpendingSummary,
  getFreelancerBalance,
  getFreelancerEarningsSummary,
  listFreelancerContractEarnings,
  listFreelancerPaymentHistory,
  listMilestonePaymentHistory,
} from "@/server/services/billing/earnings";
import { getContractWorkspace } from "@/server/services/contracts/read";
import { createMilestonePaymentOrder, verifyMilestonePayment } from "@/server/services/payments/milestones";
import { refundTransaction } from "@/server/services/payments/refunds";
import { createActor, createContract, createMilestone, createTransaction } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { startBillingSimulator, type BillingSimulator } from "../billing/razorpay-harness";

/**
 * Milestone payments through FORGE (docs/ARCHITECTURE.md §21, §22): RAZORPAY
 * contracts only, the client pays an approved milestone at the milestone's
 * amount, and fulfilment hands the captured payment to the contracts domain
 * through its `markMilestonePaidOnPlatform`, in the same database transaction.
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

async function razorpayContract(
  overrides: { status?: "ACTIVE" | "COMPLETED" | "CANCELLED" | "DISPUTED"; paymentMode?: "RAZORPAY" | "OFF_PLATFORM" } = {},
) {
  const client = await createActor({ role: "CLIENT" });
  const freelancer = await createActor({ role: "FREELANCER" });
  const contract = await createContract({
    client: client.user._id,
    freelancer: freelancer.user._id,
    paymentMode: overrides.paymentMode ?? "RAZORPAY",
    status: overrides.status ?? "ACTIVE",
  });
  return { client, freelancer, contract };
}

async function approvedMilestone(contract: Types.ObjectId, overrides: Parameters<typeof createMilestone>[0] = {}) {
  return createMilestone({ contract, amount: 1_500_000, status: "APPROVED", payment: { status: "UNPAID" }, ...overrides });
}

describe("createMilestonePaymentOrder and verifyMilestonePayment", () => {
  it("charges the milestone's amount, reuses an open order and records the payment once", async () => {
    const { client, freelancer, contract } = await razorpayContract();
    const milestone = await approvedMilestone(contract._id);
    const milestoneId = milestone._id.toHexString();

    const order = await createMilestonePaymentOrder(client.actor, milestoneId);
    expect(order).toMatchObject({ amount: 1_500_000, currency: "INR", testMode: true, description: `Milestone: ${milestone.title}` });
    expect(simulator.sim.state.order(order.orderId).notes).toMatchObject({ userId: client.actor.id, kind: "MILESTONE_PAYMENT", milestoneId });
    const tx = await TransactionModel.findById(order.transactionId).lean();
    expect(tx).toMatchObject({ kind: "MILESTONE_PAYMENT", status: "CREATED", environment: "TEST", amount: 1_500_000 });
    expect(tx?.counterparty?.toHexString()).toBe(freelancer.actor.id);
    expect((await createMilestonePaymentOrder(client.actor, milestoneId)).orderId).toBe(order.orderId);

    const paid = await simulator.pay(order.orderId);
    const result = await verifyMilestonePayment(client.actor, {
      orderId: order.orderId,
      paymentId: paid.paymentId ?? "",
      signature: paid.signature ?? "",
    });
    expect(result).toEqual({ status: "PAID", transactionId: order.transactionId });
    for (const event of simulator.events(order.orderId)) await simulator.deliver(event);

    const settled = await MilestoneModel.findById(milestoneId).lean();
    expect(settled?.payment.status).toBe("PAID_ON_PLATFORM");
    expect(settled?.payment.transaction?.toHexString()).toBe(order.transactionId);
    const captured = await TransactionModel.findById(order.transactionId).lean();
    expect(captured?.status).toBe("CAPTURED");
    const invoice = await InvoiceModel.findOne({ transaction: order.transactionId }).lean();
    expect(invoice).toMatchObject({ total: 1_500_000, status: "PAID" });
    expect(invoice?.milestone?.toHexString()).toBe(milestoneId);
    expect(captured?.refs.invoice?.toHexString()).toBe(invoice?._id.toHexString());

    const received = await NotificationModel.find({ user: freelancer.user._id, type: "PAYMENT_RECEIVED" }).lean();
    expect(received).toHaveLength(1);
    expect(received[0]?.link).toBe(`/dashboard/projects/${contract._id.toHexString()}`);
    // The client's receipt quotes Razorpay's payment id, which the refund policy asks for.
    const receipts = await EmailOutboxModel.find({ to: client.user.email, category: "BILLING" }).lean();
    expect(receipts).toHaveLength(1);
    expect(receipts[0]?.subject).toBe(`Receipt ${invoice?.number}`);
    expect(paid.paymentId).toMatch(/^pay_/);
    expect(receipts[0]?.text).toContain(`Razorpay payment: ${paid.paymentId}`);
    expect((await getFreelancerEarningsSummary(freelancer.actor.id)).paidOnPlatform).toBe(1_500_000);
  });

  it("refuses anyone but the contract's client, demo records, unapproved or paid milestones and closed checkout", async () => {
    const { client, freelancer, contract } = await razorpayContract();
    const milestone = await approvedMilestone(contract._id);
    const milestoneId = milestone._id.toHexString();
    const { actor: otherClient } = await createActor({ role: "CLIENT" });
    const { actor: demoClient } = await createActor({ role: "CLIENT", isDemo: true });
    const { actor: unverified } = await createActor({ role: "CLIENT", emailVerified: false });

    expect(await catchError(createMilestonePaymentOrder(freelancer.actor, milestoneId))).toMatchObject({ code: "FORBIDDEN" });
    expect(await catchError(createMilestonePaymentOrder(otherClient, milestoneId))).toMatchObject({ code: "NOT_FOUND" });
    expect(await catchError(createMilestonePaymentOrder(client.actor, "not-a-milestone"))).toMatchObject({ code: "NOT_FOUND" });
    expect(await catchError(createMilestonePaymentOrder(demoClient, milestoneId))).toMatchObject({ code: "DEMO_RESTRICTED" });
    expect(await catchError(createMilestonePaymentOrder(unverified, milestoneId))).toMatchObject({ code: "EMAIL_NOT_VERIFIED" });

    const sample = await createContract({ client: client.user._id, freelancer: freelancer.user._id, paymentMode: "RAZORPAY", isDemo: true });
    const sampleMilestone = await approvedMilestone(sample._id, { isDemo: true });
    expect(await catchError(createMilestonePaymentOrder(client.actor, sampleMilestone._id.toHexString()))).toMatchObject({
      code: "DEMO_RESTRICTED",
    });

    const inReview = await approvedMilestone(contract._id, { status: "SUBMITTED" });
    expect(await catchError(createMilestonePaymentOrder(client.actor, inReview._id.toHexString()))).toMatchObject({
      code: "CONFLICT",
      message: "Approve the milestone before paying for it.",
    });
    const alreadyPaid = await approvedMilestone(contract._id, { payment: { status: "PAID_ON_PLATFORM" } });
    expect(await catchError(createMilestonePaymentOrder(client.actor, alreadyPaid._id.toHexString()))).toMatchObject({
      code: "CONFLICT",
      message: "This milestone has already been paid.",
    });

    const offPlatform = await razorpayContract({ paymentMode: "OFF_PLATFORM" });
    const offMilestone = await approvedMilestone(offPlatform.contract._id);
    expect(await catchError(createMilestonePaymentOrder(offPlatform.client.actor, offMilestone._id.toHexString()))).toMatchObject({
      code: "CONFLICT",
    });
    // A cancelled contract: only its approved, unpaid milestones can still be paid (see the next test).
    const cancelled = await razorpayContract({ status: "CANCELLED" });
    const notApproved = await approvedMilestone(cancelled.contract._id, { status: "CANCELLED" });
    expect(await catchError(createMilestonePaymentOrder(cancelled.client.actor, notApproved._id.toHexString()))).toMatchObject({
      code: "CONFLICT",
      message: "This contract is cancelled. Only its approved milestones can still be paid.",
    });
    const disputed = await razorpayContract({ status: "DISPUTED" });
    const disputedMilestone = await approvedMilestone(disputed.contract._id);
    expect(await catchError(createMilestonePaymentOrder(disputed.client.actor, disputedMilestone._id.toHexString()))).toMatchObject({
      code: "CONFLICT",
      message: "Payments are paused while this contract is not active.",
    });

    vi.unstubAllEnvs();
    resetEnvCache();
    expect(await catchError(createMilestonePaymentOrder(client.actor, milestoneId))).toMatchObject({ code: "PAYMENTS_NOT_CONFIGURED" });
    expect(await TransactionModel.countDocuments({ kind: "MILESTONE_PAYMENT" })).toBe(0);
  });

  it("lets the client pay the approved, unpaid milestones of a cancelled contract, and nothing else on it", async () => {
    const { client, freelancer, contract } = await razorpayContract({ status: "CANCELLED" });
    const approved = await approvedMilestone(contract._id, { amount: 250_000 });
    const order = await createMilestonePaymentOrder(client.actor, approved._id.toHexString());
    expect(order.amount).toBe(250_000);
    const paid = await simulator.pay(order.orderId);
    const result = await verifyMilestonePayment(client.actor, {
      orderId: order.orderId,
      paymentId: paid.paymentId ?? "",
      signature: paid.signature ?? "",
    });
    expect(result).toMatchObject({ status: "PAID" });
    expect((await MilestoneModel.findById(approved._id).lean())?.payment.status).toBe("PAID_ON_PLATFORM");
    expect((await getFreelancerEarningsSummary(freelancer.actor.id)).paidOnPlatform).toBe(250_000);

    // Paid already, and milestones cancelled with the contract, cannot be paid.
    expect(await catchError(createMilestonePaymentOrder(client.actor, approved._id.toHexString()))).toMatchObject({
      code: "CONFLICT",
      message: "This milestone has already been paid.",
    });
    for (const status of ["CANCELLED", "SUBMITTED", "IN_PROGRESS"] as const) {
      const other = await approvedMilestone(contract._id, { status });
      expect(await catchError(createMilestonePaymentOrder(client.actor, other._id.toHexString())), status).toMatchObject({
        code: "CONFLICT",
        message: "This contract is cancelled. Only its approved milestones can still be paid.",
      });
    }
    expect(await TransactionModel.countDocuments({ kind: "MILESTONE_PAYMENT" })).toBe(1);
  });

  it("does not open a second checkout while a payment for the milestone is being confirmed", async () => {
    const { client, contract } = await razorpayContract();
    const milestone = await approvedMilestone(contract._id);
    await createTransaction({
      user: client.user._id,
      kind: "MILESTONE_PAYMENT",
      amount: milestone.amount,
      status: "PENDING",
      razorpayPaymentId: null,
      capturedAt: null,
      refs: { contract: contract._id, milestone: milestone._id },
    });
    expect(await catchError(createMilestonePaymentOrder(client.actor, milestone._id.toHexString()))).toMatchObject({
      code: "CONFLICT",
      message: "A payment for this milestone is being confirmed. Check again in a few minutes.",
    });
  });

  it("refunds a milestone payment: the freelancer's paid total drops and the client sees the refund", async () => {
    const { client, freelancer, contract } = await razorpayContract();
    const milestone = await approvedMilestone(contract._id, { amount: 400_000 });
    const order = await createMilestonePaymentOrder(client.actor, milestone._id.toHexString());
    const paid = await simulator.pay(order.orderId);
    await verifyMilestonePayment(client.actor, { orderId: order.orderId, paymentId: paid.paymentId ?? "", signature: paid.signature ?? "" });
    const { actor: admin } = await createActor({ role: "ADMIN", username: null });

    await refundTransaction(admin, order.transactionId, { reason: "Work was not delivered" });
    expect((await TransactionModel.findById(order.transactionId).lean())?.status).toBe("REFUNDED");
    expect((await getFreelancerEarningsSummary(freelancer.actor.id)).paidOnPlatform).toBe(0);
    const history = await listMilestonePaymentHistory(client.actor.id);
    expect(history.map((row) => [row.kind, row.status, row.description])).toEqual(
      expect.arrayContaining([["REFUND", "REFUNDED", `Refund: ${milestone.title}`]]),
    );
    expect(await NotificationModel.countDocuments({ user: client.user._id, title: "Your milestone payment was refunded" })).toBe(1);
    // A full refund puts the approved milestone back to unpaid, and the freelancer is told.
    const reopened = await MilestoneModel.findById(milestone._id).lean();
    expect(reopened?.payment).toMatchObject({ status: "UNPAID", transaction: null });
    expect((await getFreelancerEarningsSummary(freelancer.actor.id)).approvedUnpaid).toBe(400_000);
    expect(await NotificationModel.countDocuments({ user: freelancer.user._id, title: "A milestone payment to you was refunded" })).toBe(1);

    // The contract page shows the refund to both parties.
    for (const party of [client.actor, freelancer.actor]) {
      const workspace = await getContractWorkspace(party, contract._id.toHexString());
      const shown = workspace.milestones.find((item) => item.id === milestone._id.toHexString());
      expect(shown?.payment.refunds).toEqual([{ amount: 400_000, at: expect.any(String), full: true }]);
    }
    // The freelancer's payment history shows the payment as refunded and the refund itself.
    const freelancerHistory = await listFreelancerPaymentHistory(freelancer.actor.id);
    expect(freelancerHistory.map((row) => [row.kind, row.status, row.amount])).toEqual(
      expect.arrayContaining([
        ["MILESTONE_PAYMENT", "REFUNDED", 400_000],
        ["REFUND", "REFUNDED", 400_000],
      ]),
    );
    expect(history.map((row) => [row.kind, row.status])).toEqual(expect.arrayContaining([["MILESTONE_PAYMENT", "REFUNDED"]]));
    // Nothing of it can be withdrawn.
    expect(await getFreelancerBalance(freelancer.actor.id)).toEqual({ available: 0, pending: 0, withdrawn: 0 });
    expect((await getClientSpendingSummary(client.actor.id)).paidOnPlatform).toBe(0);
  });

  it("counts a milestone payment less its partial refunds", async () => {
    const { client, freelancer, contract } = await razorpayContract();
    const milestone = await approvedMilestone(contract._id, { amount: 400_000 });
    const order = await createMilestonePaymentOrder(client.actor, milestone._id.toHexString());
    const paid = await simulator.pay(order.orderId);
    await verifyMilestonePayment(client.actor, { orderId: order.orderId, paymentId: paid.paymentId ?? "", signature: paid.signature ?? "" });

    await simulator.refund(paid.paymentId ?? "", 150_000);
    for (const event of simulator.events(order.orderId).filter((event) => event.event === "refund.processed")) await simulator.deliver(event);

    expect((await TransactionModel.findById(order.transactionId).lean())?.status).toBe("CAPTURED");
    expect((await getFreelancerEarningsSummary(freelancer.actor.id)).paidOnPlatform).toBe(250_000);
    expect((await getClientSpendingSummary(client.actor.id)).paidOnPlatform).toBe(250_000);
    const [row] = await listFreelancerContractEarnings(freelancer.actor.id);
    expect(row).toMatchObject({ contractId: contract._id.toHexString(), paidOnPlatform: 250_000 });
    // The withdrawable balance is computed by one aggregation, net of the partial refund.
    expect(await getFreelancerBalance(freelancer.actor.id)).toEqual({ available: 250_000, pending: 0, withdrawn: 0 });
    const workspace = await getContractWorkspace(freelancer.actor, contract._id.toHexString());
    expect(workspace.milestones[0]?.payment.refunds).toEqual([{ amount: 150_000, at: expect.any(String), full: false }]);
    expect((await listFreelancerPaymentHistory(freelancer.actor.id)).map((row) => [row.kind, row.amount])).toEqual(
      expect.arrayContaining([
        ["MILESTONE_PAYMENT", 400_000],
        ["REFUND", 150_000],
      ]),
    );
  });
});
