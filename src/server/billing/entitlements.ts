import "server-only";
import { Types, type QueryFilter } from "mongoose";
import { env, testKeysAllowedFor } from "@/lib/env";
import type { PlanLimits } from "@/lib/domain/platform-settings";
import {
  MEMBERSHIP_STATUSES,
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_SOURCES,
  type MembershipStatus,
  type PaymentEnvironment,
  type SubscriptionPlan,
  type SubscriptionSource,
} from "@/lib/domain/enums";
import type { Role } from "@/server/auth/rbac";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIsoOrNull } from "@/server/db/dto";
import { ForbiddenError, MembershipRequiredError, PlanLimitError } from "@/server/errors";
import { JobModel } from "@/server/models/job";
import { ProposalModel } from "@/server/models/proposal";
import { SubscriptionModel, type SubscriptionAttrs } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { getPlatformSettings } from "@/server/services/settings";

/**
 * Membership and entitlements: the Payment Shield's source of truth
 * (docs/ARCHITECTURE.md §18). A paid membership is mandatory before CLIENT
 * and FREELANCER accounts use marketplace functionality; there is no free tier.
 *
 * Status, computed from the database on every call:
 * - STAFF: ADMIN and SUPER_ADMIN (exempt, never billed).
 * - DEMO: demo accounts (`user.isDemo`, which sign-up can never set). Never
 *   derived from settings and never granted to a real account.
 * - ACTIVE: a subscription with `isDemo` false, status ACTIVE,
 *   `currentPeriodEnd` in the future, `source` PAYMENT (with a TEST or LIVE
 *   `environment`: a verified Razorpay payment) or COMPLIMENTARY, and an
 *   `environment` this process counts (see `countedMembershipEnvironments`:
 *   test and live payments never mix). Subscriptions without a recognised
 *   `source`, and records without an explicit `isDemo: false`, never grant
 *   access.
 * - Otherwise PENDING (an open checkout: a SUBSCRIPTION_PAYMENT transaction in
 *   CREATED/PENDING less than 24 hours old, in the current payment
 *   environment), FAILED (the latest such checkout failed), EXPIRED (a period
 *   existed and ended, or was refunded or revoked) or NONE.
 *
 * `hasAccess` is true for STAFF, DEMO and ACTIVE only. Pending and failed
 * payments never unlock anything. Demo subscriptions and demo transactions
 * never count for anyone.
 *
 * Member limits (proposals per Asia/Kolkata calendar month, open jobs) come
 * from the platform settings. A proposal that is withdrawn and submitted again
 * in the same month counts once; open jobs are status OPEN and not deleted.
 */

/** Defined with their labels in `@/lib/domain/enums` (client components need them too). */
export { MEMBERSHIP_STATUSES, type MembershipStatus };
export const MEMBERSHIP_SOURCES = SUBSCRIPTION_SOURCES;
export type MembershipSource = SubscriptionSource;

export interface Membership {
  status: MembershipStatus;
  /** STAFF, DEMO or ACTIVE. */
  hasAccess: boolean;
  /** MONTHLY or ANNUAL when a membership exists or existed. */
  plan: SubscriptionPlan | null;
  source: MembershipSource | null;
  subscriptionId: string | null;
  /** ISO end of the current (or last) paid period. */
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  /** ACTIVE and the period ends within 3 days. */
  renewalDueSoon: boolean;
  /** The open checkout transaction, when there is one. */
  pendingTransactionId: string | null;
}

export interface MembershipSubject {
  id: string;
  role: Role | null;
  isDemo: boolean;
}

export interface Entitlements extends Membership {
  proposalsPerMonth: number;
  proposalsUsedThisMonth: number;
  openJobsLimit: number;
  openJobsCount: number;
}

export const PENDING_CHECKOUT_WINDOW_MS = 24 * 60 * 60 * 1000;
export const RENEWAL_REMINDER_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const OPEN_CHECKOUT_STATUSES = new Set(["CREATED", "PENDING"]);
const ENDED_SUBSCRIPTION_STATUSES = new Set(["EXPIRED"]);
const SUBSCRIPTION_SCAN_LIMIT = 20;

