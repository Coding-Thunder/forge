import { beforeEach, describe, expect, it } from "vitest";
import { clearCache } from "@/server/cache";
import { getAnalyticsCharts } from "@/server/services/analytics/charts";
import { getGrowthSeries, getOpenQueues, getOverviewMetrics, listRecentRegistrations } from "@/server/services/analytics/overview";
import { invalidateAnalyticsCache } from "@/server/services/analytics/shared";
import {
  actorFromUser,
  createAdminUser,
  createContract,
  createDispute,
  createJob,
  createProposal,
  createReport,
  createTransaction,
  createUser,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";

setupTestDatabase();

beforeEach(() => {
  clearCache();
});

const MINUTE = 60_000;

/**
 * Genuine: 4 registered users (A client, B freelancer, C freelancer still
 * onboarding with a complimentary membership, D suspended freelancer) plus
 * one admin. Sample: a sample client and freelancer with one job, one proposal
 * and a sample membership payment as the seed writes it (provider MANUAL, no
 * payment environment, never money).
 */
async function seedFixture() {
  const adminUser = await createAdminUser();
  const a = await createUser({ role: "CLIENT", fullName: "Asha Client" });
  const b = await createUser({ role: "FREELANCER", fullName: "Bala Freelancer" });
  const c = await createUser({
    role: "FREELANCER",
    fullName: "Chitra Onboarding",
    onboarding: { step: 3, completedAt: null },
    membership: "complimentary",
  });
  const d = await createUser({ role: "FREELANCER", fullName: "Dev Suspended", status: "SUSPENDED" });

  const job1 = await createJob({ client: a._id });
  const job2 = await createJob({ client: a._id, status: "CLOSED", hiredCount: 1 });
  await createJob({ client: a._id, status: "DRAFT", publishedAt: null });
  await createJob({ client: a._id, moderation: { status: "REMOVED", reason: "Scam", by: adminUser._id, at: new Date() } });

  await createProposal({ job: job1._id, freelancer: b._id });
  const hired = await createProposal({ job: job2._id, freelancer: b._id, status: "ACCEPTED" });
  const finished = await createProposal({ job: job1._id, freelancer: d._id, status: "ACCEPTED" });
  const active = await createContract({ proposal: hired._id, status: "ACTIVE" });
  await createContract({ proposal: finished._id, status: "COMPLETED", completedAt: new Date() });
  await createDispute({ contract: active._id });
  await createReport({ reporter: a._id, targetId: job1._id.toHexString() });
  await createReport({ reporter: a._id, targetId: job2._id.toHexString(), status: "DISMISSED" });

  const now = Date.now();
  // Membership payments: A paid twice live, B paid live and was refunded in full, C paid in test mode.
  await createTransaction({ user: a._id, environment: "LIVE", amount: 9_900, capturedAt: new Date(now - 2 * MINUTE) });
  await createTransaction({ user: a._id, environment: "LIVE", amount: 9_900, capturedAt: new Date(now - MINUTE) });
  const refunded = await createTransaction({ user: b._id, environment: "LIVE", amount: 79_900, status: "REFUNDED" });
  await createTransaction({
    user: b._id,
    kind: "REFUND",
    environment: "LIVE",
    amount: 79_900,
    status: "REFUNDED",
    refundOf: refunded._id,
    razorpayPaymentId: undefined,
    razorpayOrderId: undefined,
    razorpayRefundId: "rfnd_test00000001",
  });
  await createTransaction({ user: c._id, environment: "TEST", amount: 7_900 });
  await createTransaction({ user: d._id, environment: "LIVE", amount: 9_900, status: "FAILED", capturedAt: null });
  // Milestone money: one live and one test payment; one off-platform record that is never volume.
  await createTransaction({ user: a._id, counterparty: b._id, kind: "MILESTONE_PAYMENT", environment: "LIVE", amount: 1_500_000 });
  await createTransaction({ user: a._id, counterparty: b._id, kind: "MILESTONE_PAYMENT", environment: "TEST", amount: 500_000 });
  await createTransaction({
    user: a._id,
    counterparty: d._id,
    kind: "MILESTONE_OFF_PLATFORM_RECORD",
    provider: "OFF_PLATFORM",
    environment: "NONE",
    status: "RECORDED",
    amount: 2_000_000,
    razorpayOrderId: undefined,
    razorpayPaymentId: undefined,
    capturedAt: null,
  });

  // Sample records.
  const demoClient = await createUser({ role: "CLIENT", isDemo: true });
  const demoFreelancer = await createUser({ role: "FREELANCER", isDemo: true });
  const demoJob = await createJob({ client: demoClient._id, isDemo: true });
  await createProposal({ job: demoJob._id, freelancer: demoFreelancer._id, isDemo: true });
  await createTransaction({
    user: demoClient._id,
    provider: "MANUAL",
    environment: "NONE",
    amount: 9_900,
    notes: "Demo record",
    razorpayOrderId: undefined,
    razorpayPaymentId: undefined,
    isDemo: true,
  });

  return { admin: actorFromUser(adminUser), a, b, c, d };
}

describe("overview metrics", () => {
  it("counts genuine records only, keeping live and test money apart", async () => {
    const { admin } = await seedFixture();
    const metrics = await getOverviewMetrics(admin, "production");

    expect(metrics.users).toEqual({ total: 4, activeFreelancers: 1, activeClients: 1, newLast30Days: 4 });
    expect(metrics.jobs).toEqual({ published: 3, open: 1 });
    expect(metrics.applications.total).toBe(3);
    expect(metrics.contracts).toEqual({ active: 1, disputed: 0, completed: 1 });
    expect(metrics.queues).toEqual({ openReports: 1, openDisputes: 1 });

    expect(metrics.subscriptionRevenue).toEqual({
      LIVE: { gross: 99_700, refunded: 79_900, net: 19_800, payments: 3 },
      TEST: { gross: 7_900, refunded: 0, net: 7_900, payments: 1 },
    });
    expect(metrics.paymentVolume).toEqual({
      LIVE: { gross: 1_500_000, refunded: 0, net: 1_500_000, payments: 1 },
      TEST: { gross: 500_000, refunded: 0, net: 500_000, payments: 1 },
    });
    expect(metrics.offPlatformRecords).toBe(1);

    expect(metrics.conversions.signupToOnboarding).toEqual({ numerator: 3, denominator: 4, rate: 0.75 });
    expect(metrics.conversions.jobToHire).toEqual({ numerator: 1, denominator: 3, rate: 1 / 3 });
    expect(metrics.conversions.proposalsPerJob).toBe(1);
    expect(metrics.conversions.signupToPaidMembership?.LIVE).toEqual({ numerator: 2, denominator: 4, rate: 0.5 });
    expect(metrics.conversions.signupToPaidMembership?.TEST).toEqual({ numerator: 1, denominator: 4, rate: 0.25 });
    // Outside a real production deployment the test-mode figures are shown, apart from LIVE.
    expect(metrics.testModeVisible).toBe(true);
  });

  it("reads only the sample records in the demo scope, and no money at all", async () => {
    const { admin } = await seedFixture();
    const metrics = await getOverviewMetrics(admin, "demo");

    expect(metrics.scope).toBe("demo");
    expect(metrics.users.total).toBe(2);
    expect(metrics.jobs).toEqual({ published: 1, open: 1 });
    expect(metrics.applications.total).toBe(1);
    expect(metrics.contracts).toEqual({ active: 0, disputed: 0, completed: 0 });
    expect(metrics.subscriptionRevenue).toBeNull();
    expect(metrics.paymentVolume).toBeNull();
    expect(metrics.offPlatformRecords).toBeNull();
    expect(metrics.conversions.signupToPaidMembership).toBeNull();
    expect(metrics.testModeVisible).toBe(false);
    expect(metrics.queues).toEqual({ openReports: 0, openDisputes: 0 });
  });

  it("caches each scope for a minute until invalidated", async () => {
    const { admin } = await seedFixture();
    expect((await getOverviewMetrics(admin, "production")).users.total).toBe(4);
    await createUser({ role: "CLIENT" });
    expect((await getOverviewMetrics(admin, "production")).users.total).toBe(4);
    expect((await getOverviewMetrics(admin, "demo")).users.total).toBe(2);
    invalidateAnalyticsCache();
    expect((await getOverviewMetrics(admin, "production")).users.total).toBe(5);
  });
});

describe("growth, registrations and queues", () => {
  it("buckets today's sign-ups and published jobs in India time", async () => {
    const { admin } = await seedFixture();
    const daily = await getGrowthSeries(admin, "production", "day");
    expect(daily.points).toHaveLength(30);
    expect(daily.points.at(-1)).toMatchObject({ users: 4, jobs: 3 });
    expect(daily.points.slice(0, -1).every((point) => point.users === 0 && point.jobs === 0)).toBe(true);

    const monthly = await getGrowthSeries(admin, "demo", "month");
    expect(monthly.points.reduce((sum, point) => sum + point.users, 0)).toBe(2);
    expect(monthly.points.reduce((sum, point) => sum + point.jobs, 0)).toBe(1);
  });

  it("lists recent sign-ups and the oldest open queue items for the scope", async () => {
    const { admin } = await seedFixture();
    const recent = await listRecentRegistrations(admin, "production", 10);
    expect(recent.map((user) => user.fullName).sort()).toEqual(["Asha Client", "Bala Freelancer", "Chitra Onboarding", "Dev Suspended"]);
    expect(recent.every((user) => !user.isDemo)).toBe(true);

    const queues = await getOpenQueues(admin, "production", 5);
    expect(queues.reports.total).toBe(1);
    expect(queues.disputes.total).toBe(1);
    expect(queues.disputes.items[0]?.status).toBe("OPEN");
    expect((await getOpenQueues(admin, "demo", 5)).reports.total).toBe(0);
  });
});

/** The value, failing the test when it is null (narrows the type for the assertions after it). */
function present<T>(value: T | null): T {
  expect(value).not.toBeNull();
  return value as T;
}

describe("analytics charts", () => {
  it("splits membership revenue and new versus renewing members by environment", async () => {
    const { admin } = await seedFixture();
    const charts = await getAnalyticsCharts(admin, "production");
    const total = (points: Array<{ amount: number }>) => points.reduce((sum, point) => sum + point.amount, 0);
    const revenue = present(charts.membershipRevenue);

    expect(total(revenue.LIVE)).toBe(19_800);
    expect(total(revenue.TEST)).toBe(7_900);
    const live = present(charts.newVsRenewing).LIVE.reduce(
      (sum, point) => ({ newMembers: sum.newMembers + point.newMembers, renewals: sum.renewals + point.renewals }),
      { newMembers: 0, renewals: 0 },
    );
    expect(live).toEqual({ newMembers: 2, renewals: 1 });
    expect(charts.testModeVisible).toBe(true);

    expect(present(charts.activeMembersByPlan).find((row) => row.plan === "MONTHLY")).toMatchObject({ paidLive: 0, paidTest: 3, complimentary: 1 });
    expect(Object.fromEntries(present(charts.membershipStatusMix).map((item) => [item.key, item.count]))).toMatchObject({
      ACTIVE_PAID: 3,
      ACTIVE_COMPLIMENTARY: 1,
      NONE: 0,
    });
    expect(Object.fromEntries(charts.contractsByStatus.map((item) => [item.key, item.count]))).toMatchObject({ ACTIVE: 1, COMPLETED: 1 });
    expect(charts.proposalFunnel.map((item) => item.count)).toEqual([3, 2, 2, 1]);
    expect(charts.jobsByCategory.reduce((sum, item) => sum + item.count, 0)).toBe(3);
    const roles = charts.usersByRole.reduce(
      (sum, point) => ({ freelancers: sum.freelancers + point.freelancers, clients: sum.clients + point.clients }),
      { freelancers: 0, clients: 0 },
    );
    expect(roles).toEqual({ freelancers: 3, clients: 1 });
  });

  it("shows sample activity in the demo scope but no membership or money figures", async () => {
    const { admin } = await seedFixture();
    const demo = await getAnalyticsCharts(admin, "demo");
    expect(demo.proposalFunnel[0]?.count).toBe(1);
    expect(demo.membershipRevenue).toBeNull();
    expect(demo.newVsRenewing).toBeNull();
    expect(demo.activeMembersByPlan).toBeNull();
    expect(demo.membershipStatusMix).toBeNull();
    expect(demo.testModeVisible).toBe(false);
  });
});
