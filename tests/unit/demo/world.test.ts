import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { PLATFORM_SETTINGS_DEFAULTS } from "@/lib/domain/platform-settings";
import { ValidationError } from "@/server/errors";
import { buildSeedWorld, validateSeedQuantities, type SeedWorldInput, type ShowcaseIds } from "@/server/seed/build/assemble";
import { buildDocuments, documentCounts, type DemoDocuments } from "@/server/seed/build/documents";
import { buildTaxonomy, type Taxonomy } from "@/server/seed/taxonomy";
import type { SeedQuantities } from "@/server/seed/types";
import { TAXONOMY } from "@/server/taxonomy-data";

/**
 * The generator without a database: the same seed gives the same content
 * (whatever the batch id), the documents match the requested quantities, and
 * nothing is dated after the anchor.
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
  notifications: 120,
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

function input(overrides: Partial<SeedWorldInput> = {}): SeedWorldInput {
  return {
    seed: 20261211,
    batchId: "demo-seed-test-a",
    anchor: ANCHOR,
    quantities: { ...QUANTITIES },
    taxonomy: testTaxonomy(),
    pricing: PLATFORM_SETTINGS_DEFAULTS.pricing,
    taken: { emails: new Set(), usernames: new Set(), companyNames: new Set() },
    takenSlugs: new Set(),
    showcase: null,
    ...overrides,
  };
}

/** The documents as JSON with ids numbered by first appearance and the batch id removed. */
function canonical(documents: DemoDocuments): string {
  const numbers = new Map<string, number>();
  const numberOf = (hex: string) => {
    let value = numbers.get(hex);
    if (value === undefined) {
      value = numbers.size;
      numbers.set(hex, value);
    }
    return `#${value}`;
  };
  return JSON.stringify(documents, (key, value: unknown) => {
    if (key === "demoBatchId") return "<batch>";
    if (typeof value === "string") return value.replace(/[0-9a-f]{24}/g, numberOf);
    return value;
  });
}

