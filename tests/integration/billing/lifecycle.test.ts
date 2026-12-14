import mongoose, { type Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { getMembership } from "@/server/billing/entitlements";
import { AuditLogModel } from "@/server/models/audit-log";
import { EmailOutboxModel } from "@/server/models/email-outbox";
import { NotificationModel } from "@/server/models/notification";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { SUPERSEDED_CHECKOUT_REASON, cancelMembership, resumeMembership } from "@/server/services/billing/membership";
import {
  expireDueSubscriptions,
  failStaleCheckouts,
  sendRenewalReminders,
  STALE_CHECKOUT_REASON,
} from "@/server/services/billing/subscriptions";
import { actorFromUser, createActor, createSubscription, daysFromNow } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";

/**
 * Membership lifecycle (docs/ARCHITECTURE.md §18, §22): expiry, renewal
 * reminders, stale checkout cleanup, cancel and resume. Memberships are
 * prepaid periods: nothing renews or charges automatically, and every job
 * changes and notifies each record once however often it runs.
 */

setupTestDatabase();

const HOUR_MS = 60 * 60 * 1000;

/** Moves a checkout's creation time back (the schema keeps `createdAt` immutable). */
async function backdate(transactionId: Types.ObjectId, hours: number) {
  await TransactionModel.collection.updateOne({ _id: transactionId }, { $set: { createdAt: new Date(Date.now() - hours * HOUR_MS) } });
}

describe("expireDueSubscriptions", () => {
  it("ends memberships whose paid period is over, once, and leaves running and demo ones alone", async () => {
    const { user: lapsed } = await createActor({ role: "FREELANCER" });
    await createSubscription({ user: lapsed._id, currentPeriodEnd: daysFromNow(-1) });
    const { user: running } = await createActor({ role: "CLIENT" });
    const { user: demo } = await createActor({ role: "CLIENT", isDemo: true });
    await createSubscription({ user: demo._id, isDemo: true, currentPeriodEnd: daysFromNow(-1) });

    expect(await expireDueSubscriptions()).toBe(1);
    expect(await expireDueSubscriptions()).toBe(0);

    expect(await SubscriptionModel.findOne({ user: lapsed._id }).lean()).toMatchObject({ status: "EXPIRED", endedReason: "EXPIRED" });
    expect(await NotificationModel.countDocuments({ user: lapsed._id, type: "SUBSCRIPTION_EXPIRED" })).toBe(1);
    expect(await getMembership({ id: lapsed._id.toHexString(), role: "FREELANCER", isDemo: false })).toMatchObject({
      status: "EXPIRED",
      hasAccess: false,
    });
    expect((await SubscriptionModel.findOne({ user: running._id }).lean())?.status).toBe("ACTIVE");
    expect((await SubscriptionModel.findOne({ user: demo._id }).lean())?.status).toBe("ACTIVE");
  });
});

describe("sendRenewalReminders", () => {
  it("reminds once per period in the last 3 days, by notification and email, and never for cancelled memberships", async () => {
    const { user: due } = await createActor({ role: "FREELANCER" });
    await createSubscription({ user: due._id, currentPeriodEnd: daysFromNow(2) });
    const { user: cancelled } = await createActor({ role: "CLIENT" });
    await createSubscription({ user: cancelled._id, currentPeriodEnd: daysFromNow(2), cancelAtPeriodEnd: true });
    const { user: later } = await createActor({ role: "CLIENT" });
    await createSubscription({ user: later._id, currentPeriodEnd: daysFromNow(10) });

    expect(await sendRenewalReminders()).toBe(1);
    expect(await sendRenewalReminders()).toBe(0);

    const reminders = await NotificationModel.find({ type: "SUBSCRIPTION_EXPIRING" }).lean();
    expect(reminders).toHaveLength(1);
    expect(reminders[0]?.user.toHexString()).toBe(due._id.toHexString());
    expect(reminders[0]?.link).toBe("/dashboard/subscription?plan=MONTHLY");
    expect(reminders[0]?.body).toContain("FORGE never charges you automatically");
    const emails = await EmailOutboxModel.find({ to: due.email, category: "BILLING" }).lean();
    expect(emails).toHaveLength(1);
    expect(emails[0]?.subject).toMatch(/^Your FORGE membership ends on /);
    expect(await EmailOutboxModel.countDocuments({ to: cancelled.email })).toBe(0);

    await SubscriptionModel.updateOne({ user: due._id }, { $set: { currentPeriodEnd: daysFromNow(1) } });
    expect(await sendRenewalReminders()).toBe(1);
  });
});

describe("failStaleCheckouts", () => {
  it("fails checkouts left open for more than 24 hours, and the pending membership with them", async () => {
    const { user } = await createActor({ role: "FREELANCER", membership: "pending" });
    const checkout = await TransactionModel.findOne({ user: user._id, status: "CREATED" }).orFail().lean();
    const { user: recent } = await createActor({ role: "CLIENT", membership: "pending" });
    await backdate(checkout._id, 25);

    expect(await failStaleCheckouts()).toBe(1);
    expect(await failStaleCheckouts()).toBe(0);
    expect(await TransactionModel.findById(checkout._id).lean()).toMatchObject({ status: "FAILED", failureReason: STALE_CHECKOUT_REASON });
    expect((await SubscriptionModel.findOne({ user: user._id }).lean())?.status).toBe("FAILED");
    expect(await getMembership({ id: user._id.toHexString(), role: "FREELANCER", isDemo: false })).toMatchObject({ status: "FAILED" });
    expect((await TransactionModel.findOne({ user: recent._id }).lean())?.status).toBe("CREATED");
  });

  it("never finds a stale checkout beside a newer open one, and keeps the membership pending for the newer one", async () => {
    const { user } = await createActor({ role: "FREELANCER", membership: "pending" });
    const stale = await TransactionModel.findOne({ user: user._id }).orFail().lean();
    await backdate(stale._id, 30);
    const newer = {
      _id: new mongoose.Types.ObjectId(),
      user: user._id,
      kind: "SUBSCRIPTION_PAYMENT" as const,
      amount: 7_900,
      status: "PENDING" as const,
      provider: "RAZORPAY" as const,
      environment: "TEST" as const,
      razorpayOrderId: "order_testSecond0001",
      refs: { subscription: stale.refs.subscription },
      isDemo: false,
    };
    // One open checkout per member (§21): the database refuses a second one beside the first...
    await expect(TransactionModel.create(newer)).rejects.toMatchObject({ code: 11000 });
    // ...so a new checkout replaces the open one in the same database transaction.
    await TransactionModel.updateOne(
      { _id: stale._id },
      { $set: { status: "FAILED", failureReason: SUPERSEDED_CHECKOUT_REASON, supersededBy: newer._id } },
    );
    await TransactionModel.create(newer);

    expect(await failStaleCheckouts()).toBe(0);
    expect(await TransactionModel.findById(stale._id).lean()).toMatchObject({ status: "FAILED", failureReason: SUPERSEDED_CHECKOUT_REASON });
    expect((await SubscriptionModel.findOne({ user: user._id }).lean())?.status).toBe("PENDING");
  });
});

describe("cancelMembership and resumeMembership", () => {
  it("stop and restart renewal reminders without ending access, idempotently and audited", async () => {
    const { user } = await createActor({ role: "CLIENT" });
    const actor = actorFromUser(user);

    await cancelMembership(actor);
    await cancelMembership(actor);
    const cancelled = await getMembership({ id: actor.id, role: "CLIENT", isDemo: false });
    expect(cancelled).toMatchObject({ status: "ACTIVE", hasAccess: true, cancelAtPeriodEnd: true });
    expect(await AuditLogModel.countDocuments({ action: "membership.cancel" })).toBe(1);

    await resumeMembership(actor);
    await resumeMembership(actor);
    expect((await getMembership({ id: actor.id, role: "CLIENT", isDemo: false })).cancelAtPeriodEnd).toBe(false);
    expect(await AuditLogModel.countDocuments({ action: "membership.resume" })).toBe(1);
  });

  it("refuses accounts without a running membership, demo accounts and staff", async () => {
    const { actor: unpaid } = await createActor({ role: "FREELANCER", membership: "expired" });
    expect(await catchError(cancelMembership(unpaid))).toMatchObject({ code: "CONFLICT" });
    const { actor: demo } = await createActor({ role: "FREELANCER", isDemo: true });
    expect(await catchError(cancelMembership(demo))).toMatchObject({ code: "DEMO_RESTRICTED" });
    const { actor: admin } = await createActor({ role: "ADMIN", username: null });
    expect(await catchError(resumeMembership(admin))).toMatchObject({ code: "FORBIDDEN" });
  });
});
