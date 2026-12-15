import type { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import type { JobAttrs } from "@/server/models/job";
import {
  getCompanyDetails,
  getPricingOverview,
  getSiteFacts,
  invalidatePublicStatsCache,
  listCategoryOverview,
  listExploreCategories,
  listExploreTrendingSkills,
  listHomeCategories,
  listTrendingSkills,
  openJobCountsByCategory,
} from "@/server/services/public";
import { createCategory, createClientUser, createJob, createPlatformSettings, createSkill, daysFromNow } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";

/**
 * Public site services (F1): open-job counts per category, trending skills,
 * pricing and company details, against the §8 listing rule and the §17 demo
 * rules (marketing pages never count demo jobs; member pages follow demo
 * mode).
 */

setupTestDatabase();

function idOf(doc: { _id: Types.ObjectId }): string {
  return doc._id.toHexString();
}

/** Three active categories (web, design, writing in that display order), one inactive, and their skills. */
async function taxonomy() {
  const client = (await createClientUser())._id;
  const demoClient = (await createClientUser({ isDemo: true }))._id;
  const retired = await createCategory({ name: "Retired", slug: "retired", order: 5, isActive: false });
  const web = await createCategory({ name: "Web development", slug: "web-development", order: 10 });
  const design = await createCategory({ name: "Design", slug: "design", order: 20 });
  const writing = await createCategory({ name: "Writing", slug: "writing", order: 30 });
  const react = await createSkill({ name: "React", slug: "react", category: web._id });
  const node = await createSkill({ name: "Node.js", slug: "node-js", category: web._id });
  const flash = await createSkill({ name: "Flash", slug: "flash", category: web._id, isActive: false });
  const figma = await createSkill({ name: "Figma", slug: "figma", category: design._id });
  const job = (overrides: Partial<JobAttrs> = {}) =>
    createJob({ client: overrides.isDemo ? demoClient : client, category: web._id, skills: [react._id], ...overrides });
  return { retired, web, design, writing, react, node, flash, figma, job };
}

describe("open jobs per category", () => {
  it("count only open, public, listed jobs, and demo jobs only when asked", async () => {
    const t = await taxonomy();
    await t.job();
    await t.job();
    await t.job({ moderation: { status: "FLAGGED", reason: "Checking the budget", by: null, at: new Date() } });
    await t.job({ category: t.design._id, skills: [t.figma._id] });
    // None of these are listed publicly.
    await t.job({ status: "DRAFT", publishedAt: null });
    await t.job({ status: "PAUSED" });
    await t.job({ status: "CLOSED", closedAt: new Date() });
    await t.job({ status: "FILLED", closedAt: new Date() });
    await t.job({ visibility: "INVITE_ONLY" });
    await t.job({ moderation: { status: "REMOVED", reason: "Spam", by: null, at: new Date() } });
    await t.job({ deletedAt: new Date() });
    // Demo jobs.
    await t.job({ isDemo: true });
    await t.job({ isDemo: true, category: t.writing._id });

    const real = await openJobCountsByCategory(false);
    expect(real.get(idOf(t.web))).toBe(3);
    expect(real.get(idOf(t.design))).toBe(1);
    expect(real.has(idOf(t.writing))).toBe(false);

    const withDemo = await openJobCountsByCategory(true);
    expect(withDemo.get(idOf(t.web))).toBe(4);
    expect(withDemo.get(idOf(t.design))).toBe(1);
    expect(withDemo.get(idOf(t.writing))).toBe(1);
  });

  it("are cached until the cache is cleared", async () => {
    const t = await taxonomy();
    await t.job();
    expect((await openJobCountsByCategory(false)).get(idOf(t.web))).toBe(1);
    await t.job();
    expect((await openJobCountsByCategory(false)).get(idOf(t.web))).toBe(1);
    invalidatePublicStatsCache();
    expect((await openJobCountsByCategory(false)).get(idOf(t.web))).toBe(2);
  });

  it("expire after a minute", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T09:00:00Z"));
    const t = await taxonomy();
    await t.job();
    expect((await openJobCountsByCategory(false)).get(idOf(t.web))).toBe(1);
    await t.job();
    vi.setSystemTime(new Date("2026-12-14T09:00:59Z"));
    expect((await openJobCountsByCategory(false)).get(idOf(t.web))).toBe(1);
    vi.setSystemTime(new Date("2026-12-14T09:01:01Z"));
    expect((await openJobCountsByCategory(false)).get(idOf(t.web))).toBe(2);
  });
});

