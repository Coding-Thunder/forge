import mongoose from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import {
  NO_MEMBERSHIP,
  PENDING_CHECKOUT_WINDOW_MS,
  RENEWAL_REMINDER_WINDOW_MS,
  countedMembershipEnvironments,
  currentPaymentEnvironment,
  getMembership,
  type Membership,
} from "@/server/billing/entitlements";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import type { UserDocument } from "@/server/models/user";
import {
  MEMBERSHIP_FIXTURES,
  createAdminUser,
  createClientUser,
  createFreelancerUser,
  createSubscription,
  createTransaction,
  createUser,
  daysFromNow,
  type MembershipFixture,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";

/**
 * `getMembership()` (docs/ARCHITECTURE.md §18) across its edge cases: every
 * factory fixture, period and checkout-window boundaries, payment
 * environments, demo and legacy records, and its query budget.
 */

setupTestDatabase();

const HOUR = 60 * 60 * 1000;

function subjectOf(user: UserDocument) {
  return { id: user._id.toHexString(), role: user.role ?? null, isDemo: Boolean(user.isDemo) };
}

async function membershipOf(user: UserDocument, now?: Date): Promise<Membership> {
  return getMembership(subjectOf(user), now);
}

/** Stubs Razorpay keys of one mode (all three variables, as env validation requires). */
function stubRazorpayKeys(mode: "live" | "test"): void {
  vi.stubEnv("RAZORPAY_KEY_ID", `rzp_${mode}_membership`);
  vi.stubEnv("RAZORPAY_KEY_SECRET", `${mode}-secret-for-tests`);
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", `${mode}-webhook-secret-for-tests`);
  resetEnvCache();
}

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvCache();
});

describe("factory fixtures", () => {
  const expected: Record<MembershipFixture, Partial<Membership>> = {
    active: { status: "ACTIVE", hasAccess: true, plan: "MONTHLY", source: "PAYMENT", pendingTransactionId: null },
    complimentary: { status: "ACTIVE", hasAccess: true, plan: "MONTHLY", source: "COMPLIMENTARY" },
    none: NO_MEMBERSHIP,
    pending: { status: "PENDING", hasAccess: false, subscriptionId: null, periodEnd: null },
    failed: { status: "FAILED", hasAccess: false, pendingTransactionId: null },
    expired: { status: "EXPIRED", hasAccess: false, plan: "MONTHLY", source: "PAYMENT" },
    refunded: { status: "EXPIRED", hasAccess: false },
    revoked: { status: "EXPIRED", hasAccess: false },
  };

  it.each(MEMBERSHIP_FIXTURES)("%s", async (fixture) => {
    for (const role of ["CLIENT", "FREELANCER"] as const) {
      const user = await createUser({ role, membership: fixture });
      const membership = await membershipOf(user);
      expect(membership).toMatchObject(expected[fixture]);
      if (fixture === "pending") expect(membership.pendingTransactionId).toMatch(/^[a-f0-9]{24}$/);
    }
  });

  it("gives real clients and freelancers a paid membership unless told otherwise", async () => {
    expect(await membershipOf(await createClientUser())).toMatchObject({ status: "ACTIVE", hasAccess: true });
    expect(await membershipOf(await createFreelancerUser())).toMatchObject({ status: "ACTIVE", hasAccess: true });
    expect(await SubscriptionModel.countDocuments()).toBe(2);
  });

  it("never writes billing records for staff, demo accounts or accounts without a role", async () => {
    await createAdminUser({ membership: "active" });
    await createUser({ role: "SUPER_ADMIN", username: null, membership: "complimentary" });
    await createClientUser({ isDemo: true, membership: "active" });
    await createUser({ role: null, membership: "active" });
    expect(await SubscriptionModel.countDocuments()).toBe(0);
    expect(await TransactionModel.countDocuments()).toBe(0);
  });

  it("lets createSubscription({ user }) replace the factory's membership", async () => {
    const user = await createFreelancerUser();
    const replaced = await createSubscription({ user: user._id, status: "EXPIRED", currentPeriodEnd: daysFromNow(-2) });
    expect(await SubscriptionModel.countDocuments({ user: user._id })).toBe(1);
    expect(await membershipOf(user)).toMatchObject({ status: "EXPIRED", subscriptionId: replaced._id.toHexString() });
  });
});

