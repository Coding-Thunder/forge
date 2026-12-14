import type { Types } from "mongoose";
import { getMembership, type Membership } from "@/server/billing/entitlements";
import { SubscriptionModel, type SubscriptionAttrs, type SubscriptionDocument } from "@/server/models/subscription";
import { TransactionModel, type TransactionAttrs, type TransactionDocument } from "@/server/models/transaction";
import { UserModel, type UserAttrs } from "@/server/models/user";
import { DAY_MS, daysFromNow, nextFactoryId } from "./sequence";

/**
 * Payment Shield fixtures (docs/ARCHITECTURE.md §18) for test users.
 *
 * `createUser`, `createClientUser`, `createFreelancerUser`, `createActor` and
 * the auth helpers' `createPasswordUser` give every real CLIENT and
 * FREELANCER account a membership; `membership` picks which one:
 *
 *   active         ACTIVE monthly membership paid with a Razorpay TEST payment,
 *                  30 days left (the default; `createSubscription()` defaults)
 *   none           no billing records at all (status NONE)
 *   pending        an open checkout started just now (status PENDING)
 *   failed         the only checkout failed (status FAILED)
 *   expired        the paid period ended yesterday (status EXPIRED)
 *   refunded       the payment was refunded and access ended (status EXPIRED)
 *   revoked        a Super Admin revoked the membership (status EXPIRED)
 *   complimentary  ACTIVE, granted by a Super Admin (source COMPLIMENTARY)
 *
 * Admins (always STAFF), demo accounts (always DEMO) and accounts without a
 * role get no records, whatever `membership` says.
 *
 * Fixtures write subscriptions and transactions only (no invoices), so they
 * never change revenue figures unless a test asks for "refunded".
 */

export const MEMBERSHIP_FIXTURES = [
  "active",
  "none",
  "pending",
  "failed",
  "expired",
  "refunded",
  "revoked",
  "complimentary",
] as const;
export type MembershipFixture = (typeof MEMBERSHIP_FIXTURES)[number];

/** Whether membership fixtures apply to an account (real CLIENT and FREELANCER accounts). */
export function takesMembershipFixture(user: Pick<UserAttrs, "role" | "isDemo">): boolean {
  return (user.role === "CLIENT" || user.role === "FREELANCER") && !user.isDemo;
}

/** The attributes of `createSubscription()` without overrides: ACTIVE, monthly, intro price, Razorpay TEST, 30 days. */
export function paidSubscriptionAttrs(user: Types.ObjectId, isDemo = false): Partial<SubscriptionAttrs> {
  return {
    user,
    plan: "MONTHLY",
    source: "PAYMENT",
    environment: "TEST",
    priceApplied: 7_900,
    introApplied: true,
    status: "ACTIVE",
    currentPeriodStart: new Date(),
    currentPeriodEnd: daysFromNow(30),
    cancelAtPeriodEnd: false,
    periodsPaid: 1,
    introPeriodsUsed: 1,
    isDemo,
  };
}

function minutesAgo(minutes: number): Date {
  return new Date(Date.now() - minutes * 60 * 1000);
}

async function checkoutTransaction(user: Types.ObjectId, overrides: Partial<TransactionAttrs>): Promise<TransactionDocument> {
  const n = nextFactoryId();
  return TransactionModel.create({
    user,
    kind: "SUBSCRIPTION_PAYMENT",
    amount: 7_900,
    status: "CREATED",
    provider: "RAZORPAY",
    environment: "TEST",
    razorpayOrderId: `order_test${String(n).padStart(8, "0")}`,
    refs: {},
    isDemo: false,
    ...overrides,
  });
}

/** Subscriptions written by a fixture, by user id, so `createSubscription({ user })` can replace them. */
const fixtureSubscriptions = new Map<string, string>();
/** The membership each fixture produced, for `actorFromUser()` (which cannot read the database). */
const fixtureMemberships = new Map<string, Membership>();

async function subscriptionFor(user: Types.ObjectId, attrs: Partial<SubscriptionAttrs>): Promise<SubscriptionDocument> {
  const subscription = await SubscriptionModel.create({ ...paidSubscriptionAttrs(user), ...attrs });
  fixtureSubscriptions.set(user.toHexString(), subscription._id.toHexString());
  return subscription;
}