function membershipWithoutSubscription(status: MembershipStatus, hasAccess: boolean): Membership {
  return {
    status,
    hasAccess,
    plan: null,
    source: null,
    subscriptionId: null,
    periodEnd: null,
    cancelAtPeriodEnd: false,
    renewalDueSoon: false,
    pendingTransactionId: null,
  };
}

/** The membership of someone who has never paid (also used for unknown users). */
export const NO_MEMBERSHIP: Readonly<Membership> = Object.freeze(membershipWithoutSubscription("NONE", false));

/**
 * The source that lets a subscription count, or null. PAYMENT counts only
 * with a TEST or LIVE environment (a Razorpay payment); NONE is for
 * complimentary memberships.
 */
function membershipSource(doc: { source?: unknown; environment?: unknown }): MembershipSource | null {
  if (doc.source === "COMPLIMENTARY") return "COMPLIMENTARY";
  if (doc.source === "PAYMENT" && (doc.environment === "TEST" || doc.environment === "LIVE")) return "PAYMENT";
  return null;
}

function knownPlan(value: unknown): SubscriptionPlan | null {
  return (SUBSCRIPTION_PLANS as readonly unknown[]).includes(value) ? (value as SubscriptionPlan) : null;
}

/**
 * Razorpay mode of the keys this process holds (TEST or LIVE), or null
 * without keys. Live keys make it LIVE even where this process does not use
 * them for payments (development, tests, local production builds; see
 * `razorpayState()`): test payments never count next to live keys (§18).
 */
export function currentPaymentEnvironment(): Extract<PaymentEnvironment, "TEST" | "LIVE"> | null {
  const settings = env();
  const keyId = settings.RAZORPAY_KEY_ID;
  if (keyId?.startsWith("rzp_live_")) return "LIVE";
  // A real production deployment ignores test keys (razorpayState() "test-keys-ignored"), so test payments never count
  // there, unless RAZORPAY_LIVE_CHECKOUT_ENABLED is on (one switch for both key types, owner decision 2026-12-18, §21).
  if (keyId?.startsWith("rzp_test_")) return testKeysAllowedFor(settings) ? "TEST" : null;
  return null;
}

/**
 * Subscription environments that grant access in this process (§18: test and
 * live payments never mix). Live keys: LIVE and NONE (complimentary). Test
 * keys: TEST, LIVE and NONE. Without keys: LIVE and NONE in a real production
 * server; development, tests and local production-build testing also count
 * TEST.
 */
export function countedMembershipEnvironments(): PaymentEnvironment[] {
  const current = currentPaymentEnvironment();
  if (current === "LIVE") return ["LIVE", "NONE"];
  if (current === "TEST") return ["TEST", "LIVE", "NONE"];
  const settings = env();
  const realProduction = settings.NODE_ENV === "production" && !settings.FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION;
  return realProduction ? ["LIVE", "NONE"] : ["TEST", "LIVE", "NONE"];
}

/**
 * The ACTIVE rule of `getMembership` as a query on `subscriptions`: a real
 * subscription that is ACTIVE, whose period has not ended at `now`, in a
 * counted environment, with a source that counts (complimentary, or a TEST or
 * LIVE Razorpay payment). The directory lists real freelancers only while one
 * exists (`listedMemberStages`, §18).
 */
export function activeMembershipQuery(now: Date = new Date()): QueryFilter<SubscriptionAttrs> {
  return {
    isDemo: false,
    status: "ACTIVE",
    currentPeriodEnd: { $gt: now },
    environment: { $in: countedMembershipEnvironments() },
    $or: [{ source: "COMPLIMENTARY" }, { source: "PAYMENT", environment: { $in: ["TEST", "LIVE"] } }],
  };
}

/** Checkout transactions that decide PENDING/FAILED: the current environment only (or every counted paid one without keys). */
function checkoutEnvironments(): PaymentEnvironment[] {
  const current = currentPaymentEnvironment();
  if (current) return [current];
  return countedMembershipEnvironments().filter((environment) => environment !== "NONE");
}

