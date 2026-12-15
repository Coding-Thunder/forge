import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { PLATFORM_SETTINGS_DEFAULTS } from "@/lib/domain/platform-settings";
import { buildSeedWorld, validateSeedQuantities } from "@/server/seed/build/assemble";
import { buildDocuments } from "@/server/seed/build/documents";
import { documentsDigest, taxonomyDigest } from "@/server/seed/digest";
import { buildProductionWorld, PRODUCTION_SEED_QUANTITIES, PRODUCTION_WORLD_PROFILE, type ProductionWorldInput } from "@/server/seed/production-world";
import { buildTaxonomy, type Taxonomy } from "@/server/seed/taxonomy";
import type { SeedQuantities } from "@/server/seed/types";
import { TAXONOMY } from "@/server/taxonomy-data";

/**
 * The world of the production marketplace seed (src/server/seed/production-world.ts)
 * without a database: the owner's quantities, nothing financial, no
 * credentials or verified emails, every document labelled with its batch,
 * and a digest that is the same for the same inputs.
 */

const QUANTITIES: SeedQuantities = {
  freelancers: 40,
  clients: 12,
  jobs: 40,
  proposals: 160,
  contracts: 16,
  reviews: 14,
  messages: 200,
  portfolioProjects: 40,
  notifications: 0,
};
const ANCHOR = new Date("2026-12-01T06:30:00.000Z");

function objectIdFrom(text: string): Types.ObjectId {
  return new Types.ObjectId(Buffer.from(text.padStart(12, "0").slice(-12)));
}

function testTaxonomy(): Taxonomy {
  const categories = TAXONOMY.map((category, index) => ({ _id: objectIdFrom(`c${index}`), slug: category.slug, name: category.name }));
  const skills = TAXONOMY.flatMap((category, index) =>
    category.skills.map((skill, skillIndex) => ({
      _id: objectIdFrom(`s${index}-${skillIndex}`),
      slug: skill.slug,
      name: skill.name,
      category: objectIdFrom(`c${index}`),
    })),
  );
  return buildTaxonomy(categories, skills);
}

function input(overrides: Partial<ProductionWorldInput> = {}): ProductionWorldInput {
  return {
    seed: 20261211,
    batchId: "prod-seed-test-a",
    anchor: ANCHOR,
    quantities: { ...QUANTITIES },
    taxonomy: testTaxonomy(),
    taken: { emails: new Set(), usernames: new Set(), companyNames: new Set() },
    takenSlugs: new Set(),
    ...overrides,
  };
}