async function writeFixture(user: Types.ObjectId, fixture: MembershipFixture): Promise<void> {
  switch (fixture) {
    case "none":
      return;
    case "active":
      await subscriptionFor(user, {});
      return;
    case "complimentary":
      await subscriptionFor(user, {
        source: "COMPLIMENTARY",
        environment: "NONE",
        priceApplied: 0,
        introApplied: false,
        periodsPaid: 0,
        introPeriodsUsed: 0,
        grantNote: "Complimentary membership for a partner pilot.",
      });
      return;
    case "pending": {
      const subscription = await subscriptionFor(user, {
        status: "PENDING",
        currentPeriodStart: null,
        currentPeriodEnd: null,
        periodsPaid: 0,
        introPeriodsUsed: 0,
      });
      const checkout = await checkoutTransaction(user, { status: "CREATED", refs: { subscription: subscription._id } });
      subscription.lastTransaction = checkout._id;
      await subscription.save();
      return;
    }
    case "failed": {
      const subscription = await subscriptionFor(user, {
        status: "FAILED",
        currentPeriodStart: null,
        currentPeriodEnd: null,
        periodsPaid: 0,
        introPeriodsUsed: 0,
      });
      const checkout = await checkoutTransaction(user, {
        status: "FAILED",
        failureReason: "The bank declined the payment.",
        refs: { subscription: subscription._id },
      });
      subscription.lastTransaction = checkout._id;
      await subscription.save();
      return;
    }
    case "expired":
      await subscriptionFor(user, {
        status: "EXPIRED",
        endedReason: "EXPIRED",
        currentPeriodStart: new Date(Date.now() - 31 * DAY_MS),
        currentPeriodEnd: new Date(Date.now() - DAY_MS),
      });
      return;
    case "refunded": {
      const endedAt = minutesAgo(1);
      const subscription = await subscriptionFor(user, {
        status: "EXPIRED",
        endedReason: "REFUNDED",
        currentPeriodStart: new Date(Date.now() - 2 * DAY_MS),
        currentPeriodEnd: endedAt,
      });
      const n = nextFactoryId();
      const payment = await checkoutTransaction(user, {
        status: "REFUNDED",
        razorpayPaymentId: `pay_test${String(n).padStart(8, "0")}`,
        signatureVerifiedAt: new Date(Date.now() - 2 * DAY_MS),
        capturedAt: new Date(Date.now() - 2 * DAY_MS),
        refs: { subscription: subscription._id },
      });
      subscription.lastTransaction = payment._id;
      await subscription.save();
      return;
    }
    case "revoked": {
      const endedAt = minutesAgo(1);
      await subscriptionFor(user, {
        status: "EXPIRED",
        endedReason: "REVOKED",
        currentPeriodStart: new Date(Date.now() - 2 * DAY_MS),
        currentPeriodEnd: endedAt,
        revokedAt: endedAt,
      });
      return;
    }
  }
}

/**
 * Writes the billing records of `fixture` for a CLIENT or FREELANCER account
 * (nothing for other accounts) and returns the membership `getMembership()`
 * now computes for it.
 */
export async function applyMembershipFixture(
  user: { _id: Types.ObjectId } & Pick<UserAttrs, "role" | "isDemo">,
  fixture: MembershipFixture,
): Promise<Membership> {
  if (!(MEMBERSHIP_FIXTURES as readonly string[]).includes(fixture)) {
    throw new Error(`tests/factories: unknown membership fixture "${String(fixture)}"`);
  }
  const subject = { id: user._id.toHexString(), role: user.role ?? null, isDemo: Boolean(user.isDemo) };
  if (takesMembershipFixture(user)) await writeFixture(user._id, fixture);
  const membership = await getMembership(subject);
  fixtureMemberships.set(subject.id, membership);
  return membership;
}

/** The membership a factory computed for `userId` (see `actorFromUser`). */
export function fixtureMembershipOf(userId: string): Membership | undefined {
  return fixtureMemberships.get(userId);
}

/**
 * Called by `createSubscription({ user })` for real subscriptions: removes the
 * subscription a fixture wrote for that user (a user may have only one), so
 * the test's own subscription replaces it.
 */
export async function releaseFixtureSubscription(user: Types.ObjectId): Promise<void> {
  const key = user.toHexString();
  const subscriptionId = fixtureSubscriptions.get(key);
  if (!subscriptionId) return;
  fixtureSubscriptions.delete(key);
  await SubscriptionModel.deleteOne({ _id: subscriptionId, user });
}

/** Recomputes the remembered membership of a factory user after its billing records changed. */
export async function refreshFixtureMembership(user: Types.ObjectId): Promise<void> {
  const key = user.toHexString();
  if (!fixtureMemberships.has(key)) return;
  const doc = await UserModel.findById(user).select({ role: 1, isDemo: 1 }).lean();
  if (!doc) {
    fixtureMemberships.delete(key);
    return;
  }
  fixtureMemberships.set(key, await getMembership({ id: key, role: doc.role ?? null, isDemo: Boolean(doc.isDemo) }));
}