describe("buildSeedWorld", () => {
  it("creates exactly the requested quantities", () => {
    const { documents, existing } = buildDocuments(buildSeedWorld(input()));
    const counts = documentCounts(documents);
    expect(counts).toMatchObject({
      users: QUANTITIES.freelancers + QUANTITIES.clients,
      freelancerProfiles: QUANTITIES.freelancers,
      clientProfiles: QUANTITIES.clients,
      jobs: QUANTITIES.jobs,
      proposals: QUANTITIES.proposals,
      contracts: QUANTITIES.contracts,
      reviews: QUANTITIES.reviews,
      messages: QUANTITIES.messages,
      portfolioProjects: QUANTITIES.portfolioProjects,
      notifications: QUANTITIES.notifications,
    });
    expect(existing.showcase).toEqual([]);
  });

  it("produces the same content for the same seed, whatever the batch id", () => {
    const first = buildDocuments(buildSeedWorld(input({ batchId: "demo-seed-test-a" }))).documents;
    const second = buildDocuments(buildSeedWorld(input({ batchId: "demo-seed-test-b" }))).documents;
    expect(second.jobs.slice(0, 5).map((job) => job.title)).toEqual(first.jobs.slice(0, 5).map((job) => job.title));
    expect(canonical(second)).toEqual(canonical(first));
    expect(first.users.every((user) => user.demoBatchId === "demo-seed-test-a")).toBe(true);
  });

  it("produces different content for a different seed", () => {
    const first = buildSeedWorld(input()).jobs.map((job) => job.title);
    const other = buildSeedWorld(input({ seed: 7 })).jobs.map((job) => job.title);
    expect(other).not.toEqual(first);
  });

  it("labels every document and dates nothing after the anchor", () => {
    const { documents } = buildDocuments(buildSeedWorld(input()));
    for (const [name, list] of Object.entries(documents) as [string, { isDemo?: boolean; demoBatchId?: string | null; createdAt: Date; updatedAt: Date }[]][]) {
      for (const doc of list) {
        expect(doc.isDemo, name).toBe(true);
        expect(doc.demoBatchId, name).toBe("demo-seed-test-a");
        expect(doc.createdAt.getTime(), name).toBeLessThanOrEqual(ANCHOR.getTime());
        expect(doc.updatedAt.getTime(), name).toBeGreaterThanOrEqual(doc.createdAt.getTime());
        expect(doc.updatedAt.getTime(), name).toBeLessThanOrEqual(ANCHOR.getTime());
      }
    }
    for (const user of documents.users) {
      expect(user.email).toMatch(/^[a-z]+\.[a-z]+\.\d{4}@demo\.forge\.invalid$/);
      expect(user.avatar).toBeNull();
    }
    expect(Object.keys(documents)).not.toContain("invoices");
  });

  it("avoids emails, usernames and company names that are already taken", () => {
    const baseline = buildDocuments(buildSeedWorld(input())).documents;
    const takenEmail = baseline.users[0]?.email ?? "";
    const takenUsername = baseline.users[1]?.username ?? "";
    const { documents } = buildDocuments(
      buildSeedWorld(input({ taken: { emails: new Set([takenEmail]), usernames: new Set([takenUsername]), companyNames: new Set() } })),
    );
    expect(documents.users.some((user) => user.email === takenEmail)).toBe(false);
    expect(documents.users.some((user) => user.username === takenUsername)).toBe(false);
  });

  it("gives the showcase accounts profile updates instead of new users and a lived-in history", () => {
    const showcase: ShowcaseIds = { freelancer: new Types.ObjectId(), client: new Types.ObjectId() };
    const { documents, existing } = buildDocuments(buildSeedWorld(input({ showcase })));
    expect(documents.users).toHaveLength(QUANTITIES.freelancers + QUANTITIES.clients - 2);
    expect(existing.showcase.map((entry) => entry.id.toHexString()).sort()).toEqual(
      [showcase.freelancer.toHexString(), showcase.client.toHexString()].sort(),
    );
    expect(documents.freelancerProfiles.some((profile) => profile.user.equals(showcase.freelancer))).toBe(true);
    expect(documents.clientProfiles.some((profile) => profile.user.equals(showcase.client))).toBe(true);
    const freelancerContracts = documents.contracts.filter((contract) => contract.freelancer.equals(showcase.freelancer));
    expect(freelancerContracts.map((contract) => contract.status)).toEqual(expect.arrayContaining(["ACTIVE", "COMPLETED"]));
    expect(documents.jobs.filter((job) => job.client.equals(showcase.client)).length).toBeGreaterThanOrEqual(3);
  });

  it("keeps the exact totals when the quantities are too small for the showcase scenarios, and plays them all from the E2E size up", () => {
    const showcase: ShowcaseIds = { freelancer: new Types.ObjectId(), client: new Types.ObjectId() };
    const small: SeedQuantities = { freelancers: 4, clients: 2, jobs: 4, proposals: 6, contracts: 2, reviews: 2, messages: 6, portfolioProjects: 3, notifications: 4 };
    const tiny = buildDocuments(buildSeedWorld(input({ quantities: small, showcase })));
    expect({ ...documentCounts(tiny.documents), users: tiny.documents.users.length + tiny.existing.showcase.length }).toMatchObject({
      users: 6,
      jobs: 4,
      proposals: 6,
      contracts: 2,
      reviews: 2,
      messages: 6,
      portfolioProjects: 3,
      notifications: 4,
    });
    expect(tiny.documents.contracts.filter((contract) => contract.freelancer.equals(showcase.freelancer))).toEqual([]);

    // The quantities tests/e2e/smoke/showcase-sign-in.spec.ts seeds: the smallest that hold every scenario (four active contracts).
    const e2e: SeedQuantities = { freelancers: 16, clients: 4, jobs: 24, proposals: 80, contracts: 20, reviews: 10, messages: 120, portfolioProjects: 16, notifications: 60 };
    const { documents } = buildDocuments(buildSeedWorld(input({ quantities: e2e, showcase })));
    const statuses = documents.contracts.filter((contract) => contract.freelancer.equals(showcase.freelancer)).map((contract) => contract.status);
    expect(statuses.filter((status) => status === "ACTIVE")).toHaveLength(3);
    expect(statuses.filter((status) => status === "COMPLETED")).toHaveLength(2);
    expect(statuses.filter((status) => status === "PENDING_ACCEPTANCE")).toHaveLength(1);
    expect(documentCounts(documents)).toMatchObject({ jobs: 24, proposals: 80, contracts: 20, reviews: 10, messages: 120 });
  });
});

describe("validateSeedQuantities", () => {
  it("accepts the defaults and rejects quantities that cannot be coherent", () => {
    expect(() => validateSeedQuantities(QUANTITIES)).not.toThrow();
    const cases: Partial<SeedQuantities>[] = [
      { jobs: 10, contracts: 20 },
      { clients: 0 },
      { reviews: QUANTITIES.contracts * 2 + 1 },
      { portfolioProjects: QUANTITIES.freelancers * 3 + 1 },
      { notifications: QUANTITIES.proposals + QUANTITIES.contracts + 1 },
      { freelancers: -1 },
      { jobs: 1.5 },
    ];
    for (const change of cases) {
      expect(() => validateSeedQuantities({ ...QUANTITIES, ...change }), JSON.stringify(change)).toThrow(ValidationError);
    }
  });
});
