import "server-only";
import type { PipelineStage } from "mongoose";
import type { AccountStatus, DisputeStatus, ReportReason, ReportTargetType, Role } from "@/lib/domain/enums";
import type { Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { toIso } from "@/server/db/dto";
import { ContractModel } from "@/server/models/contract";
import { DisputeModel } from "@/server/models/dispute";
import { JobModel } from "@/server/models/job";
import { ProposalModel } from "@/server/models/proposal";
import { ReportModel } from "@/server/models/report";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { CONTRACT_REFERENCES, JOB_REFERENCES, PROPOSAL_REFERENCES, countScoped, scopedStages } from "./genuine";
import {
  STAFF_ROLES,
  assertAnalyticsAccess,
  bucketKey,
  cachedAnalytics,
  dateTruncExpression,
  isTestModeVisible,
  rate,
  scopeMatch,
  timeBuckets,
  type AnalyticsScope,
  type GrowthInterval,
  type RateDTO,
} from "./shared";

/**
 * Admin overview metrics (F8, /admin).
 *
 * The production scope counts genuine records only (./genuine.ts): genuine
 * registered users (sample and staff accounts excluded), genuine applications
 * and completed projects (both parties and the job genuine) and actual
 * subscription revenue. The demo scope counts the sample records and computes
 * no money at all (§17: simulated activity is never presented as revenue).
 *
 * Money rules (§17, §21): payment volume is milestone payments collected
 * through Razorpay; subscription revenue is captured membership payments
 * minus their refunds. Both are split by Razorpay environment: LIVE is the
 * actual figure, TEST (test keys, no real money) is shown apart only where
 * `isTestModeVisible` allows and never added to LIVE. Complimentary
 * memberships and off-platform records never count as money.
 */

export const MONEY_ENVIRONMENTS = ["LIVE", "TEST"] as const;
export type MoneyEnvironment = (typeof MONEY_ENVIRONMENTS)[number];

export interface MoneyTotalsDTO {
  /** Captured amount, paise (including payments refunded later). */
  gross: number;
  /** Refunded amount, paise. */
  refunded: number;
  /** gross − refunded, paise. */
  net: number;
  /** Captured payments counted in `gross`. */
  payments: number;
}

export type MoneyByEnvironment = Record<MoneyEnvironment, MoneyTotalsDTO>;

export interface OverviewMetricsDTO {
  scope: AnalyticsScope;
  generatedAt: string;
  /** Registered users: staff and deleted accounts excluded. */
  users: { total: number; activeFreelancers: number; activeClients: number; newLast30Days: number };
  jobs: { published: number; open: number };
  /** Proposals; in the production scope only from genuine freelancers to genuine jobs. */
  applications: { total: number };
  /** In the production scope only contracts whose parties and job are genuine. */
  contracts: { active: number; disputed: number; completed: number };
  /** Milestone payments collected through Razorpay (null in the demo scope). */
  paymentVolume: MoneyByEnvironment | null;
  /** Membership payments, net of refunds (null in the demo scope). LIVE is the actual revenue. */
  subscriptionRevenue: MoneyByEnvironment | null;
  /** Off-platform payment records: counted, never added to any money total (null in the demo scope). */
  offPlatformRecords: number | null;
  /** Whether the page shows the TEST figures next to LIVE (`isTestModeVisible`; false in the demo scope). */
  testModeVisible: boolean;
  conversions: {
    /** Registered users who completed onboarding. */
    signupToOnboarding: RateDTO;
    /** Published jobs that hired at least one freelancer. */
    jobToHire: RateDTO;
    /** Proposals per published job (null without published jobs). */
    proposalsPerJob: number | null;
    /** Sign-ups who paid for a membership at least once, per environment (null in the demo scope). */
    signupToPaidMembership: Record<MoneyEnvironment, RateDTO> | null;
  };
  queues: { openReports: number; openDisputes: number };
}

const OPEN_DISPUTE_STATUSES: DisputeStatus[] = ["OPEN", "UNDER_REVIEW"];

/** Registered users of the marketplace in the scope (staff accounts excluded, deleted accounts excluded). */
export function memberUsersMatch(scope: AnalyticsScope) {
  return { ...scopeMatch(scope), deletedAt: null, role: { $nin: [...STAFF_ROLES] } };
}

function emptyTotals(): MoneyTotalsDTO {
  return { gross: 0, refunded: 0, net: 0, payments: 0 };
}

function emptyMoney(): MoneyByEnvironment {
  return { LIVE: emptyTotals(), TEST: emptyTotals() };
}

function isMoneyEnvironment(value: unknown): value is MoneyEnvironment {
  return value === "LIVE" || value === "TEST";
}

interface MoneyRow {
  _id: { environment: string; kind: string | null; refund: boolean };
  amount: number;
  count: number;
}

/**
 * Genuine Razorpay payments of the two money kinds plus their refunds, grouped
 * by environment, the kind of the original payment and whether it is a refund.
 */
async function moneyRows(): Promise<MoneyRow[]> {
  const pipeline: PipelineStage[] = [
    {
      $match: {
        ...scopeMatch("production"),
        provider: "RAZORPAY",
        environment: { $in: [...MONEY_ENVIRONMENTS] },
        $or: [
          { kind: { $in: ["SUBSCRIPTION_PAYMENT", "MILESTONE_PAYMENT"] }, status: { $in: ["CAPTURED", "REFUNDED"] } },
          { kind: "REFUND" },
        ],
      },
    },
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
      $project: {
        environment: 1,
        amount: 1,
        refund: { $eq: ["$kind", "REFUND"] },
        baseKind: { $cond: [{ $eq: ["$kind", "REFUND"] }, { $ifNull: [{ $first: "$original.kind" }, null] }, "$kind"] },
      },
    },
    {
      $group: {
        _id: { environment: "$environment", kind: "$baseKind", refund: "$refund" },
        amount: { $sum: "$amount" },
        count: { $sum: 1 },
      },
    },
  ];
  return TransactionModel.aggregate<MoneyRow>(pipeline);
}