describe("staff and demo accounts", () => {
  it("are STAFF and DEMO without a single query, whatever their billing records say", async () => {
    const admin = await createAdminUser();
    const demo = await createClientUser({ isDemo: true });
    await createSubscription({ user: demo._id, isDemo: true, status: "EXPIRED", currentPeriodEnd: daysFromNow(-1) });
    const queries: string[] = [];
    mongoose.set("debug", (collection: string, method: string) => queries.push(`${collection}.${method}`));
    try {
      expect(await membershipOf(admin)).toEqual({ ...NO_MEMBERSHIP, status: "STAFF", hasAccess: true });
      expect(await membershipOf(demo)).toEqual({ ...NO_MEMBERSHIP, status: "DEMO", hasAccess: true });
      expect(await getMembership({ id: admin._id.toHexString(), role: "SUPER_ADMIN", isDemo: false })).toMatchObject({ status: "STAFF" });
    } finally {
      mongoose.set("debug", false);
    }
    expect(queries).toEqual([]);
  });

  it("uses at most three queries for everyone else", async () => {
    const user = await createClientUser({ membership: "pending" });
    const queries: string[] = [];
    mongoose.set("debug", (collection: string, method: string) => queries.push(`${collection}.${method}`));
    try {
      await membershipOf(user);
    } finally {
      mongoose.set("debug", false);
    }
    expect(queries.length).toBeGreaterThan(0);
    expect(queries.length).toBeLessThanOrEqual(3);
  });

  it("never turns a real account into DEMO, and never counts demo subscriptions for it", async () => {
    const user = await createClientUser({ membership: "none" });
    await createSubscription({ user: user._id, isDemo: true });
    await createTransaction({ user: user._id, status: "CREATED", isDemo: true, razorpayPaymentId: undefined, capturedAt: null });
    expect(await membershipOf(user)).toEqual(NO_MEMBERSHIP);
  });
});

describe("period boundaries", () => {
  it("is ACTIVE until the instant the period ends, then EXPIRED", async () => {
    const user = await createFreelancerUser({ membership: "none" });
    const end = new Date(Date.now() + 10 * 24 * HOUR);
    await createSubscription({ user: user._id, currentPeriodEnd: end });
    expect(await membershipOf(user, new Date(end.getTime() - 1))).toMatchObject({ status: "ACTIVE", hasAccess: true });
    expect(await membershipOf(user, end)).toMatchObject({ status: "EXPIRED", hasAccess: false, periodEnd: end.toISOString() });
    expect(await membershipOf(user, new Date(end.getTime() + 1))).toMatchObject({ status: "EXPIRED", hasAccess: false });
  });

  it("flags the renewal reminder window (3 days) only for active memberships", async () => {
    const user = await createClientUser({ membership: "none" });
    const end = new Date(Date.now() + 10 * 24 * HOUR);
    await createSubscription({ user: user._id, currentPeriodEnd: end, cancelAtPeriodEnd: true });
    const at = (msBeforeEnd: number) => new Date(end.getTime() - msBeforeEnd);
    expect(await membershipOf(user, at(RENEWAL_REMINDER_WINDOW_MS + 1))).toMatchObject({ renewalDueSoon: false, cancelAtPeriodEnd: true });
    expect(await membershipOf(user, at(RENEWAL_REMINDER_WINDOW_MS))).toMatchObject({ renewalDueSoon: true });
    expect(await membershipOf(user, at(1))).toMatchObject({ renewalDueSoon: true });
    expect(await membershipOf(user, end)).toMatchObject({ status: "EXPIRED", renewalDueSoon: false, cancelAtPeriodEnd: false });
  });

  it("never grants access for an ACTIVE record without an end date or with an unknown source", async () => {
    const open = await createClientUser({ membership: "none" });
    await createSubscription({ user: open._id, currentPeriodEnd: null });
    expect(await membershipOf(open)).toMatchObject({ status: "NONE", hasAccess: false });

    const unsourced = await createClientUser({ membership: "none" });
    const doc = await createSubscription({ user: unsourced._id });
    await SubscriptionModel.collection.updateOne({ _id: doc._id }, { $set: { source: "MANUAL" } });
    expect(await membershipOf(unsourced)).toMatchObject({ status: "NONE", hasAccess: false });
  });
});

