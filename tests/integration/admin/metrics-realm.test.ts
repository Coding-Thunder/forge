import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import type { Actor } from "@/server/auth/viewer";
import { clearCache } from "@/server/cache";
import { ForbiddenError } from "@/server/errors";
import { getPaymentConfiguration } from "@/server/services/admin/payments";
import { getActiveMembersSummary } from "@/server/services/admin/subscriptions";
import { getAnalyticsCharts } from "@/server/services/analytics/charts";
import { getMarketplaceInventory } from "@/server/services/analytics/inventory";
import { getGrowthSeries, getOpenQueues, getOverviewMetrics, listRecentRegistrations } from "@/server/services/analytics/overview";
import { getAdminTaxonomy } from "@/server/services/taxonomy/admin";
import {
  actorFromUser,
  createAdminUser,
  createCategory,
  createClientProfile,
  createContract,
  createDispute,
  createFreelancerProfile,
  createJob,
  createPlatformSettings,
  createPortfolioProject,
  createProposal,
  createReport,
  createReview,
  createSkill,
  createSubscription,
  createTransaction,
  createUser,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";

/**
 * Zero leakage between the realms (docs/ARCHITECTURE.md §17, owner decision
 * 2026-12-15): production holds a sample marketplace next to genuine
 * activity, and no genuine figure in the admin console may move because of
 * it. Each genuine figure is checked against the genuine records alone, then
 * read again with a sample world and cross-realm records beside them. The
 * inventory is the one place that shows both realms, side by side; the
 * sample scope never computes money.
 */

setupTestDatabase();

beforeEach(() => {
  clearCache();
});

const MINUTE = 60_000;
const SAMPLE = { isDemo: true } as const;
/** Payment records that never went through Razorpay. */
const NO_RAZORPAY_IDS = { razorpayOrderId: undefined, razorpayPaymentId: undefined };
const NO_MONEY = { gross: 0, refunded: 0, net: 0, payments: 0 };

function minutesAgo(minutes: number): Date {
  return new Date(Date.now() - minutes * MINUTE);
}

/** The value, failing the test when it is null (narrows the type for the assertions after it). */
function present<T>(value: T | null): T {
  expect(value).not.toBeNull();
  return value as T;
}

function sum<T>(items: readonly T[], value: (item: T) => number): number {
  return items.reduce((total, item) => total + value(item), 0);
}

/** Two categories with a skill each. Every job below names them, so no factory adds a category. */
async function createTaxonomy() {
  const web = await createCategory({ name: "Web development", slug: "web-development", order: 1 });
  const design = await createCategory({ name: "Design and creative", slug: "design-creative", order: 2 });
  const react = await createSkill({ name: "React", slug: "react", category: web._id });
  const figma = await createSkill({ name: "Figma", slug: "figma", category: design._id });
  return {
    web: { category: web._id, skills: [react._id] },
    design: { category: design._id, skills: [figma._id] },
  };
}
type Taxonomy = Awaited<ReturnType<typeof createTaxonomy>>;

/**
 * The genuine records: a client (a test-mode member), a freelancer paying
 * live and one with a complimentary membership, all with profiles; an open
 * and a filled job; three proposals; a completed contract with a review and
 * an active one with an open dispute; a report; membership payments (live,
 * one partly refunded, and one in test mode); a live milestone payment and
 * an off-platform record.
 */
async function createGenuineWorld(taxonomy: Taxonomy) {
  const admin = actorFromUser(await createAdminUser());
  const client = await createUser({ role: "CLIENT", fullName: "Asha Client" });
  const bala = await createUser({ role: "FREELANCER", fullName: "Bala Freelancer", membership: "none" });
  await createSubscription({ user: bala._id, environment: "LIVE" });
  const chitra = await createUser({ role: "FREELANCER", fullName: "Chitra Freelancer", membership: "complimentary" });

  await createClientProfile({ user: client._id });
  await createFreelancerProfile({ user: bala._id });
  await createFreelancerProfile({ user: chitra._id });
  await createPortfolioProject({ freelancer: bala._id });
  await createPortfolioProject({ freelancer: chitra._id, deletedAt: new Date() });

  const open = await createJob({ ...taxonomy.web, client: client._id });
  const filled = await createJob({ ...taxonomy.design, client: client._id, status: "CLOSED", hiredCount: 2 });
  await createProposal({ job: open._id, freelancer: bala._id });
  const finished = await createProposal({ job: filled._id, freelancer: chitra._id, status: "ACCEPTED" });
  const running = await createProposal({ job: filled._id, freelancer: bala._id, status: "ACCEPTED" });
  const completed = await createContract({ proposal: finished._id, status: "COMPLETED", completedAt: new Date() });
  const active = await createContract({ proposal: running._id, status: "ACTIVE" });
  await createReview({ contract: completed._id });
  await createDispute({ contract: active._id });
  await createReport({ reporter: bala._id, targetId: open._id.toHexString() });

  await createTransaction({ user: bala._id, environment: "LIVE", amount: 9_900, capturedAt: minutesAgo(3) });
  const partlyRefunded = await createTransaction({ user: client._id, environment: "LIVE", amount: 79_900, capturedAt: minutesAgo(2) });
  await createTransaction({
    ...NO_RAZORPAY_IDS,
    user: client._id,
    kind: "REFUND",
    environment: "LIVE",
    amount: 20_000,
    status: "REFUNDED",
    refundOf: partlyRefunded._id,
    razorpayRefundId: "rfnd_test00000001",
  });
  await createTransaction({ user: client._id, environment: "TEST", amount: 7_900, capturedAt: minutesAgo(1) });
  await createTransaction({ user: client._id, counterparty: chitra._id, kind: "MILESTONE_PAYMENT", environment: "LIVE", amount: 1_500_000 });
  await createTransaction({
    ...NO_RAZORPAY_IDS,
    user: client._id,
    counterparty: chitra._id,
    kind: "MILESTONE_OFF_PLATFORM_RECORD",
    provider: "OFF_PLATFORM",
    environment: "NONE",
    status: "RECORDED",
    amount: 2_000_000,
    capturedAt: null,
  });
  return { admin, chitra, open, filled };
}
type GenuineWorld = Awaited<ReturnType<typeof createGenuineWorld>>;

/**
 * A sample world as the seed writes it, every record labelled `isDemo: true`:
 * two clients and three freelancers with profiles and portfolios, four
 * listed or filled jobs and a deleted draft, five proposals, a completed
 * contract with both reviews, an active and a disputed contract, a dispute,
 * a report, memberships with their "Demo record" payments (provider MANUAL,
 * no payment environment) and an off-platform record. It also holds sample
 * records that claim to be Razorpay money, live and test mode, which a seed
 * must never write: even those never count.
 */
async function createSampleWorld(taxonomy: Taxonomy) {
  const firstClient = await createUser({ ...SAMPLE, role: "CLIENT" });
  const secondClient = await createUser({ ...SAMPLE, role: "CLIENT" });
  const first = await createUser({ ...SAMPLE, role: "FREELANCER" });
  const second = await createUser({ ...SAMPLE, role: "FREELANCER" });
  const third = await createUser({ ...SAMPLE, role: "FREELANCER" });

  for (const client of [firstClient, secondClient]) await createClientProfile({ ...SAMPLE, user: client._id });
  for (const freelancer of [first, second, third]) await createFreelancerProfile({ ...SAMPLE, user: freelancer._id });
  await createPortfolioProject({ ...SAMPLE, freelancer: first._id });
  await createPortfolioProject({ ...SAMPLE, freelancer: second._id });
  await createPortfolioProject({ ...SAMPLE, freelancer: third._id, deletedAt: new Date() });

  const listed = await createJob({ ...SAMPLE, ...taxonomy.web, client: firstClient._id });
  const listedDesign = await createJob({ ...SAMPLE, ...taxonomy.design, client: firstClient._id });
  const listedLast = await createJob({ ...SAMPLE, ...taxonomy.web, client: secondClient._id });
  const filled = await createJob({ ...SAMPLE, ...taxonomy.design, client: secondClient._id, status: "CLOSED", hiredCount: 2 });
  await createJob({ ...SAMPLE, ...taxonomy.web, client: secondClient._id, status: "DRAFT", publishedAt: null, deletedAt: new Date() });

  await createProposal({ ...SAMPLE, job: listed._id, freelancer: first._id });
  await createProposal({ ...SAMPLE, job: listed._id, freelancer: second._id, status: "SHORTLISTED" });
  const won = await createProposal({ ...SAMPLE, job: filled._id, freelancer: second._id, status: "ACCEPTED" });
  const working = await createProposal({ ...SAMPLE, job: filled._id, freelancer: third._id, status: "ACCEPTED" });
  const argued = await createProposal({ ...SAMPLE, job: listedDesign._id, freelancer: third._id, status: "ACCEPTED" });
  const done = await createContract({ ...SAMPLE, proposal: won._id, status: "COMPLETED", completedAt: new Date() });
  await createContract({ ...SAMPLE, proposal: working._id, status: "ACTIVE" });
  const disputed = await createContract({ ...SAMPLE, proposal: argued._id, status: "DISPUTED" });
  await createReview({ ...SAMPLE, contract: done._id });
  await createReview({ ...SAMPLE, contract: done._id, reviewer: second._id });
  await createDispute({ ...SAMPLE, contract: disputed._id });
  await createReport({ ...SAMPLE, reporter: first._id, targetId: listedLast._id.toHexString() });

  for (const member of [first, firstClient]) {
    const subscription = await createSubscription({ ...SAMPLE, user: member._id, environment: "NONE" });
    await createTransaction({
      ...SAMPLE,
      ...NO_RAZORPAY_IDS,
      user: member._id,
      provider: "MANUAL",
      environment: "NONE",
      amount: 9_900,
      notes: "Demo record",
      refs: { subscription: subscription._id },
    });
  }
  await createTransaction({
    ...SAMPLE,
    ...NO_RAZORPAY_IDS,
    user: firstClient._id,
    counterparty: second._id,
    kind: "MILESTONE_OFF_PLATFORM_RECORD",
    provider: "OFF_PLATFORM",
    environment: "NONE",
    status: "RECORDED",
    amount: 1_000_000,
    capturedAt: null,
  });

  await createSubscription({ ...SAMPLE, user: second._id, environment: "LIVE" });
  const claimed = await createTransaction({ ...SAMPLE, user: second._id, environment: "LIVE", amount: 99_900 });
  await createTransaction({
    ...SAMPLE,
    ...NO_RAZORPAY_IDS,
    user: second._id,
    kind: "REFUND",
    environment: "LIVE",
    amount: 99_900,
    status: "REFUNDED",
    refundOf: claimed._id,
    razorpayRefundId: "rfnd_test00000002",
  });
  await createTransaction({ ...SAMPLE, user: secondClient._id, counterparty: third._id, kind: "MILESTONE_PAYMENT", environment: "LIVE", amount: 2_500_000 });
  await createTransaction({ ...SAMPLE, user: third._id, environment: "TEST", amount: 7_900 });

  return { first, second, third, listed };
}
type SampleWorld = Awaited<ReturnType<typeof createSampleWorld>>;

/**
 * Records that cross the realms, which the realm guards refuse and only a bug
 * or a manual edit could write: flagged genuine but pointing at a sample job
 * or account (a proposal to a sample job, sample freelancers hired with a
 * completed, an active and a disputed contract, a membership of a sample
 * account), and a sample proposal to a genuine job. None of them is genuine
 * activity.
 */
async function createCrossRealmRecords(genuine: GenuineWorld, sample: SampleWorld) {
  await createProposal({ job: sample.listed._id, freelancer: genuine.chitra._id });
  const hiredSample = await createProposal({ job: genuine.open._id, freelancer: sample.first._id, status: "ACCEPTED" });
  await createContract({ proposal: hiredSample._id, status: "COMPLETED", completedAt: new Date() });
  const workingSample = await createProposal({ job: genuine.filled._id, freelancer: sample.third._id, status: "ACCEPTED" });
  await createContract({ proposal: workingSample._id, status: "ACTIVE" });
  const arguingSample = await createProposal({ job: genuine.open._id, freelancer: sample.second._id, status: "ACCEPTED" });
  await createContract({ proposal: arguingSample._id, status: "DISPUTED" });
  await createProposal({ ...SAMPLE, job: genuine.filled._id, freelancer: sample.second._id });
  await createSubscription({ user: sample.third._id, environment: "LIVE" });
}

/** Every genuine figure of /admin, /admin/analytics, /admin/subscriptions and /admin/categories, read fresh. */
async function genuineFigures(admin: Actor) {
  clearCache();
  const [overview, daily, weekly, monthly, registrations, queues, charts, members, payments, taxonomy, inventory] = await Promise.all([
    getOverviewMetrics(admin, "production"),
    getGrowthSeries(admin, "production", "day"),
    getGrowthSeries(admin, "production", "week"),
    getGrowthSeries(admin, "production", "month"),
    listRecentRegistrations(admin, "production", 50),
    getOpenQueues(admin, "production", 50),
    getAnalyticsCharts(admin, "production"),
    getActiveMembersSummary(admin),
    getPaymentConfiguration(admin),
    getAdminTaxonomy(admin),
    getMarketplaceInventory(admin),
  ]);
  return {
    overview: { ...overview, generatedAt: null },
    growth: { daily, weekly, monthly },
    registrations,
    queues,
    charts: { ...charts, generatedAt: null },
    members,
    payments: { capturedPayments: payments.capturedPayments, paymentsToReview: payments.paymentsToReview },
    categories: taxonomy.categories.map((category) => ({ slug: category.slug, genuineJobs: category.jobCount.genuine })),
    inventory: {
      listedJobs: inventory.listedJobs.genuine,
      listedFreelancers: inventory.listedFreelancers.genuine,
      clientProfiles: inventory.clientProfiles.genuine,
      portfolioProjects: inventory.portfolioProjects.genuine,
      reviewsShown: inventory.reviewsShown.genuine,
    },
  };
}

describe("genuine figures next to a sample world", () => {
  it("equal the genuine-only expectation on every admin page, whatever sample or cross-realm records exist", async () => {
    const taxonomy = await createTaxonomy();
    const genuine = await createGenuineWorld(taxonomy);
    const before = await genuineFigures(genuine.admin);

    expect(before.overview.users).toEqual({ total: 3, activeFreelancers: 2, activeClients: 1, newLast30Days: 3 });
    expect(before.overview.jobs).toEqual({ published: 2, open: 1 });
    expect(before.overview.applications).toEqual({ total: 3 });
    expect(before.overview.contracts).toEqual({ active: 1, disputed: 0, completed: 1 });
    expect(before.overview.queues).toEqual({ openReports: 1, openDisputes: 1 });
    expect(before.overview.subscriptionRevenue).toEqual({
      LIVE: { gross: 89_800, refunded: 20_000, net: 69_800, payments: 2 },
      TEST: { gross: 7_900, refunded: 0, net: 7_900, payments: 1 },
    });
    expect(before.overview.paymentVolume).toEqual({ LIVE: { gross: 1_500_000, refunded: 0, net: 1_500_000, payments: 1 }, TEST: NO_MONEY });
    expect(before.overview.offPlatformRecords).toBe(1);
    expect(before.overview.conversions).toEqual({
      signupToOnboarding: { numerator: 3, denominator: 3, rate: 1 },
      jobToHire: { numerator: 1, denominator: 2, rate: 0.5 },
      proposalsPerJob: 1.5,
      signupToPaidMembership: {
        LIVE: { numerator: 2, denominator: 3, rate: 2 / 3 },
        TEST: { numerator: 1, denominator: 3, rate: 1 / 3 },
      },
    });
    expect(before.overview.testModeVisible).toBe(true);

    expect(before.growth.daily.points.at(-1)).toMatchObject({ users: 3, jobs: 2 });
    expect(sum(before.growth.monthly.points, (point) => point.users)).toBe(3);
    expect(before.registrations.map((user) => user.fullName).sort()).toEqual(["Asha Client", "Bala Freelancer", "Chitra Freelancer"]);
    expect([before.queues.reports.total, before.queues.disputes.total]).toEqual([1, 1]);

    const { charts } = before;
    expect(sum(charts.usersByRole, (point) => point.freelancers)).toBe(2);
    expect(sum(charts.usersByRole, (point) => point.clients)).toBe(1);
    expect(Object.fromEntries(charts.jobsByCategory.map((item) => [item.label, item.count]))).toEqual({
      "Web development": 1,
      "Design and creative": 1,
    });
    expect(charts.proposalFunnel.map((item) => item.count)).toEqual([3, 2, 2, 1]);
    expect(Object.fromEntries(charts.contractsByStatus.map((item) => [item.key, item.count]))).toMatchObject({
      ACTIVE: 1,
      COMPLETED: 1,
      DISPUTED: 0,
    });
    const revenue = present(charts.membershipRevenue);
    expect(sum(revenue.LIVE, (point) => point.amount)).toBe(69_800);
    expect(sum(revenue.TEST, (point) => point.amount)).toBe(7_900);
    const cohorts = present(charts.newVsRenewing);
    expect(sum(cohorts.LIVE, (point) => point.newMembers + point.renewals)).toBe(2);
    expect(sum(cohorts.TEST, (point) => point.newMembers + point.renewals)).toBe(1);
    expect(present(charts.activeMembersByPlan).map(({ plan, paidLive, paidTest, complimentary }) => ({ plan, paidLive, paidTest, complimentary }))).toEqual([
      { plan: "MONTHLY", paidLive: 1, paidTest: 1, complimentary: 1 },
      { plan: "ANNUAL", paidLive: 0, paidTest: 0, complimentary: 0 },
    ]);
    expect(Object.fromEntries(present(charts.membershipStatusMix).map((item) => [item.key, item.count]))).toEqual({
      ACTIVE_PAID: 2,
      ACTIVE_COMPLIMENTARY: 1,
      PENDING: 0,
      FAILED: 0,
      ENDED: 0,
      NONE: 0,
    });

    expect(before.members).toEqual({
      plans: [
        { plan: "MONTHLY", paidLive: 1, paidTest: 1, complimentary: 1 },
        { plan: "ANNUAL", paidLive: 0, paidTest: 0, complimentary: 0 },
      ],
      total: 3,
      testModeVisible: true,
    });
    expect(before.payments).toEqual({ capturedPayments: { LIVE: 3, TEST: 1 }, paymentsToReview: 0 });
    expect(before.categories).toEqual([
      { slug: "web-development", genuineJobs: 1 },
      { slug: "design-creative", genuineJobs: 1 },
    ]);
    expect(before.inventory).toEqual({ listedJobs: 1, listedFreelancers: 2, clientProfiles: 1, portfolioProjects: 1, reviewsShown: 1 });

    const sample = await createSampleWorld(taxonomy);
    await createCrossRealmRecords(genuine, sample);
    expect(await genuineFigures(genuine.admin)).toEqual(before);
  });

  it("leave out jobs a sample account posted, even ones flagged genuine", async () => {
    // Apart from the records above because the inventory and the category counts follow each listing's own
    // flag, like the public listings; every job figure of the overview, growth and charts checks the client too.
    const taxonomy = await createTaxonomy();
    const { admin } = await createGenuineWorld(taxonomy);
    async function jobFigures() {
      clearCache();
      const [overview, growth, charts] = await Promise.all([
        getOverviewMetrics(admin, "production"),
        getGrowthSeries(admin, "production", "month"),
        getAnalyticsCharts(admin, "production"),
      ]);
      return { jobs: overview.jobs, conversions: overview.conversions, growth: growth.points, jobsByCategory: charts.jobsByCategory };
    }
    const before = await jobFigures();
    expect(before.jobs).toEqual({ published: 2, open: 1 });

    const sampleClient = await createUser({ ...SAMPLE, role: "CLIENT" });
    await createJob({ ...taxonomy.web, client: sampleClient._id });
    await createJob({ ...taxonomy.design, client: sampleClient._id, status: "CLOSED", hiredCount: 1 });
    expect(await jobFigures()).toEqual(before);
  });
});

describe("marketplace inventory", () => {
  it("shows genuine and sample inventory side by side, never summed, whatever demo mode is", async () => {
    const taxonomy = await createTaxonomy();
    const { admin } = await createGenuineWorld(taxonomy);
    await createSampleWorld(taxonomy);

    const inventory = await getMarketplaceInventory(admin);
    expect(inventory).toMatchObject({
      demoMode: true,
      listedJobs: { genuine: 1, sample: 3 },
      listedFreelancers: { genuine: 2, sample: 3 },
      clientProfiles: { genuine: 1, sample: 2 },
      portfolioProjects: { genuine: 1, sample: 2 },
      reviewsShown: { genuine: 1, sample: 2 },
    });
    const rows = [inventory.listedJobs, inventory.listedFreelancers, inventory.clientProfiles, inventory.portfolioProjects, inventory.reviewsShown];
    for (const row of rows) expect(Object.keys(row).sort()).toEqual(["genuine", "sample"]);

    // With demo mode off members see genuine listings only; the panel says so and still counts both realms
    // (counted again, not read from the 60-second cache).
    await createPlatformSettings({ features: { demoMode: false } });
    clearCache();
    const hidden = await getMarketplaceInventory(admin);
    expect(hidden.demoMode).toBe(false);
    expect({ ...hidden, demoMode: true, generatedAt: inventory.generatedAt }).toEqual(inventory);
  });

  it("is for staff only", async () => {
    for (const role of ["CLIENT", "FREELANCER", null] as const) {
      expect(await catchError(getMarketplaceInventory({ role }))).toBeInstanceOf(ForbiddenError);
    }
  });
});

describe("the sample scope", () => {
  it("counts the sample activity only and computes no money or membership figures", async () => {
    const taxonomy = await createTaxonomy();
    const { admin } = await createGenuineWorld(taxonomy);
    await createSampleWorld(taxonomy);

    const overview = await getOverviewMetrics(admin, "demo");
    expect(overview).toMatchObject({
      users: { total: 5, activeFreelancers: 3, activeClients: 2, newLast30Days: 5 },
      jobs: { published: 4, open: 3 },
      applications: { total: 5 },
      contracts: { active: 1, disputed: 1, completed: 1 },
      queues: { openReports: 1, openDisputes: 1 },
      subscriptionRevenue: null,
      paymentVolume: null,
      offPlatformRecords: null,
      testModeVisible: false,
    });
    expect(overview.conversions.signupToPaidMembership).toBeNull();

    const charts = await getAnalyticsCharts(admin, "demo");
    expect(charts.proposalFunnel.map((item) => item.count)).toEqual([5, 4, 3, 1]);
    expect(charts).toMatchObject({
      membershipRevenue: null,
      newVsRenewing: null,
      activeMembersByPlan: null,
      membershipStatusMix: null,
      testModeVisible: false,
    });
    const growth = await getGrowthSeries(admin, "demo", "month");
    expect([sum(growth.points, (point) => point.users), sum(growth.points, (point) => point.jobs)]).toEqual([5, 4]);
    expect((await listRecentRegistrations(admin, "demo", 50)).map((user) => user.isDemo)).toEqual([true, true, true, true, true]);
  });
});

/** A real production deployment, from fixture values only (the database stays this file's test database). */
function stubRealProduction(): void {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION", "false");
  vi.stubEnv("APP_URL", "https://forge.example.test");
  vi.stubEnv("EMAIL_TRANSPORT", "resend");
  vi.stubEnv("RESEND_API_KEY", "re_test_fixture_not_a_key");
  vi.stubEnv("STORAGE_DRIVER", "s3");
  vi.stubEnv("S3_PUBLIC_URL", "https://files.forge.example.test");
  vi.stubEnv("S3_BUCKET", "forge-test-fixture");
  vi.stubEnv("S3_ACCESS_KEY", "fixture-access-key");
  vi.stubEnv("S3_SECRET_KEY", "fixture-secret-key");
  resetEnvCache();
}

describe("in a real production deployment", () => {
  it("shows live money only, ₹0 before the first live payment, and test mode only while genuine test records exist", async () => {
    const taxonomy = await createTaxonomy();
    const admin = actorFromUser(await createAdminUser());
    await createUser({ role: "FREELANCER", membership: "complimentary" });
    await createSampleWorld(taxonomy);

    stubRealProduction();
    try {
      // Launch: sample records (their test-mode payment included) never count, so there is nothing in test mode.
      const launch = await getOverviewMetrics(admin, "production");
      expect(launch.subscriptionRevenue).toEqual({ LIVE: NO_MONEY, TEST: NO_MONEY });
      expect(launch.paymentVolume).toEqual({ LIVE: NO_MONEY, TEST: NO_MONEY });
      expect(launch.testModeVisible).toBe(false);
      expect((await getAnalyticsCharts(admin, "production")).testModeVisible).toBe(false);
      expect(await getActiveMembersSummary(admin)).toMatchObject({ total: 1, testModeVisible: false });

      // A stray test-mode membership and payment are shown apart, as test mode: never live money, never access.
      const tester = await createUser({ role: "CLIENT", membership: "none" });
      await createSubscription({ user: tester._id });
      await createTransaction({ user: tester._id, environment: "TEST", amount: 7_900 });
      clearCache();
      const stray = await getOverviewMetrics(admin, "production");
      expect(stray.subscriptionRevenue).toEqual({ LIVE: NO_MONEY, TEST: { gross: 7_900, refunded: 0, net: 7_900, payments: 1 } });
      expect(stray.testModeVisible).toBe(true);
      const strayCharts = await getAnalyticsCharts(admin, "production");
      expect(strayCharts.testModeVisible).toBe(true);
      expect(present(strayCharts.activeMembersByPlan).find((row) => row.plan === "MONTHLY")).toMatchObject({ paidLive: 0, paidTest: 1, complimentary: 1 });
      // It gives no access here, so the membership status reads it the way the member's own page does: no membership.
      expect(Object.fromEntries(present(strayCharts.membershipStatusMix).map((item) => [item.key, item.count]))).toMatchObject({
        ACTIVE_PAID: 0,
        ACTIVE_COMPLIMENTARY: 1,
        NONE: 1,
      });
      expect(await getActiveMembersSummary(admin)).toMatchObject({ total: 1, testModeVisible: true });
    } finally {
      vi.unstubAllEnvs();
      resetEnvCache();
    }
  });
});
