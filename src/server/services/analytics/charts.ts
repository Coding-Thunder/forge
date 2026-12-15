import "server-only";
import type { PipelineStage, Types } from "mongoose";
import {
  CONTRACT_STATUSES,
  CONTRACT_STATUS_LABELS,
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_PLAN_LABELS,
  type ContractStatus,
  type SubscriptionPlan,
} from "@/lib/domain/enums";
import type { Viewer } from "@/server/auth/viewer";
import { countedMembershipEnvironments } from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import { CategoryModel } from "@/server/models/category";
import { ContractModel } from "@/server/models/contract";
import { JobModel } from "@/server/models/job";
import { ProposalModel } from "@/server/models/proposal";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import {
  CONTRACT_REFERENCES,
  JOB_REFERENCES,
  PROPOSAL_REFERENCES,
  SUBSCRIPTION_REFERENCES,
  countScoped,
  scopedStages,
} from "./genuine";
import { MONEY_ENVIRONMENTS, memberUsersMatch, type MoneyEnvironment } from "./overview";
import {
  assertAnalyticsAccess,
  bucketKey,
  cachedAnalytics,
  dateTruncExpression,
  isTestModeVisible,
  scopeMatch,
  timeBuckets,
  type AnalyticsScope,
  type TimeBucket,
} from "./shared";

/**
 * Charts for /admin/analytics (F8). Monthly series cover the last 12 months
 * in India time. The production scope counts genuine records only, with the
 * same rules as the overview (./genuine.ts), so the funnel and the overview
 * always agree. Membership charts exist only there: LIVE and TEST are
 * separate series, complimentary memberships never count as revenue, and the
 * demo scope has no membership or money figures at all (null).
 */

interface PeriodPoint {
  key: string;
  label: string;
  short: string;
}

export interface UsersByRolePointDTO extends PeriodPoint {
  freelancers: number;
  clients: number;
  /** Signed up but has not chosen a role yet. */
  noRole: number;
}

export interface CountItemDTO {
  key: string;
  label: string;
  count: number;
}

export interface RevenuePointDTO extends PeriodPoint {
  /** Membership payments captured that month minus refunds issued that month, paise. */
  amount: number;
}

export interface NewVsRenewingPointDTO extends PeriodPoint {
  /** Members' first membership payment. */
  newMembers: number;
  /** Every later membership payment (renewals and plan changes). */
  renewals: number;
}

export interface MembersByPlanDTO {
  plan: SubscriptionPlan;
  label: string;
  paidLive: number;
  paidTest: number;
  complimentary: number;
}

export interface AnalyticsChartsDTO {
  scope: AnalyticsScope;
  generatedAt: string;
  usersByRole: UsersByRolePointDTO[];
  jobsByCategory: CountItemDTO[];
  proposalFunnel: CountItemDTO[];
  contractsByStatus: CountItemDTO[];
  /** Genuine membership charts; null in the demo scope (sample data has no money or memberships). */
  membershipRevenue: Record<MoneyEnvironment, RevenuePointDTO[]> | null;
  activeMembersByPlan: MembersByPlanDTO[] | null;
  membershipStatusMix: CountItemDTO[] | null;
  newVsRenewing: Record<MoneyEnvironment, NewVsRenewingPointDTO[]> | null;
  /** Whether the page shows the TEST series and counts (`isTestModeVisible`; false in the demo scope). */
  testModeVisible: boolean;
}

const TOP_CATEGORIES = 8;

function period(bucket: TimeBucket): PeriodPoint {
  return { key: bucket.key, label: bucket.label, short: bucket.short };
}

async function usersByRole(scope: AnalyticsScope, buckets: TimeBucket[]): Promise<UsersByRolePointDTO[]> {
  const rows = await UserModel.aggregate<{ _id: { period: Date; role: string | null }; count: number }>([
    { $match: { ...memberUsersMatch(scope), createdAt: { $gte: buckets[0].start } } },
    {
      $group: {
        _id: { period: dateTruncExpression("$createdAt", "month"), role: { $ifNull: ["$role", null] } },
        count: { $sum: 1 },
      },
    },
  ]);
  const points = new Map(buckets.map((bucket) => [bucket.key, { ...period(bucket), freelancers: 0, clients: 0, noRole: 0 }]));
  for (const row of rows) {
    const point = points.get(bucketKey(row._id.period));
    if (!point) continue;
    if (row._id.role === "FREELANCER") point.freelancers += row.count;
    else if (row._id.role === "CLIENT") point.clients += row.count;
    else point.noRole += row.count;
  }
  return [...points.values()];
}