describe("checkouts", () => {
  it("is PENDING for 24 hours after a checkout opens, then no longer", async () => {
    const user = await createFreelancerUser({ membership: "none" });
    const now = new Date();
    const opened = new Date(now.getTime() - 2 * HOUR);
    const checkout = await createTransaction({ user: user._id, status: "CREATED", createdAt: opened, razorpayPaymentId: undefined, capturedAt: null });
    expect(await membershipOf(user, now)).toMatchObject({ status: "PENDING", pendingTransactionId: checkout._id.toHexString() });
    const windowEnd = opened.getTime() + PENDING_CHECKOUT_WINDOW_MS;
    expect(await membershipOf(user, new Date(windowEnd - 1))).toMatchObject({ status: "PENDING" });
    expect(await membershipOf(user, new Date(windowEnd))).toMatchObject({ status: "NONE", pendingTransactionId: null });
  });

  it("follows the latest checkout: failed then pending is PENDING, pending then failed is FAILED", async () => {
    const retried = await createFreelancerUser({ membership: "none" });
    await createTransaction({ user: retried._id, status: "FAILED", createdAt: new Date(Date.now() - 2 * HOUR), razorpayPaymentId: undefined, capturedAt: null });
    await createTransaction({ user: retried._id, status: "PENDING", createdAt: new Date(Date.now() - HOUR), razorpayPaymentId: undefined, capturedAt: null });
    expect(await membershipOf(retried)).toMatchObject({ status: "PENDING", hasAccess: false });

    const failed = await createClientUser({ membership: "none" });
    await createTransaction({ user: failed._id, status: "PENDING", createdAt: new Date(Date.now() - 2 * HOUR), razorpayPaymentId: undefined, capturedAt: null });
    await createTransaction({ user: failed._id, status: "FAILED", createdAt: new Date(Date.now() - HOUR), razorpayPaymentId: undefined, capturedAt: null });
    expect(await membershipOf(failed)).toMatchObject({ status: "FAILED", hasAccess: false, pendingTransactionId: null });
  });

  it("keeps an active member ACTIVE when a renewal checkout is open or failed", async () => {
    const user = await createClientUser();
    await createTransaction({ user: user._id, status: "FAILED", razorpayPaymentId: undefined, capturedAt: null });
    expect(await membershipOf(user)).toMatchObject({ status: "ACTIVE", hasAccess: true });
    await createTransaction({ user: user._id, status: "CREATED", razorpayPaymentId: undefined, capturedAt: null });
    expect(await membershipOf(user)).toMatchObject({ status: "ACTIVE", hasAccess: true });
  });

  it("shows the ended period while a renewal checkout is pending, without access", async () => {
    const user = await createFreelancerUser({ membership: "expired" });
    const checkout = await createTransaction({ user: user._id, status: "CREATED", razorpayPaymentId: undefined, capturedAt: null });
    expect(await membershipOf(user)).toMatchObject({
      status: "PENDING",
      hasAccess: false,
      plan: "MONTHLY",
      pendingTransactionId: checkout._id.toHexString(),
    });
  });

  it("ignores captured, refunded and recorded payments when deciding PENDING or FAILED", async () => {
    const user = await createClientUser({ membership: "none" });
    await createTransaction({ user: user._id, status: "CAPTURED" });
    await createTransaction({ user: user._id, status: "REFUNDED" });
    expect(await membershipOf(user)).toEqual(NO_MEMBERSHIP);
  });
});

