import { describe, expect, it } from "vitest";
import { parseJobSearchParams } from "@/lib/validation/marketplace";
import type { FreelancerSearchQuery } from "@/lib/validation/marketplace";
import type { FreelancerProfileAttrs } from "@/server/models/freelancer-profile";
import { searchFreelancers } from "@/server/services/marketplace/freelancers";
import { getJobBySlug, listLatestJobs, searchJobs } from "@/server/services/marketplace/jobs";
import { genuineFirst } from "@/server/services/marketplace/listing";
import { createFreelancerProfile, createFreelancerUser } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { createTaxonomy, viewerOf, webJob } from "./helpers";

/**
 * Genuine records rank before samples in every public listing (§17): a
 * data-realm rule, not a paid boost. Each sample below would come first on
 * the listing's own order.
 */

setupTestDatabase();

const titles = (items: { title: string }[]) => items.map((item) => item.title);
const headlines = (items: { headline: string }[]) => items.map((item) => item.headline);

function freelancerQuery(overrides: Partial<FreelancerSearchQuery> = {}): FreelancerSearchQuery {
  return { skills: [], experience: [], availability: [], sort: "best_match", page: 1, pageSize: 20, ...overrides };
}

async function listedFreelancer(profile: Partial<FreelancerProfileAttrs>): Promise<void> {
  const isDemo = profile.isDemo ?? false;
  const account = await createFreelancerUser({ isDemo });
  await createFreelancerProfile({ user: account._id, isDemo, ...profile });
}

describe("genuineFirst", () => {
  it("puts isDemo first and keeps the listing's own order after it", () => {
    expect(Object.entries(genuineFirst({ score: -1, publishedAt: -1, _id: -1 }))).toEqual([
      ["isDemo", 1],
      ["score", -1],
      ["publishedAt", -1],
      ["_id", -1],
    ]);
  });
});

describe("job listings", () => {
  it("search lists genuine jobs first in every order, and pages never overlap", async () => {
    const taxonomy = await createTaxonomy();
    await webJob(taxonomy, { title: "Genuine older job", ageDays: 3, budgetMin: 1_000_000, budgetMax: 2_000_000 });
    await webJob(taxonomy, { title: "Genuine newer job", ageDays: 2, budgetMin: 1_000_000, budgetMax: 3_000_000 });
    await webJob(taxonomy, { title: "Sample newest job", ageDays: 0.1, isDemo: true, budgetMin: 1_000_000, budgetMax: 9_000_000 });

    const order = async (params: Record<string, string>) => titles((await searchJobs(null, parseJobSearchParams(params))).items);
    expect(await order({ sort: "newest" })).toEqual(["Genuine newer job", "Genuine older job", "Sample newest job"]);
    expect(await order({ sort: "budget_high" })).toEqual(["Genuine newer job", "Genuine older job", "Sample newest job"]);

    const pages = await Promise.all([1, 2, 3].map((page) => order({ sort: "newest", page: String(page), pageSize: "1" })));
    expect(pages.flat()).toEqual(["Genuine newer job", "Genuine older job", "Sample newest job"]);
  });

  it("search by relevance ranks a genuine description match before a sample title match", async () => {
    const taxonomy = await createTaxonomy();
    await webJob(taxonomy, { title: "Kubernetes cluster migration", isDemo: true });
    await webJob(taxonomy, {
      title: "Write onboarding emails",
      description: "We need a writer for onboarding emails. Experience with kubernetes documentation helps but is not required at all.",
    });

    const result = await searchJobs(null, parseJobSearchParams({ q: "kubernetes" }));
    expect(titles(result.items)).toEqual(["Write onboarding emails", "Kubernetes cluster migration"]);
  });

  it("the latest jobs and a job's related jobs list genuine jobs first", async () => {
    const taxonomy = await createTaxonomy();
    const main = await webJob(taxonomy, { title: "Main listed job", skills: [taxonomy.react, taxonomy.node], ageDays: 4 });
    await webJob(taxonomy, { title: "Genuine same category", skills: [taxonomy.figma], ageDays: 3 });
    await webJob(taxonomy, { title: "Sample sharing both skills", skills: [taxonomy.react, taxonomy.node], isDemo: true, ageDays: 0.1 });

    expect(titles(await listLatestJobs(null, 2))).toEqual(["Genuine same category", "Main listed job"]);
    const page = await getJobBySlug(viewerOf(await createFreelancerUser()), main.slug);
    expect(page?.related.map((item) => item.title)).toEqual(["Genuine same category", "Sample sharing both skills"]);
  });
});

describe("freelancer directory", () => {
  it("lists genuine freelancers first, with and without a text query", async () => {
    await listedFreelancer({ headline: "Shopify store designer", ratingAvg: 5, ratingCount: 60, hourlyRate: 90_000, isDemo: true });
    await listedFreelancer({ headline: "Data analyst", bio: "I build reports and also set up Shopify analytics for small brands.", ratingAvg: 4, ratingCount: 2 });
    await listedFreelancer({ headline: "Copywriter for product pages", hourlyRate: 120_000, ratingAvg: 3, ratingCount: 1 });

    const order = async (query: Partial<FreelancerSearchQuery>) => headlines((await searchFreelancers(null, freelancerQuery(query))).items);
    expect(await order({ q: "shopify" })).toEqual(["Data analyst", "Shopify store designer"]);
    expect(await order({})).toEqual(["Data analyst", "Copywriter for product pages", "Shopify store designer"]);
    expect(await order({ sort: "rate_low" })).toEqual(["Copywriter for product pages", "Data analyst", "Shopify store designer"]);
  });
});
