import type { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { AuditLogModel } from "@/server/models/audit-log";
import { NotificationModel } from "@/server/models/notification";
import { TransactionModel } from "@/server/models/transaction";
import { WithdrawalModel } from "@/server/models/withdrawal";
import {
  getClientSpendingSummary,
  getFreelancerEarningsSummary,
  listApprovedUnpaidMilestones,
  listFreelancerContractEarnings,
  listMilestonePaymentHistory,
} from "@/server/services/billing/earnings";
import {
  cancelWithdrawal,
  getFreelancerBalance,
  getWithdrawalPayoutDetails,
  listWithdrawalsForFreelancer,
  processWithdrawal,
  requestWithdrawal,
} from "@/server/services/billing/withdrawals";
import {
  createActor,
  createContract,
  createMilestone,
  createPlatformSettings,
  createTransaction,
  createWithdrawal,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";

/**
 * Earnings, spending and withdrawals (docs/ARCHITECTURE.md §21, §22): one
 * definition of every money bucket, membership payments never counted as
 * earnings, and withdrawals that are off by default, never overdraw, keep
 * payout details encrypted and show them only to a Super Admin (audited).
 */

setupTestDatabase();

type Party = { _id: Types.ObjectId };

/** A RAZORPAY milestone the client paid through FORGE (captured payment, milestone PAID_ON_PLATFORM). */
async function paidMilestone(client: Party, freelancer: Party, amount: number, contractId?: Types.ObjectId) {
  const contract = contractId ?? (await createContract({ client: client._id, freelancer: freelancer._id, paymentMode: "RAZORPAY" }))._id;
  const milestone = await createMilestone({ contract, amount, status: "APPROVED", payment: { status: "PAID_ON_PLATFORM" } });
  await createTransaction({
    user: client._id,
    counterparty: freelancer._id,
    kind: "MILESTONE_PAYMENT",
    amount,
    refs: { contract, milestone: milestone._id },
  });
  return { contract, milestone };
}

async function enableWithdrawals() {
  await createPlatformSettings({ features: { withdrawalsEnabled: true } });
}

const UPI = { method: "UPI" as const, payoutDetails: { upiId: "Ravi.Kumar@okaxis" } };
const BANK = {
  method: "BANK_TRANSFER" as const,
  payoutDetails: { accountNumber: "1234 5678 9012", ifsc: "hdfc0001234", accountName: "Ravi Kumar" },
};

describe("earnings and spending summaries", () => {
  it("puts every milestone in exactly one bucket and never counts membership payments", async () => {
    const { user: freelancer } = await createActor({ role: "FREELANCER" });
    const { user: client } = await createActor({ role: "CLIENT" });
    const { contract: onPlatform } = await paidMilestone(client, freelancer, 300_000);
    await createMilestone({ contract: onPlatform, amount: 200_000, status: "APPROVED", payment: { status: "UNPAID" } });
    await createMilestone({ contract: onPlatform, amount: 150_000, status: "SUBMITTED" });
    await createMilestone({ contract: onPlatform, amount: 99_900, status: "CANCELLED" });
    const refunded = await createMilestone({ contract: onPlatform, amount: 70_000, status: "APPROVED", payment: { status: "PAID_ON_PLATFORM" } });
    await createTransaction({
      user: client._id,
      counterparty: freelancer._id,
      kind: "MILESTONE_PAYMENT",
      amount: 70_000,
      status: "REFUNDED",
      refs: { contract: onPlatform, milestone: refunded._id },
    });
    const offPlatform = await createContract({ client: client._id, freelancer: freelancer._id, paymentMode: "OFF_PLATFORM" });
    await createMilestone({ contract: offPlatform._id, amount: 100_000, status: "APPROVED", payment: { status: "CONFIRMED_OFF_PLATFORM" } });
    await createMilestone({ contract: offPlatform._id, amount: 50_000, status: "APPROVED", payment: { status: "RECORDED_OFF_PLATFORM" } });
    await createTransaction({ user: client._id });
    await createTransaction({ user: freelancer._id });

    expect(await getFreelancerEarningsSummary(freelancer._id.toHexString())).toEqual({
      paidOnPlatform: 300_000,
      confirmedOffPlatform: 100_000,
      awaitingConfirmation: 50_000,
      approvedUnpaid: 200_000,
      inReview: 150_000,
      isDemo: false,
    });
    expect(await getClientSpendingSummary(client._id.toHexString())).toEqual({
      paidOnPlatform: 300_000,
      recordedOffPlatform: 150_000,
      approvedUnpaid: 200_000,
      isDemo: false,
    });

    const rows = await listFreelancerContractEarnings(freelancer._id.toHexString());
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.contractId === onPlatform.toHexString())).toMatchObject({
      paymentMode: "RAZORPAY",
      paidOnPlatform: 300_000,
      approvedUnpaid: 200_000,
      inReview: 150_000,
      counterpartyName: client.fullName,
    });
    expect(rows.find((row) => row.contractId === offPlatform._id.toHexString())).toMatchObject({
      paidOnPlatform: 0,
      confirmedOffPlatform: 100_000,
      awaitingConfirmation: 50_000,
    });

    const unpaid = await listApprovedUnpaidMilestones(client._id.toHexString());
    expect(unpaid.map((row) => row.amount)).toEqual([200_000]);
    expect(unpaid[0]).toMatchObject({ paymentMode: "RAZORPAY", checkoutPending: false, freelancerName: freelancer.fullName });

    const history = await listMilestonePaymentHistory(client._id.toHexString());
    expect(history.map((row) => [row.kind, row.status, row.amount])).toEqual(
      expect.arrayContaining([
        ["MILESTONE_PAYMENT", "CAPTURED", 300_000],
        ["MILESTONE_PAYMENT", "REFUNDED", 70_000],
      ]),
    );
    expect(history.every((row) => row.kind !== "SUBSCRIPTION_PAYMENT")).toBe(true);
  });

  it("gives zeros for unknown accounts and keeps demo records with demo accounts", async () => {
    expect(await getFreelancerEarningsSummary("not-an-id")).toMatchObject({ paidOnPlatform: 0, isDemo: false });
    const { user: demoFreelancer } = await createActor({ role: "FREELANCER", isDemo: true });
    const { user: demoClient } = await createActor({ role: "CLIENT", isDemo: true });
    const contract = await createContract({ client: demoClient._id, freelancer: demoFreelancer._id, paymentMode: "RAZORPAY", isDemo: true });
    const milestone = await createMilestone({ contract: contract._id, amount: 80_000, status: "APPROVED", payment: { status: "PAID_ON_PLATFORM" }, isDemo: true });
    await createTransaction({
      user: demoClient._id,
      counterparty: demoFreelancer._id,
      kind: "MILESTONE_PAYMENT",
      amount: 80_000,
      environment: "NONE",
      provider: "MANUAL",
      razorpayOrderId: null,
      razorpayPaymentId: null,
      refs: { contract: contract._id, milestone: milestone._id },
      isDemo: true,
    });
    expect(await getFreelancerEarningsSummary(demoFreelancer._id.toHexString())).toMatchObject({ paidOnPlatform: 80_000, isDemo: true });
  });
});