function moneyFor(rows: MoneyRow[], kind: "SUBSCRIPTION_PAYMENT" | "MILESTONE_PAYMENT"): MoneyByEnvironment {
  const totals = emptyMoney();
  for (const row of rows) {
    if (row._id.kind !== kind || !isMoneyEnvironment(row._id.environment)) continue;
    const bucket = totals[row._id.environment];
    if (row._id.refund) bucket.refunded += row.amount;
    else {
      bucket.gross += row.amount;
      bucket.payments += row.count;
    }
  }
  for (const environment of MONEY_ENVIRONMENTS) {
    const bucket = totals[environment];
    bucket.net = bucket.gross - bucket.refunded;
  }
  return totals;
}

/** Genuine accounts with at least one captured membership payment, per environment. */
async function payingMembers(): Promise<Record<MoneyEnvironment, number>> {
  const rows = await TransactionModel.aggregate<{ _id: string; users: number }>([
    {
      $match: {
        ...scopeMatch("production"),
        kind: "SUBSCRIPTION_PAYMENT",
        provider: "RAZORPAY",
        status: { $in: ["CAPTURED", "REFUNDED"] },
        environment: { $in: [...MONEY_ENVIRONMENTS] },
      },
    },
    { $group: { _id: { environment: "$environment", user: "$user" } } },
    { $group: { _id: "$_id.environment", users: { $sum: 1 } } },
  ]);
  const result: Record<MoneyEnvironment, number> = { LIVE: 0, TEST: 0 };
  for (const row of rows) if (isMoneyEnvironment(row._id)) result[row._id] = row.users;
  return result;
}

interface GenuineMoney {
  subscriptionRevenue: MoneyByEnvironment;
  paymentVolume: MoneyByEnvironment;
  offPlatformRecords: number;
  payers: Record<MoneyEnvironment, number>;
}

/** The money figures, genuine records only: the production scope's (the demo scope has none). */
async function loadGenuineMoney(): Promise<GenuineMoney> {
  const [rows, payers, offPlatformRecords] = await Promise.all([
    moneyRows(),
    payingMembers(),
    TransactionModel.countDocuments({ ...scopeMatch("production"), kind: "MILESTONE_OFF_PLATFORM_RECORD" }),
  ]);
  return {
    subscriptionRevenue: moneyFor(rows, "SUBSCRIPTION_PAYMENT"),
    paymentVolume: moneyFor(rows, "MILESTONE_PAYMENT"),
    offPlatformRecords,
    payers,
  };
}