/** [start, end) of the Asia/Kolkata calendar month that contains `now`, as UTC instants. */
export function kolkataMonthRange(now: Date = new Date()): { start: Date; end: Date } {
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  return {
    start: new Date(Date.UTC(year, month, 1) - IST_OFFSET_MS),
    end: new Date(Date.UTC(year, month + 1, 1) - IST_OFFSET_MS),
  };
}

/** Membership status of a user (see the module comment for the rules). */
export async function getMembership(user: MembershipSubject, now: Date = new Date()): Promise<Membership> {
  if (user.role === "ADMIN" || user.role === "SUPER_ADMIN") return membershipWithoutSubscription("STAFF", true);
  if (user.isDemo) return membershipWithoutSubscription("DEMO", true);
  if (!isObjectIdString(user.id)) return { ...NO_MEMBERSHIP };

  await connectDB();
  const [subscriptions, latestCheckout] = await Promise.all([
    SubscriptionModel.find({
      user: user.id,
      isDemo: false,
      environment: { $in: countedMembershipEnvironments() },
    })
      .sort({ currentPeriodEnd: -1, createdAt: -1 })
      .limit(SUBSCRIPTION_SCAN_LIMIT)
      .lean(),
    TransactionModel.findOne({
      user: user.id,
      kind: "SUBSCRIPTION_PAYMENT",
      isDemo: false,
      environment: { $in: checkoutEnvironments() },
    })
      .sort({ createdAt: -1 })
      .select({ _id: 1, status: 1, createdAt: 1 })
      .lean(),
  ]);

  const sourced = subscriptions.flatMap((doc) => {
    const source = membershipSource(doc);
    return source ? [{ doc, source }] : [];
  });
  const active = sourced.find(
    ({ doc }) => doc.status === "ACTIVE" && doc.currentPeriodEnd instanceof Date && doc.currentPeriodEnd > now,
  );
  const ended = sourced.find(({ doc }) => doc.currentPeriodEnd instanceof Date || ENDED_SUBSCRIPTION_STATUSES.has(doc.status));
  const openCheckout =
    latestCheckout &&
    OPEN_CHECKOUT_STATUSES.has(latestCheckout.status) &&
    latestCheckout.createdAt instanceof Date &&
    now.getTime() - latestCheckout.createdAt.getTime() < PENDING_CHECKOUT_WINDOW_MS
      ? latestCheckout
      : null;

  let status: MembershipStatus;
  if (active) status = "ACTIVE";
  else if (openCheckout) status = "PENDING";
  else if (latestCheckout?.status === "FAILED") status = "FAILED";
  else if (ended) status = "EXPIRED";
  else status = "NONE";

  const shown = active ?? ended ?? null;
  const periodEnd = shown?.doc.currentPeriodEnd ?? null;
  return {
    status,
    hasAccess: status === "ACTIVE",
    plan: shown ? knownPlan(shown.doc.plan) : null,
    source: shown?.source ?? null,
    subscriptionId: shown ? shown.doc._id.toHexString() : null,
    periodEnd: toIsoOrNull(periodEnd),
    cancelAtPeriodEnd: Boolean(active?.doc.cancelAtPeriodEnd),
    renewalDueSoon: Boolean(active && periodEnd && periodEnd.getTime() - now.getTime() <= RENEWAL_REMINDER_WINDOW_MS),
    pendingTransactionId: openCheckout ? openCheckout._id.toHexString() : null,
  };
}

/** Member limits from the platform settings (§18 `plans.member`). */
async function memberLimits(): Promise<PlanLimits> {
  return (await getPlatformSettings()).plans.member;
}

/**
 * Proposals the freelancer sent this Asia/Kolkata month: created this month,
 * or (re)submitted this month after a withdrawal. A SUBMITTED entry that
 * follows SHORTLISTED is the client taking the proposal off the shortlist,
 * not a submission, so it does not use the allowance.
 */