describe("categories on the marketing pages", () => {
  it("/categories lists active categories in display order with active skills and real counts only", async () => {
    const t = await taxonomy();
    await t.job();
    await t.job({ category: t.design._id, skills: [t.figma._id] });
    await t.job({ isDemo: true, category: t.writing._id });
    await t.job({ category: t.retired._id });

    const overview = await listCategoryOverview();
    expect(overview.map((category) => [category.slug, category.openJobCount])).toEqual([
      ["web-development", 1],
      ["design", 1],
      // Only demo jobs: no count, never a demo-inclusive number.
      ["writing", null],
    ]);
    expect(overview[0]?.skills.map((skill) => skill.slug)).toEqual(["node-js", "react"]);
    expect(overview[1]?.skills.map((skill) => skill.slug)).toEqual(["figma"]);
    expect(overview[2]?.skills).toEqual([]);
    expect(overview[0]).toMatchObject({
      name: "Web development",
      description: expect.any(String),
      icon: "briefcase",
      id: idOf(t.web),
    });
  });

  it("the home page ranks categories by real open jobs, then display order, up to the limit", async () => {
    const t = await taxonomy();
    await t.job({ category: t.writing._id });
    await t.job({ category: t.writing._id });
    await t.job({ category: t.design._id, skills: [t.figma._id] });
    // Demo jobs never move a category up on a marketing page.
    for (let index = 0; index < 3; index += 1) await t.job({ isDemo: true });

    const home = await listHomeCategories();
    expect(home.map((category) => [category.slug, category.openJobCount])).toEqual([
      ["writing", 2],
      ["design", 1],
      ["web-development", null],
    ]);
    expect((await listHomeCategories(2)).map((category) => category.slug)).toEqual(["writing", "design"]);
    expect(await listHomeCategories(0)).toEqual([]);
  });

  it("show no categories when there are none", async () => {
    expect(await listCategoryOverview()).toEqual([]);
    expect(await listHomeCategories()).toEqual([]);
    expect(await listExploreCategories()).toEqual([]);
  });
});

describe("/explore categories", () => {
  it("count demo jobs only while demo mode shows them in the listings", async () => {
    const t = await taxonomy();
    await t.job();
    await t.job({ isDemo: true });
    await t.job({ isDemo: true, category: t.writing._id });

    await createPlatformSettings({ features: { demoMode: true } });
    expect((await listExploreCategories()).map((category) => [category.slug, category.openJobCount])).toEqual([
      ["web-development", 2],
      ["design", 0],
      ["writing", 1],
    ]);

    await createPlatformSettings({ features: { demoMode: false } });
    expect((await listExploreCategories()).map((category) => [category.slug, category.openJobCount])).toEqual([
      ["web-development", 1],
      ["design", 0],
      ["writing", 0],
    ]);
  });
});