describe("production world", () => {
  it("uses the owner's quantities: 800 freelancers, 200 clients, 1,000 jobs and no notifications", () => {
    expect(PRODUCTION_SEED_QUANTITIES).toEqual({
      freelancers: 800,
      clients: 200,
      jobs: 1000,
      proposals: 4000,
      contracts: 500,
      reviews: 500,
      messages: 5000,
      portfolioProjects: 1000,
      notifications: 0,
    });
    expect(Object.isFrozen(PRODUCTION_SEED_QUANTITIES)).toBe(true);
    expect(() => validateSeedQuantities({ ...PRODUCTION_SEED_QUANTITIES })).not.toThrow();
    expect(PRODUCTION_WORLD_PROFILE).toEqual({ memberships: false, offPlatformPaymentRecords: false });
  });

  it("builds exactly the requested records and nothing financial, credential-like or verified", () => {
    const world = buildProductionWorld(input());
    const { documents, planned } = world;
    expect(planned).toMatchObject({
      users: QUANTITIES.freelancers + QUANTITIES.clients,
      freelancerProfiles: QUANTITIES.freelancers,
      clientProfiles: QUANTITIES.clients,
      portfolioProjects: QUANTITIES.portfolioProjects,
      jobs: QUANTITIES.jobs,
      proposals: QUANTITIES.proposals,
      contracts: QUANTITIES.contracts,
      reviews: QUANTITIES.reviews,
      messages: QUANTITIES.messages,
      notifications: 0,
      subscriptions: 0,
      transactions: 0,
    });
    expect(documents.subscriptions).toEqual([]);
    expect(documents.transactions).toEqual([]);
    expect(documents.notifications).toEqual([]);
    for (const user of documents.users) {
      expect(user).toMatchObject({ isDemo: true, demoBatchId: "prod-seed-test-a", emailVerified: false, isShowcase: false, authProviders: [], subscription: null });
      expect(user.email.endsWith("@demo.forge.invalid")).toBe(true);
    }
    expect(documents.milestones.length).toBeGreaterThan(0);
    expect(documents.milestones.some((milestone) => milestone.status === "APPROVED")).toBe(true);
    for (const milestone of documents.milestones) expect(milestone.payment).toMatchObject({ status: "UNPAID", transaction: null });
    for (const collection of Object.values(documents)) {
      for (const document of collection) expect(document).toMatchObject({ isDemo: true, demoBatchId: "prod-seed-test-a" });
    }
  });

  it("keeps the development world as it was (memberships, payment records, verified emails)", () => {
    const development = buildDocuments(
      buildSeedWorld({ ...input(), quantities: { ...QUANTITIES, notifications: 60 }, pricing: PLATFORM_SETTINGS_DEFAULTS.pricing, showcase: null }),
    ).documents;
    expect(development.subscriptions.length).toBeGreaterThan(0);
    expect(development.transactions.some((transaction) => transaction.kind === "SUBSCRIPTION_PAYMENT")).toBe(true);
    expect(development.milestones.some((milestone) => milestone.payment.status !== "UNPAID")).toBe(true);
    expect(development.users.every((user) => user.emailVerified)).toBe(true);
    expect(development.notifications).toHaveLength(60);
  });

  it("has a digest that depends only on its inputs", () => {
    const first = buildProductionWorld(input());
    const again = buildProductionWorld(input());
    expect(again.digest).toBe(first.digest);
    expect(first.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(documentsDigest(first.documents)).toBe(first.digest);
    expect(buildProductionWorld(input({ batchId: "prod-seed-test-b" })).digest).not.toBe(first.digest);
    expect(buildProductionWorld(input({ seed: 7 })).digest).not.toBe(first.digest);
    expect(buildProductionWorld(input({ anchor: new Date("2026-11-01T06:30:00.000Z") })).digest).not.toBe(first.digest);
  });

  it("avoids identifiers that are taken", () => {
    const free = buildProductionWorld(input()).documents;
    const username = free.users[0]?.username ?? "";
    const slug = free.jobs[0]?.slug ?? "";
    const company = free.clientProfiles.find((profile) => profile.companyName)?.companyName ?? "";
    expect([username, slug, company].every(Boolean)).toBe(true);
    const avoided = buildProductionWorld(
      input({ taken: { emails: new Set(), usernames: new Set([username]), companyNames: new Set([company]) }, takenSlugs: new Set([slug]) }),
    ).documents;
    expect(avoided.users.map((user) => user.username)).not.toContain(username);
    expect(avoided.jobs.map((job) => job.slug)).not.toContain(slug);
    expect(avoided.clientProfiles.map((profile) => profile.companyName)).not.toContain(company);
  });

  it("has a taxonomy digest that changes with the taxonomy", () => {
    const taxonomy = testTaxonomy();
    expect(taxonomyDigest(testTaxonomy())).toBe(taxonomyDigest(taxonomy));
    const fewer = buildTaxonomy(
      taxonomy.categories.slice(1).map((category) => ({ _id: category.id, slug: category.slug, name: category.name })),
      taxonomy.categories.slice(1).flatMap((category) => category.skills.map((skill) => ({ _id: skill.id, slug: skill.slug, name: skill.name, category: category.id }))),
    );
    expect(taxonomyDigest(fewer)).not.toBe(taxonomyDigest(taxonomy));
  });
});