async function loadOverview(scope: AnalyticsScope): Promise<OverviewMetricsDTO> {
  await connectDB();
  const realm = scopeMatch(scope);
  const members = memberUsersMatch(scope);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const activeMember = (role: Role) => ({
    ...members,
    role,
    status: "ACTIVE" as const,
    "onboarding.completedAt": { $ne: null },
  });
  const published = { publishedAt: { $ne: null } };

  const [
    totalUsers,
    activeFreelancers,
    activeClients,
    newUsers,
    onboarded,
    publishedJobs,
    openJobs,
    hiredJobs,
    applications,
    activeContracts,
    disputedContracts,
    completedContracts,
    openReports,
    openDisputes,
    money,
  ] = await Promise.all([
    UserModel.countDocuments(members),
    UserModel.countDocuments(activeMember("FREELANCER")),
    UserModel.countDocuments(activeMember("CLIENT")),
    UserModel.countDocuments({ ...members, createdAt: { $gte: thirtyDaysAgo } }),
    UserModel.countDocuments({ ...members, "onboarding.completedAt": { $ne: null } }),
    countScoped(JobModel, scope, published, JOB_REFERENCES),
    countScoped(JobModel, scope, { status: "OPEN", "moderation.status": { $ne: "REMOVED" }, deletedAt: null }, JOB_REFERENCES),
    countScoped(JobModel, scope, { ...published, hiredCount: { $gt: 0 } }, JOB_REFERENCES),
    countScoped(ProposalModel, scope, {}, PROPOSAL_REFERENCES),
    countScoped(ContractModel, scope, { status: "ACTIVE" }, CONTRACT_REFERENCES),
    countScoped(ContractModel, scope, { status: "DISPUTED" }, CONTRACT_REFERENCES),
    countScoped(ContractModel, scope, { status: "COMPLETED" }, CONTRACT_REFERENCES),
    ReportModel.countDocuments({ ...realm, status: "OPEN" }),
    DisputeModel.countDocuments({ ...realm, status: { $in: OPEN_DISPUTE_STATUSES } }),
    scope === "production" ? loadGenuineMoney() : null,
  ]);

  return {
    scope,
    generatedAt: new Date().toISOString(),
    users: { total: totalUsers, activeFreelancers, activeClients, newLast30Days: newUsers },
    jobs: { published: publishedJobs, open: openJobs },
    applications: { total: applications },
    contracts: { active: activeContracts, disputed: disputedContracts, completed: completedContracts },
    paymentVolume: money?.paymentVolume ?? null,
    subscriptionRevenue: money?.subscriptionRevenue ?? null,
    offPlatformRecords: money?.offPlatformRecords ?? null,
    testModeVisible: money !== null && isTestModeVisible(money.subscriptionRevenue.TEST.payments + money.paymentVolume.TEST.payments),
    conversions: {
      signupToOnboarding: rate(onboarded, totalUsers),
      jobToHire: rate(hiredJobs, publishedJobs),
      proposalsPerJob: publishedJobs > 0 ? applications / publishedJobs : null,
      signupToPaidMembership: money ? { LIVE: rate(money.payers.LIVE, totalUsers), TEST: rate(money.payers.TEST, totalUsers) } : null,
    },
    queues: { openReports, openDisputes },
  };
}

/** KPIs for /admin (cached 60 s per scope). */
export async function getOverviewMetrics(viewer: Pick<Viewer, "role">, scope: AnalyticsScope): Promise<OverviewMetricsDTO> {
  assertAnalyticsAccess(viewer);
  return cachedAnalytics("overview", scope, () => loadOverview(scope));
}

// Growth -----------------------------------------------------------------------------------

export interface GrowthPointDTO {
  key: string;
  label: string;
  short: string;
  /** New sign-ups (staff excluded). */
  users: number;
  /** Jobs first published (in the production scope, by genuine clients). */
  jobs: number;
}

export interface GrowthSeriesDTO {
  scope: AnalyticsScope;
  interval: GrowthInterval;
  points: GrowthPointDTO[];
}

interface BucketRow {
  _id: Date;
  count: number;
}

/** `stages` (the scope's records), then one count per bucket of `field`. */
function growthPipeline(stages: PipelineStage[], field: string, interval: GrowthInterval): PipelineStage[] {
  return [...stages, { $group: { _id: dateTruncExpression(`$${field}`, interval), count: { $sum: 1 } } }];
}

function byBucket(rows: BucketRow[]): Map<string, number> {
  return new Map(rows.map((row) => [bucketKey(row._id), row.count]));
}