describe("payment environments", () => {
  it("counts only live and complimentary memberships in a process holding live keys, even where the keys are ignored", async () => {
    // Development and test processes ignore live keys for payments (§21), but
    // must still never treat test payments as valid next to live keys (§18).
    stubRazorpayKeys("live");
    expect(currentPaymentEnvironment()).toBe("LIVE");
    expect(countedMembershipEnvironments()).toEqual(["LIVE", "NONE"]);

    const tested = await createFreelancerUser({ membership: "none" });
    await createSubscription({ user: tested._id, environment: "TEST" });
    expect(await membershipOf(tested)).toMatchObject({ status: "NONE", hasAccess: false });

    const live = await createClientUser({ membership: "none" });
    await createSubscription({ user: live._id, environment: "LIVE" });
    expect(await membershipOf(live)).toMatchObject({ status: "ACTIVE", hasAccess: true });

    const gifted = await createClientUser({ membership: "none" });
    await createSubscription({ user: gifted._id, source: "COMPLIMENTARY", environment: "NONE", priceApplied: 0 });
    expect(await membershipOf(gifted)).toMatchObject({ status: "ACTIVE", source: "COMPLIMENTARY" });

    // A test checkout is not a pending live payment either.
    const checkingOut = await createFreelancerUser({ membership: "none" });
    await createTransaction({ user: checkingOut._id, status: "CREATED", environment: "TEST", razorpayPaymentId: undefined, capturedAt: null });
    expect(await membershipOf(checkingOut)).toMatchObject({ status: "NONE" });
  });

  it("does the same in a local production build that allows development services", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION", "true");
    stubRazorpayKeys("live");
    expect(countedMembershipEnvironments()).toEqual(["LIVE", "NONE"]);
    const tested = await createFreelancerUser({ membership: "none" });
    await createSubscription({ user: tested._id, environment: "TEST" });
    expect(await membershipOf(tested)).toMatchObject({ status: "NONE", hasAccess: false });
  });

  it("counts test and live memberships with test keys", async () => {
    stubRazorpayKeys("test");
    expect(currentPaymentEnvironment()).toBe("TEST");
    expect(countedMembershipEnvironments()).toEqual(["TEST", "LIVE", "NONE"]);
    const tested = await createFreelancerUser({ membership: "none" });
    await createSubscription({ user: tested._id, environment: "TEST" });
    expect(await membershipOf(tested)).toMatchObject({ status: "ACTIVE" });
  });

  it("never counts a paid membership that has no payment environment", async () => {
    // PAYMENT means a verified Razorpay payment, which is always TEST or LIVE;
    // NONE is only for complimentary memberships.
    const user = await createFreelancerUser({ membership: "none" });
    await createSubscription({ user: user._id, source: "PAYMENT", environment: "NONE" });
    expect(await membershipOf(user)).toMatchObject({ status: "NONE", hasAccess: false });

    stubRazorpayKeys("live");
    expect(await membershipOf(user)).toMatchObject({ status: "NONE", hasAccess: false });
  });
});

describe("demo flags and legacy records", () => {
  it("treats records without an isDemo flag as unknown, never as real access", async () => {
    const user = await createClientUser({ membership: "none" });
    await SubscriptionModel.collection.insertOne({
      user: user._id,
      plan: "MONTHLY",
      source: "PAYMENT",
      environment: "TEST",
      priceApplied: 7_900,
      status: "ACTIVE",
      currentPeriodStart: new Date(),
      currentPeriodEnd: daysFromNow(30),
      cancelAtPeriodEnd: false,
    });
    expect(await membershipOf(user)).toMatchObject({ status: "NONE", hasAccess: false });

    await TransactionModel.collection.insertOne({
      user: user._id,
      kind: "SUBSCRIPTION_PAYMENT",
      amount: 7_900,
      status: "CREATED",
      provider: "RAZORPAY",
      environment: "TEST",
      createdAt: new Date(),
    });
    expect(await membershipOf(user)).toMatchObject({ status: "NONE", pendingTransactionId: null });
  });

  it("never grants access from the retired FREE/PREMIUM records", async () => {
    const premium = await createClientUser({ membership: "none" });
    await SubscriptionModel.collection.insertOne({
      user: premium._id,
      plan: "PREMIUM",
      status: "ACTIVE",
      currentPeriodEnd: daysFromNow(30),
      isDemo: false,
    });
    expect(await membershipOf(premium)).toEqual(NO_MEMBERSHIP);

    const free = await createFreelancerUser({ membership: "none" });
    await SubscriptionModel.collection.insertOne({ user: free._id, plan: "FREE", status: "ACTIVE", isDemo: false });
    expect(await membershipOf(free)).toEqual(NO_MEMBERSHIP);
  });

  it("never reports a plan other than MONTHLY or ANNUAL", async () => {
    const user = await createFreelancerUser({ membership: "none" });
    const doc = await createSubscription({ user: user._id });
    await SubscriptionModel.collection.updateOne({ _id: doc._id }, { $set: { plan: "PREMIUM" } });
    const membership = await membershipOf(user);
    expect(membership.plan).toBeNull();
  });

  it("treats a legacy status as ended, never as active", async () => {
    const user = await createClientUser({ membership: "none" });
    const doc = await createSubscription({ user: user._id });
    await SubscriptionModel.collection.updateOne({ _id: doc._id }, { $set: { status: "CANCELLED" } });
    expect(await membershipOf(user)).toMatchObject({ status: "EXPIRED", hasAccess: false });
  });
});