describe("trending skills", () => {
  async function trendingMarketplace() {
    const t = await taxonomy();
    await t.job({ skills: [t.react._id, t.node._id] });
    await t.job({ skills: [t.react._id] });
    await t.job({ skills: [t.node._id], publishedAt: daysFromNow(-29) });
    await t.job({ category: t.design._id, skills: [t.figma._id] });
    // Not counted: published too long ago, not open, an inactive skill.
    await t.job({ skills: [t.node._id], publishedAt: daysFromNow(-31) });
    await t.job({ category: t.design._id, skills: [t.figma._id], status: "CLOSED", closedAt: new Date() });
    await t.job({ skills: [t.flash._id] });
    // Demo jobs.
    await t.job({ isDemo: true, category: t.design._id, skills: [t.figma._id] });
    await t.job({ isDemo: true, category: t.design._id, skills: [t.figma._id] });
    return t;
  }

  it("rank active skills by open public jobs of the last 30 days, genuine jobs first, ties by name", async () => {
    await trendingMarketplace();
    expect((await listTrendingSkills(false, 10)).map((skill) => [skill.slug, skill.jobCount])).toEqual([
      ["node-js", 2],
      ["react", 2],
      ["figma", 1],
    ]);
    // Figma has the most jobs only thanks to two samples, so the skills genuine jobs ask for more come first (§17).
    expect((await listTrendingSkills(true, 10)).map((skill) => [skill.slug, skill.jobCount])).toEqual([
      ["node-js", 2],
      ["react", 2],
      ["figma", 3],
    ]);
    expect((await listTrendingSkills(false, 1)).map((skill) => skill.slug)).toEqual(["node-js"]);
    expect(await listTrendingSkills(false, 0)).toEqual([]);
  });

  it("follow demo mode on /explore", async () => {
    await trendingMarketplace();
    await createPlatformSettings({ features: { demoMode: true } });
    expect((await listExploreTrendingSkills(3)).map((skill) => [skill.slug, skill.jobCount])).toEqual([
      ["node-js", 2],
      ["react", 2],
      ["figma", 3],
    ]);
    await createPlatformSettings({ features: { demoMode: false } });
    expect((await listExploreTrendingSkills(3)).map((skill) => [skill.slug, skill.jobCount])).toEqual([
      ["node-js", 2],
      ["react", 2],
      ["figma", 1],
    ]);
  });

  it("are empty without recent jobs", async () => {
    const t = await taxonomy();
    await t.job({ publishedAt: daysFromNow(-45) });
    expect(await listTrendingSkills(false, 10)).toEqual([]);
    expect(await listExploreTrendingSkills(10)).toEqual([]);
  });
});

describe("pricing and company details", () => {
  it("follow the platform settings", async () => {
    const before = await getPricingOverview();
    expect(before).toMatchObject({ monthly: { price: 9900 }, annual: { price: 79900 }, annualSavings: 38900, testMode: false });

    await createPlatformSettings({
      pricing: { monthly: 14900, introMonthly: 9900, introPeriods: 1, annual: 129900 },
      plans: { member: { freelancerProposalsPerMonth: 40, clientOpenJobs: 5 } },
      features: { demoMode: false },
    });
    const after = await getPricingOverview();
    expect(after).toMatchObject({
      monthly: { price: 14900 },
      annual: { price: 129900 },
      intro: { price: 9900, periods: 1 },
      annualSavings: 12 * 14900 - 129900,
      annualPerMonth: Math.round(129900 / 12),
      limits: { freelancerProposalsPerMonth: 40, clientOpenJobs: 5 },
      demoMode: false,
    });
  });

  it("flag Razorpay test mode", async () => {
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_FixtureNotReal1");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "test-secret-fixture-not-real");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "test-webhook-fixture-not-real");
    resetEnvCache();
    expect((await getPricingOverview()).testMode).toBe(true);
  });

  it("give only the business details a Super Admin entered (the default brand name is not a legal name)", async () => {
    expect(await getCompanyDetails()).toEqual({
      legalName: null,
      address: null,
      gstin: null,
      supportEmail: null,
      supportPhone: null,
    });

    await createPlatformSettings({
      billing: { sellerName: "Forge Marketplace Private Limited", sellerAddress: "12 Residency Road, Bengaluru 560025" },
      support: { email: "help@forge.test", phone: "+91 80 4000 1234" },
      features: { milestonePaymentsMode: "RAZORPAY", withdrawalsEnabled: true },
    });
    expect(await getCompanyDetails()).toEqual({
      legalName: "Forge Marketplace Private Limited",
      address: "12 Residency Road, Bengaluru 560025",
      gstin: null,
      supportEmail: "help@forge.test",
      supportPhone: "+91 80 4000 1234",
    });
    expect(await getSiteFacts()).toMatchObject({
      company: { legalName: "Forge Marketplace Private Limited" },
      legalReviewed: false,
      milestonePaymentsMode: "RAZORPAY",
      withdrawalsEnabled: true,
    });
  });
});
