import { describe, expect, it } from "vitest";
import { addDisputeNoteAction, resolveDisputeAction, setDisputeUnderReviewAction } from "@/server/actions/disputes";
import { processWithdrawalAction } from "@/server/actions/admin/payments";
import { NotFoundError } from "@/server/errors";
import { AuditLogModel } from "@/server/models/audit-log";
import { ContractModel } from "@/server/models/contract";
import { DisputeModel } from "@/server/models/dispute";
import { NotificationModel } from "@/server/models/notification";
import { WithdrawalModel } from "@/server/models/withdrawal";
import { getAdminDispute, listAdminDisputes, parseAdminDisputeFilters } from "@/server/services/admin/disputes";
import {
  getAdminTransaction,
  getPaymentConfiguration,
  listAdminTransactions,
  listAdminWithdrawals,
  listWebhookEvents,
  parseAdminTransactionFilters,
  parseAdminWithdrawalFilters,
  parseWebhookStatusFilter,
} from "@/server/services/admin/payments";
import { getActiveMembersSummary, listAdminSubscriptions, parseAdminSubscriptionFilters } from "@/server/services/admin/subscriptions";
import {
  actorFromUser,
  createAdminUser,
  createClientUser,
  createContract,
  createDispute,
  createMilestone,
  createSubscription,
  createTransaction,
  createWebhookEvent,
  createWithdrawal,
  daysFromNow,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { getRevalidatedPaths } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";

setupTestDatabase();

const PAGE = { page: 1, pageSize: 20 };
const DAY_MS = 24 * 60 * 60 * 1000;

async function adminViewer() {
  return actorFromUser(await createAdminUser());
}

function ids(page: { items: Array<{ id: string }> }): string[] {
  return page.items.map((item) => item.id);
}

describe("dispute handling on the admin pages runs through F5's dispute actions", () => {
  it("moves a dispute under review, adds a note and resolves it", async () => {
    const admin = await createPasswordUser({ role: "ADMIN" });
    const contract = await createContract({ status: "DISPUTED" });
    const milestone = await createMilestone({ contract: contract._id });
    const dispute = await createDispute({ contract: contract._id, milestone: milestone._id });
    const disputeId = dispute._id.toHexString();
    await signIn(admin.email);

    const contractId = contract._id.toHexString();
    const review = await setDisputeUnderReviewAction({ disputeId });
    expect(review).toEqual({ ok: true, data: { disputeId, contractId }, message: "Dispute marked as under review." });
    expect((await DisputeModel.findById(dispute._id).lean())?.status).toBe("UNDER_REVIEW");
    expect(getRevalidatedPaths()).toEqual(expect.arrayContaining(["/admin/disputes", `/admin/disputes/${disputeId}`]));
    expect(await NotificationModel.countDocuments({ type: "DISPUTE_UPDATED" })).toBe(2);

    const again = await setDisputeUnderReviewAction({ disputeId });
    expect(again).toMatchObject({ ok: false, error: { code: "CONFLICT" } });

    const note = await addDisputeNoteAction({ disputeId, body: "Called both parties. The freelancer shared the late files today." });
    expect(note).toEqual({ ok: true, data: { disputeId, contractId }, message: "Note added." });

    const resolution = "The files were delivered, so work continues with a new deadline.";
    const resolved = await resolveDisputeAction({ disputeId, outcome: "RESUME_CONTRACT", note: resolution });
    expect(resolved).toEqual({ ok: true, data: { disputeId }, message: "Dispute resolved." });
    expect(await NotificationModel.countDocuments({ type: "DISPUTE_RESOLVED" })).toBe(2);

    const stored = await DisputeModel.findById(dispute._id).lean();
    expect(stored?.status).toBe("RESOLVED");
    expect(stored?.resolution).toMatchObject({ outcome: "RESUME_CONTRACT", note: resolution });
    expect((await ContractModel.findById(contract._id).lean())?.status).toBe("ACTIVE");
    const actions = (await AuditLogModel.find({ targetType: "dispute", targetId: disputeId }).sort({ createdAt: 1, _id: 1 }).lean()).map(
      (doc) => doc.action,
    );
    expect(actions).toEqual(["dispute.under_review", "dispute.note_added", "dispute.resolved"]);

    const detail = await getAdminDispute(await adminViewer(), disputeId);
    expect(detail.status).toBe("RESOLVED");
    expect(detail.resolution).toMatchObject({ outcome: "RESUME_CONTRACT", note: resolution, by: { id: admin.userId } });
    expect(detail.notes).toEqual([
      expect.objectContaining({ body: "Called both parties. The freelancer shared the late files today.", by: expect.objectContaining({ id: admin.userId }) }),
    ]);
    expect(detail.contract.status).toBe("ACTIVE");
    expect(detail.milestones).toEqual([expect.objectContaining({ id: milestone._id.toHexString(), disputed: true })]);
    const kinds = new Set(detail.timeline.map((item) => item.kind));
    expect([...kinds].sort()).toEqual(["contract", "dispute", "note", "resolution"]);
    expect(detail.timeline.map((item) => item.title)).toContain("Moved under review");
  });

  it("refuses dispute changes from a client and on demo disputes", async () => {
    const client = await createPasswordUser({ role: "CLIENT" });
    const dispute = await createDispute();
    await signIn(client.email);

    const forbidden = await setDisputeUnderReviewAction({ disputeId: dispute._id.toHexString() });
    expect(forbidden).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect((await DisputeModel.findById(dispute._id).lean())?.status).toBe("OPEN");

    const admin = await createPasswordUser({ role: "ADMIN" });
    const demoDispute = await createDispute({ isDemo: true });
    await signIn(admin.email);
    const demo = await resolveDisputeAction({
      disputeId: demoDispute._id.toHexString(),
      outcome: "CANCEL_CONTRACT",
      note: "Simulated records cannot be resolved.",
    });
    expect(demo).toMatchObject({ ok: false, error: { code: "DEMO_RESTRICTED" } });
    expect((await DisputeModel.findById(demoDispute._id).lean())?.status).toBe("OPEN");
  });

  it("lists open disputes oldest first and keeps demo disputes apart", async () => {
    const viewer = await adminViewer();
    const older = await createDispute();
    await DisputeModel.collection.updateOne({ _id: older._id }, { $set: { createdAt: new Date(Date.now() - 3 * DAY_MS) } });
    const newer = await createDispute({ status: "UNDER_REVIEW" });
    await createDispute({ status: "CLOSED" });
    const demo = await createDispute({ isDemo: true });

    const open = await listAdminDisputes(viewer, parseAdminDisputeFilters({}), PAGE);
    expect(ids(open)).toEqual([older._id.toHexString(), newer._id.toHexString()]);
    expect(open.items[0]?.contract.status).toBe("DISPUTED");

    const all = await listAdminDisputes(viewer, parseAdminDisputeFilters({ status: "all" }), PAGE);
    expect(all.total).toBe(3);
    const closed = await listAdminDisputes(viewer, parseAdminDisputeFilters({ status: "CLOSED" }), PAGE);
    expect(closed.items.map((item) => item.status)).toEqual(["CLOSED"]);
    const demoOnly = await listAdminDisputes(viewer, parseAdminDisputeFilters({ data: "demo" }), PAGE);
    expect(ids(demoOnly)).toEqual([demo._id.toHexString()]);
  });
});

describe("payments", () => {
  it("shows the payment configuration and counts only real captured Razorpay payments", async () => {
    const viewer = await adminViewer();
    await createTransaction({ environment: "LIVE" });
    await createTransaction();
    await createTransaction({ environment: "LIVE", isDemo: true });
    await createTransaction({ status: "FAILED", failureReason: "The bank declined the payment." });
    await createTransaction({
      kind: "MILESTONE_PAYMENT",
      provider: "OFF_PLATFORM",
      environment: "NONE",
      status: "RECORDED",
      razorpayOrderId: null,
      razorpayPaymentId: null,
      signatureVerifiedAt: null,
    });
    await createWebhookEvent({ receivedAt: new Date(Date.now() - DAY_MS) });
    await createWebhookEvent({ event: "payment.failed", status: "FAILED", error: "No order matches this payment." });

    const config = await getPaymentConfiguration(viewer);

    expect(config).toMatchObject({ state: "not-configured", keyMode: null, webhookSecretSet: false, capturedPayments: { LIVE: 1, TEST: 1 } });
    expect(config.nextStep).toContain("RAZORPAY_KEY_ID");
    expect(config.webhookUrl).toBe("http://localhost:3000/api/webhooks/razorpay");
    expect(config.webhookEvents).toEqual(expect.arrayContaining(["payment.captured", "refund.processed"]));
    expect(config.lastWebhook).toMatchObject({ event: "payment.failed", status: "FAILED", error: "No order matches this payment." });
  });

  it("filters transactions and never mixes live, test, off-platform or demo records", async () => {
    const viewer = await adminViewer();
    const payer = await createClientUser({ membership: "none" });
    const live = await createTransaction({ user: payer._id, environment: "LIVE" });
    const test = await createTransaction();
    const offPlatform = await createTransaction({
      kind: "MILESTONE_PAYMENT",
      provider: "OFF_PLATFORM",
      environment: "NONE",
      status: "RECORDED",
      razorpayOrderId: null,
      razorpayPaymentId: null,
      signatureVerifiedAt: null,
    });
    const demo = await createTransaction({ isDemo: true });

    const real = await listAdminTransactions(viewer, parseAdminTransactionFilters({}), PAGE);
    expect(real.total).toBe(3);
    expect(ids(real).sort()).toEqual([live, test, offPlatform].map((tx) => tx._id.toHexString()).sort());

    const liveOnly = await listAdminTransactions(viewer, parseAdminTransactionFilters({ environment: "LIVE" }), PAGE);
    expect(ids(liveOnly)).toEqual([live._id.toHexString()]);
    expect(liveOnly.items[0]).toMatchObject({ refundable: true, user: { id: payer._id.toHexString() } });

    const off = await listAdminTransactions(viewer, parseAdminTransactionFilters({ provider: "OFF_PLATFORM" }), PAGE);
    expect(off.items).toEqual([expect.objectContaining({ id: offPlatform._id.toHexString(), environment: "NONE", refundable: false })]);

    const byUser = await listAdminTransactions(viewer, parseAdminTransactionFilters({ user: payer._id.toHexString() }), PAGE);
    expect(ids(byUser)).toEqual([live._id.toHexString()]);

    const demoOnly = await listAdminTransactions(viewer, parseAdminTransactionFilters({ data: "demo" }), PAGE);
    expect(demoOnly.items).toEqual([expect.objectContaining({ id: demo._id.toHexString(), isDemo: true, refundable: false })]);
  });

  it("shows a payment with the refunds recorded against it", async () => {
    const viewer = await adminViewer();
    const payment = await createTransaction({ environment: "LIVE", status: "REFUNDED" });
    const refund = await createTransaction({
      user: payment.user,
      kind: "REFUND",
      status: "REFUNDED",
      environment: "LIVE",
      razorpayOrderId: null,
      razorpayPaymentId: null,
      razorpayRefundId: "rfnd_test00000001",
      refundOf: payment._id,
      notes: "Charged twice for the same month.",
    });
    const captured = await createTransaction({ environment: "LIVE" });

    const detail = await getAdminTransaction(viewer, payment._id.toHexString());
    expect(detail).toMatchObject({ status: "REFUNDED", refundable: false, invoice: null, refundOf: null });
    expect(detail.refunds).toEqual([
      expect.objectContaining({ id: refund._id.toHexString(), amount: 9_900, razorpayRefundId: "rfnd_test00000001" }),
    ]);

    const refundDetail = await getAdminTransaction(viewer, refund._id.toHexString());
    expect(refundDetail).toMatchObject({ kind: "REFUND", refundOf: payment._id.toHexString(), refundable: false });
    expect((await getAdminTransaction(viewer, captured._id.toHexString())).refundable).toBe(true);

    expect(await catchError(getAdminTransaction(viewer, "not-an-id"))).toBeInstanceOf(NotFoundError);
    expect(await catchError(getAdminTransaction(viewer, "64b7f0c2a1b2c3d4e5f60718"))).toBeInstanceOf(NotFoundError);
  });

  it("queues open withdrawals oldest first and processes them through the withdrawal service", async () => {
    const viewer = await adminViewer();
    const older = await createWithdrawal();
    await WithdrawalModel.collection.updateOne({ _id: older._id }, { $set: { createdAt: new Date(Date.now() - 2 * DAY_MS) } });
    const approved = await createWithdrawal({ status: "APPROVED" });
    const paid = await createWithdrawal({ status: "PAID", reference: "UTR 4821 0093" });
    const demo = await createWithdrawal({ isDemo: true });

    const open = await listAdminWithdrawals(viewer, parseAdminWithdrawalFilters({}), PAGE);
    expect(ids(open)).toEqual([older._id.toHexString(), approved._id.toHexString()]);
    const all = await listAdminWithdrawals(viewer, parseAdminWithdrawalFilters({ wstatus: "all" }), PAGE);
    expect(all.total).toBe(3);
    const paidOnly = await listAdminWithdrawals(viewer, parseAdminWithdrawalFilters({ wstatus: "PAID" }), PAGE);
    expect(paidOnly.items).toEqual([expect.objectContaining({ id: paid._id.toHexString(), reference: "UTR 4821 0093" })]);

    const admin = await createPasswordUser({ role: "ADMIN" });
    await signIn(admin.email);
    const result = await processWithdrawalAction({ withdrawalId: older._id.toHexString(), action: "APPROVE" });

    expect(result).toEqual({
      ok: true,
      data: { action: "APPROVE" },
      message: "Withdrawal approved. Pay it out, then mark it paid with the reference.",
    });
    expect(getRevalidatedPaths()).toContain("/admin/payments");
    expect(await AuditLogModel.countDocuments({ action: "withdrawals.approve", targetId: older._id.toHexString() })).toBe(1);
    const nowApproved = await listAdminWithdrawals(viewer, parseAdminWithdrawalFilters({ wstatus: "APPROVED" }), PAGE);
    expect(nowApproved.items.find((item) => item.id === older._id.toHexString())?.processedBy?.id).toBe(admin.userId);

    const demoResult = await processWithdrawalAction({ withdrawalId: demo._id.toHexString(), action: "APPROVE" });
    expect(demoResult).toMatchObject({ ok: false, error: { code: "DEMO_RESTRICTED" } });
    expect((await WithdrawalModel.findById(demo._id).lean())?.status).toBe("REQUESTED");
  });

  it("lists webhook deliveries by status, including ones not finished", async () => {
    const viewer = await adminViewer();
    await createWebhookEvent({ receivedAt: new Date(Date.now() - 2 * DAY_MS) });
    const failed = await createWebhookEvent({ event: "payment.failed", status: "FAILED", error: "No order matches this payment." });
    const pending = await createWebhookEvent({ event: "order.paid", status: null, processedAt: null });

    const all = await listWebhookEvents(viewer, undefined, PAGE);
    expect(all.total).toBe(3);
    expect(all.items[0]).not.toHaveProperty("payloadHash");

    const unfinished = await listWebhookEvents(viewer, parseWebhookStatusFilter({ hstatus: "PENDING" }), PAGE);
    expect(unfinished.items).toEqual([expect.objectContaining({ id: pending._id.toHexString(), status: null, processedAt: null })]);
    const failures = await listWebhookEvents(viewer, parseWebhookStatusFilter({ hstatus: "FAILED" }), PAGE);
    expect(failures.items).toEqual([
      expect.objectContaining({ id: failed._id.toHexString(), error: "No order matches this payment." }),
    ]);
    expect(parseWebhookStatusFilter({ hstatus: "duplicate" })).toBeUndefined();
  });
});

describe("memberships", () => {
  it("filters membership records by source, status, environment and end date", async () => {
    const viewer = await adminViewer();
    const paidTest = await createSubscription();
    const paidLive = await createSubscription({ environment: "LIVE", currentPeriodEnd: daysFromNow(5) });
    const complimentary = await createSubscription({
      source: "COMPLIMENTARY",
      environment: "NONE",
      priceApplied: 0,
      introApplied: false,
      periodsPaid: 0,
      introPeriodsUsed: 0,
      grantNote: "Partner pilot for the Pune design studio.",
    });
    const annual = await createSubscription({ plan: "ANNUAL", priceApplied: 99_900, introApplied: false, currentPeriodEnd: daysFromNow(300) });
    const expired = await createSubscription({ status: "EXPIRED", endedReason: "EXPIRED", currentPeriodEnd: daysFromNow(-1) });
    const demo = await createSubscription({ isDemo: true });

    const real = await listAdminSubscriptions(viewer, parseAdminSubscriptionFilters({}), PAGE);
    expect(real.total).toBe(5);
    expect(real.items.some((item) => item.isDemo)).toBe(false);

    const comp = await listAdminSubscriptions(viewer, parseAdminSubscriptionFilters({ source: "COMPLIMENTARY" }), PAGE);
    expect(comp.items).toEqual([
      expect.objectContaining({ id: complimentary._id.toHexString(), grantNote: "Partner pilot for the Pune design studio.", running: true }),
    ]);
    const demoOnly = await listAdminSubscriptions(viewer, parseAdminSubscriptionFilters({ source: "DEMO" }), PAGE);
    expect(demoOnly.items).toEqual([expect.objectContaining({ id: demo._id.toHexString(), isDemo: true })]);
    const ending = await listAdminSubscriptions(viewer, parseAdminSubscriptionFilters({ ending: "7" }), PAGE);
    expect(ids(ending)).toEqual([paidLive._id.toHexString()]);
    const ended = await listAdminSubscriptions(viewer, parseAdminSubscriptionFilters({ status: "EXPIRED" }), PAGE);
    expect(ended.items).toEqual([expect.objectContaining({ id: expired._id.toHexString(), running: false })]);
    const liveOnly = await listAdminSubscriptions(viewer, parseAdminSubscriptionFilters({ environment: "LIVE" }), PAGE);
    expect(ids(liveOnly)).toEqual([paidLive._id.toHexString()]);
    const annualOnly = await listAdminSubscriptions(viewer, parseAdminSubscriptionFilters({ plan: "ANNUAL" }), PAGE);
    expect(ids(annualOnly)).toEqual([annual._id.toHexString()]);
    expect(ids(real)).toContain(paidTest._id.toHexString());

    const summary = await getActiveMembersSummary(viewer);
    expect(summary.plans).toEqual([
      { plan: "MONTHLY", paidLive: 1, paidTest: 1, complimentary: 1 },
      { plan: "ANNUAL", paidLive: 0, paidTest: 1, complimentary: 0 },
    ]);
    expect(summary.total).toBe(4);
  });

  it("filters a lapsed membership by its effective state before the maintenance run expires it", async () => {
    const viewer = await adminViewer();
    const running = await createSubscription();
    // Still stored ACTIVE, but its period ended an hour ago: no access (§18), so the list shows it as expired.
    const lapsed = await createSubscription({ currentPeriodStart: daysFromNow(-31), currentPeriodEnd: new Date(Date.now() - 60 * 60 * 1000) });
    const expired = await createSubscription({ status: "EXPIRED", endedReason: "EXPIRED", currentPeriodEnd: daysFromNow(-3) });

    const all = await listAdminSubscriptions(viewer, parseAdminSubscriptionFilters({}), PAGE);
    expect(all.items.find((item) => item.id === lapsed._id.toHexString())).toMatchObject({ status: "ACTIVE", running: false });
    const active = await listAdminSubscriptions(viewer, parseAdminSubscriptionFilters({ status: "ACTIVE" }), PAGE);
    expect(ids(active)).toEqual([running._id.toHexString()]);
    const ended = await listAdminSubscriptions(viewer, parseAdminSubscriptionFilters({ status: "EXPIRED" }), PAGE);
    expect(ids(ended).sort()).toEqual([lapsed._id.toHexString(), expired._id.toHexString()].sort());

    // The cards above the list count running memberships only, so they agree with the filtered list.
    const summary = await getActiveMembersSummary(viewer);
    expect(summary.plans[0]).toEqual({ plan: "MONTHLY", paidLive: 0, paidTest: 1, complimentary: 0 });
  });
});