async function loadGrowth(scope: AnalyticsScope, interval: GrowthInterval): Promise<GrowthSeriesDTO> {
  await connectDB();
  const buckets = timeBuckets(interval);
  const since = buckets[0].start;
  const [userRows, jobRows] = await Promise.all([
    UserModel.aggregate<BucketRow>(
      growthPipeline([{ $match: { ...memberUsersMatch(scope), createdAt: { $gte: since } } }], "createdAt", interval),
    ),
    JobModel.aggregate<BucketRow>(
      growthPipeline(scopedStages(scope, { publishedAt: { $gte: since } }, JOB_REFERENCES), "publishedAt", interval),
    ),
  ]);
  const users = byBucket(userRows);
  const jobs = byBucket(jobRows);
  return {
    scope,
    interval,
    points: buckets.map((bucket) => ({
      key: bucket.key,
      label: bucket.label,
      short: bucket.short,
      users: users.get(bucket.key) ?? 0,
      jobs: jobs.get(bucket.key) ?? 0,
    })),
  };
}

/** New sign-ups and newly published jobs per day (30), week (12) or month (12), India time. */
export async function getGrowthSeries(
  viewer: Pick<Viewer, "role">,
  scope: AnalyticsScope,
  interval: GrowthInterval,
): Promise<GrowthSeriesDTO> {
  assertAnalyticsAccess(viewer);
  return cachedAnalytics("growth", scope, () => loadGrowth(scope, interval), interval);
}

// Recent registrations and queues (not cached: they are short and change often) -------------

export interface RecentRegistrationDTO {
  id: string;
  fullName: string;
  email: string;
  role: Role | null;
  status: AccountStatus;
  onboardingComplete: boolean;
  isDemo: boolean;
  createdAt: string;
}

export async function listRecentRegistrations(
  viewer: Pick<Viewer, "role">,
  scope: AnalyticsScope,
  limit = 8,
): Promise<RecentRegistrationDTO[]> {
  assertAnalyticsAccess(viewer);
  await connectDB();
  const users = await UserModel.find(memberUsersMatch(scope))
    .sort({ createdAt: -1, _id: -1 })
    .limit(Math.min(Math.max(limit, 1), 50))
    .select({ fullName: 1, email: 1, role: 1, status: 1, onboarding: 1, isDemo: 1, createdAt: 1 })
    .lean();
  return users.map((user) => ({
    id: user._id.toHexString(),
    fullName: user.fullName,
    email: user.email,
    role: user.role ?? null,
    status: user.status,
    onboardingComplete: Boolean(user.onboarding?.completedAt),
    isDemo: Boolean(user.isDemo),
    createdAt: toIso(user.createdAt),
  }));
}

export interface QueueReportDTO {
  id: string;
  targetType: ReportTargetType;
  reason: ReportReason;
  isDemo: boolean;
  createdAt: string;
}

export interface QueueDisputeDTO {
  id: string;
  contractTitle: string;
  status: DisputeStatus;
  isDemo: boolean;
  createdAt: string;
}

export interface OpenQueuesDTO {
  reports: { total: number; items: QueueReportDTO[] };
  disputes: { total: number; items: QueueDisputeDTO[] };
}

/** Oldest-first open reports and disputes, so the longest-waiting item is at the top. */
export async function getOpenQueues(viewer: Pick<Viewer, "role">, scope: AnalyticsScope, limit = 5): Promise<OpenQueuesDTO> {
  assertAnalyticsAccess(viewer);
  await connectDB();
  const realm = scopeMatch(scope);
  const disputeMatch = { ...realm, status: { $in: OPEN_DISPUTE_STATUSES } };
  const [reportTotal, reports, disputeTotal, disputes] = await Promise.all([
    ReportModel.countDocuments({ ...realm, status: "OPEN" }),
    ReportModel.find({ ...realm, status: "OPEN" }).sort({ createdAt: 1, _id: 1 }).limit(limit).lean(),
    DisputeModel.countDocuments(disputeMatch),
    DisputeModel.find(disputeMatch).sort({ createdAt: 1, _id: 1 }).limit(limit).lean(),
  ]);
  const contracts = await ContractModel.find({ _id: { $in: disputes.map((dispute) => dispute.contract) } })
    .select({ title: 1 })
    .lean();
  const titles = new Map(contracts.map((contract) => [contract._id.toHexString(), contract.title]));
  return {
    reports: {
      total: reportTotal,
      items: reports.map((report) => ({
        id: report._id.toHexString(),
        targetType: report.targetType,
        reason: report.reason,
        isDemo: Boolean(report.isDemo),
        createdAt: toIso(report.createdAt),
      })),
    },
    disputes: {
      total: disputeTotal,
      items: disputes.map((dispute) => ({
        id: dispute._id.toHexString(),
        contractTitle: titles.get(dispute.contract.toHexString()) ?? "Contract",
        status: dispute.status,
        isDemo: Boolean(dispute.isDemo),
        createdAt: toIso(dispute.createdAt),
      })),
    },
  };
}