async function jobsByCategory(scope: AnalyticsScope): Promise<CountItemDTO[]> {
  const rows = await JobModel.aggregate<{ _id: Types.ObjectId | null; count: number }>([
    ...scopedStages(scope, { publishedAt: { $ne: null } }, JOB_REFERENCES),
    { $group: { _id: "$category", count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
  ]);
  const categories = await CategoryModel.find({}).select({ name: 1 }).lean();
  const names = new Map(categories.map((category) => [category._id.toHexString(), category.name]));
  const items = rows.map((row) => {
    const id = row._id ? row._id.toHexString() : "none";
    return { key: id, label: names.get(id) ?? "Unknown category", count: row.count };
  });
  if (items.length <= TOP_CATEGORIES) return items;
  const top = items.slice(0, TOP_CATEGORIES - 1);
  const rest = items.slice(TOP_CATEGORIES - 1).reduce((sum, item) => sum + item.count, 0);
  return [...top, { key: "other", label: "Other categories", count: rest }];
}

/** Sent, shortlisted, hired and completed, counted like the overview's applications and completed projects. */
async function proposalFunnel(scope: AnalyticsScope): Promise<CountItemDTO[]> {
  const [sent, shortlisted, hired, completed] = await Promise.all([
    countScoped(ProposalModel, scope, {}, PROPOSAL_REFERENCES),
    countScoped(
      ProposalModel,
      scope,
      { $or: [{ status: { $in: ["SHORTLISTED", "ACCEPTED"] } }, { "statusHistory.status": "SHORTLISTED" }] },
      PROPOSAL_REFERENCES,
    ),
    countScoped(ProposalModel, scope, { status: "ACCEPTED" }, PROPOSAL_REFERENCES),
    countScoped(ContractModel, scope, { status: "COMPLETED" }, CONTRACT_REFERENCES),
  ]);
  return [
    { key: "sent", label: "Proposals sent", count: sent },
    { key: "shortlisted", label: "Shortlisted or hired", count: shortlisted },
    { key: "hired", label: "Hired", count: hired },
    { key: "completed", label: "Contracts completed", count: completed },
  ];
}

async function contractsByStatus(scope: AnalyticsScope): Promise<CountItemDTO[]> {
  const rows = await ContractModel.aggregate<{ _id: ContractStatus; count: number }>([
    ...scopedStages(scope, {}, CONTRACT_REFERENCES),
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);
  const counts = new Map(rows.map((row) => [row._id, row.count]));
  return CONTRACT_STATUSES.map((status) => ({ key: status, label: CONTRACT_STATUS_LABELS[status], count: counts.get(status) ?? 0 }));
}

/** Genuine membership payments through Razorpay (captured, including those refunded later). */
const MEMBERSHIP_PAYMENT_MATCH = {
  ...scopeMatch("production"),
  kind: "SUBSCRIPTION_PAYMENT",
  provider: "RAZORPAY",
  status: { $in: ["CAPTURED", "REFUNDED"] },
  environment: { $in: [...MONEY_ENVIRONMENTS] },
};

function isMoneyEnvironment(value: unknown): value is MoneyEnvironment {
  return value === "LIVE" || value === "TEST";
}

async function membershipRevenue(buckets: TimeBucket[]): Promise<Record<MoneyEnvironment, RevenuePointDTO[]>> {
  const since = buckets[0].start;
  const pipeline: PipelineStage[] = [
    {
      $match: {
        ...scopeMatch("production"),
        provider: "RAZORPAY",
        environment: { $in: [...MONEY_ENVIRONMENTS] },
        $or: [{ kind: "SUBSCRIPTION_PAYMENT", status: { $in: ["CAPTURED", "REFUNDED"] } }, { kind: "REFUND" }],
      },
    },
    { $addFields: { at: { $ifNull: ["$capturedAt", "$createdAt"] } } },
    { $match: { at: { $gte: since } } },
    {
      $lookup: {
        from: TransactionModel.collection.name,
        localField: "refundOf",
        foreignField: "_id",
        as: "original",
        pipeline: [{ $project: { kind: 1 } }],
      },
    },
    {
      $match: {
        $or: [{ kind: "SUBSCRIPTION_PAYMENT" }, { "original.kind": "SUBSCRIPTION_PAYMENT" }],
      },
    },
    {
      $group: {
        _id: { period: dateTruncExpression("$at", "month"), environment: "$environment" },
        amount: { $sum: { $cond: [{ $eq: ["$kind", "REFUND"] }, { $multiply: ["$amount", -1] }, "$amount"] } },
      },
    },
  ];
  const rows = await TransactionModel.aggregate<{ _id: { period: Date; environment: string }; amount: number }>(pipeline);
  const result = {
    LIVE: buckets.map((bucket) => ({ ...period(bucket), amount: 0 })),
    TEST: buckets.map((bucket) => ({ ...period(bucket), amount: 0 })),
  } satisfies Record<MoneyEnvironment, RevenuePointDTO[]>;
  for (const row of rows) {
    if (!isMoneyEnvironment(row._id.environment)) continue;
    const point = result[row._id.environment].find((entry) => entry.key === bucketKey(row._id.period));
    if (point) point.amount += row.amount;
  }
  return result;
}

async function newVsRenewing(buckets: TimeBucket[]): Promise<Record<MoneyEnvironment, NewVsRenewingPointDTO[]>> {
  const rows = await TransactionModel.aggregate<{ _id: { period: Date; environment: string; first: boolean }; count: number }>([
    { $match: MEMBERSHIP_PAYMENT_MATCH },
    { $addFields: { at: { $ifNull: ["$capturedAt", "$createdAt"] } } },
    {
      $setWindowFields: {
        partitionBy: { user: "$user", environment: "$environment" },
        sortBy: { at: 1 },
        output: { sequence: { $documentNumber: {} } },
      },
    },
    { $match: { at: { $gte: buckets[0].start } } },
    {
      $group: {
        _id: { period: dateTruncExpression("$at", "month"), environment: "$environment", first: { $eq: ["$sequence", 1] } },
        count: { $sum: 1 },
      },
    },
  ]);
  const result = {
    LIVE: buckets.map((bucket) => ({ ...period(bucket), newMembers: 0, renewals: 0 })),
    TEST: buckets.map((bucket) => ({ ...period(bucket), newMembers: 0, renewals: 0 })),
  } satisfies Record<MoneyEnvironment, NewVsRenewingPointDTO[]>;
  for (const row of rows) {
    if (!isMoneyEnvironment(row._id.environment)) continue;
    const point = result[row._id.environment].find((entry) => entry.key === bucketKey(row._id.period));
    if (!point) continue;
    if (row._id.first) point.newMembers += row.count;
    else point.renewals += row.count;
  }
  return result;
}

/** Running genuine memberships by plan, counted like the /admin/subscriptions summary. */
async function activeMembersByPlan(now: Date): Promise<MembersByPlanDTO[]> {
  const rows = await SubscriptionModel.aggregate<{ _id: { plan: string; source: string; environment: string }; count: number }>([
    ...scopedStages("production", { status: "ACTIVE", currentPeriodEnd: { $gt: now } }, SUBSCRIPTION_REFERENCES),
    { $group: { _id: { plan: "$plan", source: "$source", environment: "$environment" }, count: { $sum: 1 } } },
  ]);
  return SUBSCRIPTION_PLANS.map((plan) => {
    const entry: MembersByPlanDTO = { plan, label: SUBSCRIPTION_PLAN_LABELS[plan], paidLive: 0, paidTest: 0, complimentary: 0 };
    for (const row of rows) {
      if (row._id.plan !== plan) continue;
      if (row._id.source === "COMPLIMENTARY") entry.complimentary += row.count;
      else if (row._id.environment === "LIVE") entry.paidLive += row.count;
      else if (row._id.environment === "TEST") entry.paidTest += row.count;
    }
    return entry;
  });
}

const MEMBERSHIP_MIX_LABELS = {
  ACTIVE_PAID: "Active (paid)",
  ACTIVE_COMPLIMENTARY: "Active (complimentary)",
  PENDING: "Awaiting payment",
  FAILED: "Payment failed",
  // Named like the users list and /admin/subscriptions (MEMBERSHIP_STATUS_LABELS.EXPIRED).
  ENDED: "Expired",
  NONE: "No membership",
} as const;
type MembershipMixKey = keyof typeof MEMBERSHIP_MIX_LABELS;

/**
 * Genuine accounts by the state of their membership record (one per
 * account). This reads the stored records; the live status a member sees is
 * computed per request and can differ briefly (for example a checkout that
 * expired). Like `getMembership` (§18), it reads only records in an
 * environment that gives access in this process, so a test-mode membership
 * is never an active paid member in a real production deployment.
 */
async function membershipStatusMix(now: Date): Promise<CountItemDTO[]> {
  const rows = await UserModel.aggregate<{ _id: MembershipMixKey; count: number }>([
    { $match: memberUsersMatch("production") },
    {
      $lookup: {
        from: SubscriptionModel.collection.name,
        localField: "_id",
        foreignField: "user",
        as: "membership",
        pipeline: [
          { $match: { isDemo: false, environment: { $in: countedMembershipEnvironments() } } },
          { $sort: { currentPeriodEnd: -1, createdAt: -1 } },
          { $limit: 1 },
          { $project: { status: 1, source: 1, currentPeriodEnd: 1 } },
        ],
      },
    },
    { $project: { membership: { $first: "$membership" } } },
    {
      $project: {
        bucket: {
          $switch: {
            branches: [
              { case: { $eq: [{ $ifNull: ["$membership", null] }, null] }, then: "NONE" },
              {
                case: {
                  $and: [
                    { $eq: ["$membership.status", "ACTIVE"] },
                    { $gt: ["$membership.currentPeriodEnd", now] },
                    { $eq: ["$membership.source", "COMPLIMENTARY"] },
                  ],
                },
                then: "ACTIVE_COMPLIMENTARY",
              },
              {
                case: { $and: [{ $eq: ["$membership.status", "ACTIVE"] }, { $gt: ["$membership.currentPeriodEnd", now] }] },
                then: "ACTIVE_PAID",
              },
              { case: { $eq: ["$membership.status", "PENDING"] }, then: "PENDING" },
              { case: { $eq: ["$membership.status", "FAILED"] }, then: "FAILED" },
            ],
            default: "ENDED",
          },
        },
      },
    },
    { $group: { _id: "$bucket", count: { $sum: 1 } } },
  ]);
  const counts = new Map(rows.map((row) => [row._id, row.count]));
  return (Object.keys(MEMBERSHIP_MIX_LABELS) as MembershipMixKey[]).map((key) => ({
    key,
    label: MEMBERSHIP_MIX_LABELS[key],
    count: counts.get(key) ?? 0,
  }));
}

interface MembershipCharts {
  revenue: Record<MoneyEnvironment, RevenuePointDTO[]>;
  members: MembersByPlanDTO[];
  mix: CountItemDTO[];
  cohorts: Record<MoneyEnvironment, NewVsRenewingPointDTO[]>;
}

/** The genuine membership charts (production scope only). */
async function loadMembershipCharts(months: TimeBucket[], now: Date): Promise<MembershipCharts> {
  const [revenue, members, mix, cohorts] = await Promise.all([
    membershipRevenue(months),
    activeMembersByPlan(now),
    membershipStatusMix(now),
    newVsRenewing(months),
  ]);
  return { revenue, members, mix, cohorts };
}

/**
 * TEST figures in the membership charts (0 when they hold none): test
 * payments in the window, months with test revenue or refunds, and running
 * test memberships.
 */
function testFigures(membership: MembershipCharts): number {
  return (
    membership.cohorts.TEST.reduce((sum, point) => sum + point.newMembers + point.renewals, 0) +
    membership.revenue.TEST.filter((point) => point.amount !== 0).length +
    membership.members.reduce((sum, row) => sum + row.paidTest, 0)
  );
}

async function loadCharts(scope: AnalyticsScope): Promise<AnalyticsChartsDTO> {
  await connectDB();
  const now = new Date();
  const months = timeBuckets("month", now);
  const [roles, categories, funnel, contracts, membership] = await Promise.all([
    usersByRole(scope, months),
    jobsByCategory(scope),
    proposalFunnel(scope),
    contractsByStatus(scope),
    scope === "production" ? loadMembershipCharts(months, now) : null,
  ]);
  return {
    scope,
    generatedAt: now.toISOString(),
    usersByRole: roles,
    jobsByCategory: categories,
    proposalFunnel: funnel,
    contractsByStatus: contracts,
    membershipRevenue: membership?.revenue ?? null,
    activeMembersByPlan: membership?.members ?? null,
    membershipStatusMix: membership?.mix ?? null,
    newVsRenewing: membership?.cohorts ?? null,
    testModeVisible: membership !== null && isTestModeVisible(testFigures(membership)),
  };
}

/** Everything /admin/analytics draws (cached 60 s per scope). */
export async function getAnalyticsCharts(viewer: Pick<Viewer, "role">, scope: AnalyticsScope): Promise<AnalyticsChartsDTO> {
  assertAnalyticsAccess(viewer);
  return cachedAnalytics("charts", scope, () => loadCharts(scope));
}