describe("requestWithdrawal", () => {
  it("is switched off by default", async () => {
    const { user: client } = await createActor({ role: "CLIENT" });
    const { user, actor } = await createActor({ role: "FREELANCER" });
    await paidMilestone(client, user, 300_000);
    expect(await catchError(requestWithdrawal(actor, { amount: 100_000, ...UPI }))).toMatchObject({
      code: "CONFLICT",
      message: "Withdrawals are not available on FORGE right now.",
    });
    expect(await WithdrawalModel.countDocuments({})).toBe(0);
  });

  it("records a request within the balance, with the payout details encrypted and only a masked copy readable", async () => {
    await enableWithdrawals();
    const { user: client } = await createActor({ role: "CLIENT" });
    const { user, actor } = await createActor({ role: "FREELANCER" });
    const { user: admin } = await createActor({ role: "ADMIN", username: null });
    await paidMilestone(client, user, 300_000);

    expect(await catchError(requestWithdrawal(actor, { amount: 300_001, ...UPI }))).toMatchObject({
      code: "VALIDATION",
      fieldErrors: { amount: ["You can withdraw up to ₹3,000."] },
    });
    expect(await catchError(requestWithdrawal(actor, { amount: 100_000, method: "UPI", payoutDetails: { upiId: "not a upi id" } }))).toMatchObject({
      code: "VALIDATION",
    });
    expect(await catchError(requestWithdrawal(actor, { amount: 50, ...UPI }))).toMatchObject({ code: "VALIDATION" });

    const { withdrawalId } = await requestWithdrawal(actor, { amount: 100_000, ...UPI });
    const stored = await WithdrawalModel.findById(withdrawalId).lean();
    expect(stored).toMatchObject({ status: "REQUESTED", amount: 100_000, method: "UPI", payoutDetailsMasked: "UPI ra•••@okaxis" });
    expect(stored).not.toHaveProperty("payoutDetailsEncrypted");
    const secret = await WithdrawalModel.findById(withdrawalId).select("+payoutDetailsEncrypted").lean();
    expect(secret?.payoutDetailsEncrypted).toEqual(expect.any(String));
    expect(secret?.payoutDetailsEncrypted).not.toContain("ravi.kumar");

    const audit = await AuditLogModel.findOne({ action: "withdrawals.request" }).lean();
    expect(JSON.stringify(audit)).not.toContain("ravi.kumar@okaxis");
    expect(await NotificationModel.countDocuments({ user: admin._id, title: "New withdrawal request" })).toBe(1);
    expect(await getFreelancerBalance(actor.id)).toEqual({ available: 200_000, pending: 100_000, withdrawn: 0 });
    expect((await listWithdrawalsForFreelancer(actor.id)).map((row) => row.payoutDetailsMasked)).toEqual(["UPI ra•••@okaxis"]);
  });

  it("never lets two requests at the same time overdraw the balance", async () => {
    await enableWithdrawals();
    const { user: client } = await createActor({ role: "CLIENT" });
    const { user, actor } = await createActor({ role: "FREELANCER" });
    await paidMilestone(client, user, 200_000);

    const results = await Promise.allSettled([
      requestWithdrawal(actor, { amount: 150_000, ...UPI }),
      requestWithdrawal(actor, { amount: 150_000, ...BANK }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await WithdrawalModel.countDocuments({ freelancer: user._id })).toBe(1);
    expect((await getFreelancerBalance(actor.id)).available).toBe(50_000);
  });

  it("refuses clients, demo accounts and unverified email addresses", async () => {
    await enableWithdrawals();
    const { actor: client } = await createActor({ role: "CLIENT" });
    expect(await catchError(requestWithdrawal(client, { amount: 100_000, ...UPI }))).toMatchObject({ code: "FORBIDDEN" });
    const { actor: demo } = await createActor({ role: "FREELANCER", isDemo: true });
    expect(await catchError(requestWithdrawal(demo, { amount: 100_000, ...UPI }))).toMatchObject({ code: "DEMO_RESTRICTED" });
    const { actor: unverified } = await createActor({ role: "FREELANCER", emailVerified: false });
    expect(await catchError(requestWithdrawal(unverified, { amount: 100_000, ...UPI }))).toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
  });
});

describe("processing withdrawals", () => {
  async function requested(amount = 100_000, method: typeof UPI | typeof BANK = UPI) {
    await enableWithdrawals();
    const { user: client } = await createActor({ role: "CLIENT" });
    const { user, actor } = await createActor({ role: "FREELANCER" });
    await paidMilestone(client, user, 300_000);
    const { withdrawalId } = await requestWithdrawal(actor, { amount, ...method });
    return { user, actor, withdrawalId };
  }

  it("approves, then marks paid with a manual payout record, notifying the freelancer", async () => {
    const { user, actor, withdrawalId } = await requested();
    const { actor: admin } = await createActor({ role: "ADMIN", username: null });

    await processWithdrawal(admin, withdrawalId, { action: "APPROVE" });
    expect((await WithdrawalModel.findById(withdrawalId).lean())?.status).toBe("APPROVED");
    expect(await catchError(processWithdrawal(admin, withdrawalId, { action: "MARK_PAID", reference: " " }))).toMatchObject({ code: "VALIDATION" });

    await processWithdrawal(admin, withdrawalId, { action: "MARK_PAID", reference: "UTR 4029 1188 7730" });
    const paid = await WithdrawalModel.findById(withdrawalId).lean();
    expect(paid).toMatchObject({ status: "PAID", reference: "UTR 4029 1188 7730" });
    expect(paid?.processedBy?.toHexString()).toBe(admin.id);
    const payout = await TransactionModel.findOne({ kind: "WITHDRAWAL_PAYOUT", "refs.withdrawal": withdrawalId }).lean();
    expect(payout).toMatchObject({ status: "RECORDED", provider: "MANUAL", environment: "NONE", amount: 100_000 });
    expect(payout?.user.toHexString()).toBe(user._id.toHexString());
    expect(await getFreelancerBalance(actor.id)).toEqual({ available: 200_000, pending: 0, withdrawn: 100_000 });
    expect(await NotificationModel.countDocuments({ user: user._id, type: "WITHDRAWAL_UPDATED" })).toBe(2);
    expect(await AuditLogModel.countDocuments({ action: { $in: ["withdrawals.approve", "withdrawals.mark_paid"] } })).toBe(2);

    expect(await catchError(processWithdrawal(admin, withdrawalId, { action: "MARK_PAID", reference: "UTR-AGAIN" }))).toMatchObject({
      code: "CONFLICT",
    });
    expect(await TransactionModel.countDocuments({ kind: "WITHDRAWAL_PAYOUT" })).toBe(1);
  });

  it("rejects with a reason and frees the balance", async () => {
    const { actor, withdrawalId } = await requested(250_000);
    const { actor: admin } = await createActor({ role: "SUPER_ADMIN", username: null });
    expect(await catchError(processWithdrawal(admin, withdrawalId, { action: "REJECT" }))).toMatchObject({ code: "VALIDATION" });
    await processWithdrawal(admin, withdrawalId, { action: "REJECT", reason: "The UPI id does not match the account holder." });
    expect(await WithdrawalModel.findById(withdrawalId).lean()).toMatchObject({
      status: "REJECTED",
      rejectionReason: "The UPI id does not match the account holder.",
    });
    expect((await getFreelancerBalance(actor.id)).available).toBe(300_000);
  });

  it("is for payment admins only, and never for demo records", async () => {
    const { actor, withdrawalId } = await requested();
    const { actor: client } = await createActor({ role: "CLIENT" });
    expect(await catchError(processWithdrawal(actor, withdrawalId, { action: "APPROVE" }))).toMatchObject({ code: "FORBIDDEN" });
    expect(await catchError(processWithdrawal(client, withdrawalId, { action: "APPROVE" }))).toMatchObject({ code: "FORBIDDEN" });
    const { actor: admin } = await createActor({ role: "ADMIN", username: null });
    const { user: demoFreelancer } = await createActor({ role: "FREELANCER", isDemo: true });
    const demo = await createWithdrawal({ freelancer: demoFreelancer._id, isDemo: true });
    expect(await catchError(processWithdrawal(admin, demo._id.toHexString(), { action: "APPROVE" }))).toMatchObject({ code: "DEMO_RESTRICTED" });
    expect(await catchError(processWithdrawal(admin, "0123456789abcdef01234567", { action: "APPROVE" }))).toMatchObject({ code: "NOT_FOUND" });
  });

  it("shows payout details only to a Super Admin and audits every view", async () => {
    const { withdrawalId } = await requested(100_000, BANK);
    const { actor: admin } = await createActor({ role: "ADMIN", username: null });
    const { actor: superAdmin } = await createActor({ role: "SUPER_ADMIN", username: null });

    expect(await catchError(getWithdrawalPayoutDetails(admin, withdrawalId))).toMatchObject({ code: "FORBIDDEN" });
    expect(await getWithdrawalPayoutDetails(superAdmin, withdrawalId)).toEqual({
      withdrawalId,
      method: "BANK_TRANSFER",
      upiId: null,
      accountName: "Ravi Kumar",
      accountNumber: "123456789012",
      ifsc: "HDFC0001234",
    });
    expect((await WithdrawalModel.findById(withdrawalId).lean())?.payoutDetailsMasked).toBe("Bank a/c ••••9012 (HDFC0001234)");
    const views = await AuditLogModel.find({ action: "withdrawals.payout_details_viewed" }).lean();
    expect(views).toHaveLength(1);
    expect(views[0]?.actor?.toHexString()).toBe(superAdmin.id);
  });

  it("lets a freelancer cancel only their own request, and only while it is waiting for review", async () => {
    const { actor, withdrawalId } = await requested();
    const { actor: other } = await createActor({ role: "FREELANCER" });
    expect(await catchError(cancelWithdrawal(other, withdrawalId))).toMatchObject({ code: "NOT_FOUND" });

    await cancelWithdrawal(actor, withdrawalId);
    expect((await WithdrawalModel.findById(withdrawalId).lean())?.status).toBe("CANCELLED");
    expect(await catchError(cancelWithdrawal(actor, withdrawalId))).toMatchObject({ code: "CONFLICT" });
    expect((await getFreelancerBalance(actor.id)).available).toBe(300_000);

    const { withdrawalId: approved } = await requestWithdrawal(actor, { amount: 100_000, ...UPI });
    await processWithdrawal((await createActor({ role: "ADMIN", username: null })).actor, approved, { action: "APPROVE" });
    expect(await catchError(cancelWithdrawal(actor, approved))).toMatchObject({ code: "CONFLICT" });
  });
});
