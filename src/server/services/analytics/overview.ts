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
import {
  STAFF_ROLES,
  assertAnalyticsAccess,
  bucketKey,
  cachedAnalytics,
  dateTruncExpression,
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
 * Money rules (§17, §21): payment volume is milestone payments collected
 * through Razorpay; subscription revenue is captured membership payments
 * minus their refunds. Both are split by Razorpay environment (LIVE and TEST
 * are never added together), complimentary memberships and off-platform
 * records never count as money, and the production scope never includes demo
 * records.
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
  users: { total: number; activeFreelancers: number; activeClients: number; newLast30Days: number };
  jobs: { published: number; open: number };
  applications: { total: number };
  contracts: { active: number; disputed: number; completed: number };
  /** Milestone payments collected through Razorpay. */
  paymentVolume: MoneyByEnvironment;
  /** Membership payments, net of refunds. */
  subscriptionRevenue: MoneyByEnvironment;
  /** Off-platform payment records: counted, never added to any money total. */
  offPlatformRecords: number;
  conversions: {
    /** Members (non-staff sign-ups) who completed onboarding. */
    signupToOnboarding: RateDTO;
    /** Published jobs that hired at least one freelancer. */
    jobToHire: RateDTO;
    /** Proposals per published job (null without published jobs). */
    proposalsPerJob: number | null;
    /** Sign-ups who paid for a membership at least once, per environment. */
    signupToPaidMembership: Record<MoneyEnvironment, RateDTO>;
  };
  queues: { openReports: number; openDisputes: number };
}

const OPEN_DISPUTE_STATUSES: DisputeStatus[] = ["OPEN", "UNDER_REVIEW"];

/** Members of the marketplace (staff accounts excluded, deleted accounts excluded). */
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
 * Razorpay payments of the two money kinds plus their refunds, grouped by
 * environment, the kind of the original payment and whether it is a refund.
 */
async function moneyRows(scope: AnalyticsScope): Promise<MoneyRow[]> {
  const pipeline: PipelineStage[] = [
    {
      $match: {
        ...scopeMatch(scope),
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

async function payingMembers(scope: AnalyticsScope): Promise<Record<MoneyEnvironment, number>> {
  const rows = await TransactionModel.aggregate<{ _id: string; users: number }>([
    {
      $match: {
        ...scopeMatch(scope),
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
    offPlatformRecords,
    openReports,
    openDisputes,
    rows,
    payers,
  ] = await Promise.all([
    UserModel.countDocuments(members),
    UserModel.countDocuments(activeMember("FREELANCER")),
    UserModel.countDocuments(activeMember("CLIENT")),
    UserModel.countDocuments({ ...members, createdAt: { $gte: thirtyDaysAgo } }),
    UserModel.countDocuments({ ...members, "onboarding.completedAt": { $ne: null } }),
    JobModel.countDocuments({ ...realm, publishedAt: { $ne: null } }),
    JobModel.countDocuments({ ...realm, status: "OPEN", "moderation.status": { $ne: "REMOVED" }, deletedAt: null }),
    JobModel.countDocuments({ ...realm, publishedAt: { $ne: null }, hiredCount: { $gt: 0 } }),
    ProposalModel.countDocuments(realm),
    ContractModel.countDocuments({ ...realm, status: "ACTIVE" }),
    ContractModel.countDocuments({ ...realm, status: "DISPUTED" }),
    ContractModel.countDocuments({ ...realm, status: "COMPLETED" }),
    TransactionModel.countDocuments({ ...realm, kind: "MILESTONE_OFF_PLATFORM_RECORD" }),
    ReportModel.countDocuments({ ...realm, status: "OPEN" }),
    DisputeModel.countDocuments({ ...realm, status: { $in: OPEN_DISPUTE_STATUSES } }),
    moneyRows(scope),
    payingMembers(scope),
  ]);

  return {
    scope,
    generatedAt: new Date().toISOString(),
    users: { total: totalUsers, activeFreelancers, activeClients, newLast30Days: newUsers },
    jobs: { published: publishedJobs, open: openJobs },
    applications: { total: applications },
    contracts: { active: activeContracts, disputed: disputedContracts, completed: completedContracts },
    paymentVolume: moneyFor(rows, "MILESTONE_PAYMENT"),
    subscriptionRevenue: moneyFor(rows, "SUBSCRIPTION_PAYMENT"),
    offPlatformRecords,
    conversions: {
      signupToOnboarding: rate(onboarded, totalUsers),
      jobToHire: rate(hiredJobs, publishedJobs),
      proposalsPerJob: publishedJobs > 0 ? applications / publishedJobs : null,
      signupToPaidMembership: { LIVE: rate(payers.LIVE, totalUsers), TEST: rate(payers.TEST, totalUsers) },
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
  /** New member sign-ups (staff excluded). */
  users: number;
  /** Jobs first published. */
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

function growthPipeline(match: Record<string, unknown>, field: string, interval: GrowthInterval): PipelineStage[] {
  return [{ $match: match }, { $group: { _id: dateTruncExpression(`$${field}`, interval), count: { $sum: 1 } } }];
}

function byBucket(rows: BucketRow[]): Map<string, number> {
  return new Map(rows.map((row) => [bucketKey(row._id), row.count]));
}

async function loadGrowth(scope: AnalyticsScope, interval: GrowthInterval): Promise<GrowthSeriesDTO> {
  await connectDB();
  const buckets = timeBuckets(interval);
  const since = buckets[0].start;
  const [userRows, jobRows] = await Promise.all([
    UserModel.aggregate<BucketRow>(growthPipeline({ ...memberUsersMatch(scope), createdAt: { $gte: since } }, "createdAt", interval)),
    JobModel.aggregate<BucketRow>(growthPipeline({ ...scopeMatch(scope), publishedAt: { $gte: since } }, "publishedAt", interval)),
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