export async function countProposalsThisMonth(userId: string, now: Date = new Date()): Promise<number> {
  if (!isObjectIdString(userId)) return 0;
  const { start, end } = kolkataMonthRange(now);
  const inMonth = (field: string) => ({ $and: [{ $gte: [field, start] }, { $lt: [field, end] }] });
  const history = { $ifNull: ["$statusHistory", []] };
  const resubmittedThisMonth = {
    $anyElementTrue: [
      {
        $map: {
          input: { $range: [0, { $size: history }] },
          as: "i",
          in: {
            $let: {
              vars: {
                entry: { $arrayElemAt: [history, "$$i"] },
                previous: { $cond: [{ $gt: ["$$i", 0] }, { $arrayElemAt: [history, { $subtract: ["$$i", 1] }] }, null] },
              },
              in: {
                $and: [
                  { $eq: ["$$entry.status", "SUBMITTED"] },
                  { $ne: [{ $ifNull: ["$$previous.status", null] }, "SHORTLISTED"] },
                  inMonth("$$entry.at"),
                ],
              },
            },
          },
        },
      },
    ],
  };
  const [result] = await ProposalModel.aggregate<{ count: number }>([
    {
      $match: {
        freelancer: new Types.ObjectId(userId),
        $or: [{ statusHistory: { $elemMatch: { status: "SUBMITTED", at: { $gte: start, $lt: end } } } }, { createdAt: { $gte: start, $lt: end } }],
      },
    },
    { $match: { $expr: { $or: [inMonth("$createdAt"), resubmittedThisMonth] } } },
    { $count: "count" },
  ]);
  return result?.count ?? 0;
}

export async function countOpenJobs(userId: string): Promise<number> {
  return JobModel.countDocuments({ client: userId, status: "OPEN", deletedAt: null });
}

/** Membership plus member limits and current usage. Unknown users get NONE and zero usage. */
export async function getEntitlements(userId: string): Promise<Entitlements> {
  const limits = await memberLimits();
  const usage = {
    proposalsPerMonth: limits.freelancerProposalsPerMonth,
    openJobsLimit: limits.clientOpenJobs,
  };
  if (!isObjectIdString(userId)) return { ...NO_MEMBERSHIP, ...usage, proposalsUsedThisMonth: 0, openJobsCount: 0 };

  await connectDB();
  const user = await UserModel.findById(userId).select({ role: 1, isDemo: 1 }).lean();
  if (!user) return { ...NO_MEMBERSHIP, ...usage, proposalsUsedThisMonth: 0, openJobsCount: 0 };

  const now = new Date();
  const [membership, proposalsUsedThisMonth, openJobsCount] = await Promise.all([
    getMembership({ id: userId, role: user.role ?? null, isDemo: Boolean(user.isDemo) }, now),
    countProposalsThisMonth(userId, now),
    countOpenJobs(userId),
  ]);
  return { ...membership, ...usage, proposalsUsedThisMonth, openJobsCount };
}

/** Throws MembershipRequiredError without membership access, then PlanLimitError at the monthly allowance. */
export async function assertCanSubmitProposal(actor: Actor): Promise<void> {
  if (actor.role !== "FREELANCER") throw new ForbiddenError("Only freelancers can send proposals.");
  const entitlements = await getEntitlements(actor.id);
  if (!entitlements.hasAccess) throw new MembershipRequiredError();
  if (entitlements.proposalsUsedThisMonth < entitlements.proposalsPerMonth) return;
  throw new PlanLimitError(
    `You have sent all ${entitlements.proposalsPerMonth} proposals included in your membership this month. Your allowance resets at the start of next month.`,
  );
}

/** Throws MembershipRequiredError without membership access, then PlanLimitError at the open job limit. */
export async function assertCanOpenJob(actor: Actor): Promise<void> {
  if (actor.role !== "CLIENT") throw new ForbiddenError("Only clients can publish jobs.");
  const entitlements = await getEntitlements(actor.id);
  if (!entitlements.hasAccess) throw new MembershipRequiredError();
  if (entitlements.openJobsCount < entitlements.openJobsLimit) return;
  throw new PlanLimitError(
    `Your membership allows ${entitlements.openJobsLimit} open jobs at a time. Close or pause a job before publishing another.`,
  );
}
