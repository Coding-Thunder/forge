import { describe, expect, it } from "vitest";
import { parseJobSearchParams } from "@/lib/validation/marketplace";
import { JobModel } from "@/server/models/job";
import { listLatestJobs, searchJobs } from "@/server/services/marketplace/jobs";
import { createFreelancerUser, createJob } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { clientWithProfile, createTaxonomy, daysAgo, setDemoMode, viewerOf, webJob } from "./helpers";

setupTestDatabase();

async function freelancerViewer() {
  return viewerOf(await createFreelancerUser());
}

async function search(params: Record<string, string>) {
  return searchJobs(await freelancerViewer(), parseJobSearchParams(params));
}

const titles = (items: { title: string }[]) => items.map((item) => item.title);

describe("searchJobs: listing rules", () => {
  it("lists only open, public, published jobs that are not removed or deleted", async () => {
    const taxonomy = await createTaxonomy();
    await webJob(taxonomy, { title: "Visible open job" });
    await webJob(taxonomy, { title: "Flagged but listed job", moderation: { status: "FLAGGED" } });
    await webJob(taxonomy, { title: "Draft job here", status: "DRAFT", publishedAt: null });
    await webJob(taxonomy, { title: "Paused job here", status: "PAUSED" });
    await webJob(taxonomy, { title: "Closed job here", status: "CLOSED", closedAt: new Date() });
    await webJob(taxonomy, { title: "Filled job here", status: "FILLED" });
    await webJob(taxonomy, { title: "Removed job here", moderation: { status: "REMOVED", reason: "Spam" } });
    await webJob(taxonomy, { title: "Deleted job here", deletedAt: new Date() });
    await webJob(taxonomy, { title: "Invite only job here", visibility: "INVITE_ONLY" });

    const result = await search({});
    expect(titles(result.items).sort()).toEqual(["Flagged but listed job", "Visible open job"]);
    expect(result.total).toBe(2);
  });

  it("includes demo jobs while demo mode is on and hides them when it is off", async () => {
    const taxonomy = await createTaxonomy();
    await webJob(taxonomy, { title: "Real job for search" });
    await webJob(taxonomy, { title: "Sample job for search", isDemo: true });

    expect((await search({})).total).toBe(2);
    await setDemoMode(false);
    const result = await search({});
    expect(titles(result.items)).toEqual(["Real job for search"]);
  });
});

describe("searchJobs: text search", () => {
  it("matches title and description words and ranks title matches first", async () => {
    const taxonomy = await createTaxonomy();
    await webJob(taxonomy, {
      title: "Write onboarding emails",
      description: "We need a writer for onboarding emails. Experience with kubernetes documentation helps but is not required at all.",
    });
    await webJob(taxonomy, { title: "Kubernetes cluster migration", ageDays: 5 });
    await webJob(taxonomy, { title: "Logo design for a bakery" });

    const result = await search({ q: "kubernetes" });
    expect(titles(result.items)).toEqual(["Kubernetes cluster migration", "Write onboarding emails"]);
    expect(result.total).toBe(2);

    const newest = await search({ q: "kubernetes", sort: "newest" });
    expect(titles(newest.items)).toEqual(["Write onboarding emails", "Kubernetes cluster migration"]);
  });
});

describe("searchJobs: filters", () => {
  it("filters by category and by any of the skills", async () => {
    const taxonomy = await createTaxonomy();
    await webJob(taxonomy, { title: "React job one" });
    await webJob(taxonomy, { title: "Node job two", skills: [taxonomy.node] });
    await createJob({ title: "Figma job three", category: taxonomy.design, skills: [taxonomy.figma] });

    expect(titles((await search({ category: taxonomy.designSlug })).items)).toEqual(["Figma job three"]);
    expect(titles((await search({ skills: `${taxonomy.reactSlug},${taxonomy.figmaSlug}` })).items).sort()).toEqual([
      "Figma job three",
      "React job one",
    ]);
    expect((await search({ category: "no-such-category" })).total).toBe(0);
    expect((await search({ skills: "no-such-skill" })).total).toBe(0);
  });

  it("filters by budget type and by an overlapping budget range in rupees", async () => {
    const taxonomy = await createTaxonomy();
    await webJob(taxonomy, { title: "Small fixed job", budgetMin: 500_000, budgetMax: 1_000_000 });
    await webJob(taxonomy, { title: "Large fixed job", budgetMin: 10_000_000, budgetMax: 20_000_000 });
    await webJob(taxonomy, { title: "Hourly job", budgetType: "HOURLY", budgetMin: 80_000, budgetMax: 150_000 });

    expect(titles((await search({ type: "HOURLY" })).items)).toEqual(["Hourly job"]);
    // ₹8,000–₹50,000 overlaps the small job (₹5,000–₹10,000) only.
    expect(titles((await search({ type: "FIXED", min: "8000", max: "50000" })).items)).toEqual(["Small fixed job"]);
    expect(titles((await search({ min: "150000" })).items)).toEqual(["Large fixed job"]);
  });

  it("filters by experience, duration, engagement and posting date", async () => {
    const taxonomy = await createTaxonomy();
    await webJob(taxonomy, {
      title: "Entry quick job",
      experienceLevel: "ENTRY",
      duration: "LESS_THAN_1_MONTH",
      engagement: "ONE_TIME",
      ageDays: 0.5,
    });
    await webJob(taxonomy, {
      title: "Expert long job",
      experienceLevel: "EXPERT",
      duration: "MORE_THAN_SIX_MONTHS",
      engagement: "LONG_TERM",
      ageDays: 10,
    });

    expect(titles((await search({ experience: "EXPERT" })).items)).toEqual(["Expert long job"]);
    expect(titles((await search({ duration: "LESS_THAN_1_MONTH" })).items)).toEqual(["Entry quick job"]);
    expect(titles((await search({ engagement: "LONG_TERM,SHORT_TERM" })).items)).toEqual(["Expert long job"]);
    expect(titles((await search({ posted: "1d" })).items)).toEqual(["Entry quick job"]);
    expect((await search({ posted: "30d" })).total).toBe(2);
  });
});

describe("searchJobs: sorting and pagination", () => {
  it("sorts by date, budget and proposal count", async () => {
    const taxonomy = await createTaxonomy();
    await webJob(taxonomy, { title: "Oldest job", ageDays: 9, budgetMin: 100_000, budgetMax: 900_000, proposalCount: 7 });
    await webJob(taxonomy, { title: "Middle job", ageDays: 5, budgetMin: 300_000, budgetMax: 3_000_000, proposalCount: 0 });
    await webJob(taxonomy, { title: "Newest job", ageDays: 1, budgetMin: 200_000, budgetMax: 400_000, proposalCount: 3 });

    expect(titles((await search({})).items)).toEqual(["Newest job", "Middle job", "Oldest job"]);
    expect(titles((await search({ sort: "budget_high" })).items)).toEqual(["Middle job", "Oldest job", "Newest job"]);
    expect(titles((await search({ sort: "budget_low" })).items)).toEqual(["Oldest job", "Newest job", "Middle job"]);
    expect(titles((await search({ sort: "fewest_proposals" })).items)).toEqual(["Middle job", "Newest job", "Oldest job"]);
  });

  it("pages through results with at most 50 per page", async () => {
    const taxonomy = await createTaxonomy();
    const client = await clientWithProfile();
    await JobModel.insertMany(
      Array.from({ length: 55 }, (_, index) => ({
        title: `Bulk listing number ${index + 1}`,
        slug: `bulk-listing-${index + 1}`,
        description: "A bulk job used to check pagination bounds in the marketplace search service tests.",
        category: taxonomy.web,
        skills: [taxonomy.react],
        budgetType: "FIXED",
        budgetMin: 100_000,
        budgetMax: 200_000,
        experienceLevel: "INTERMEDIATE",
        duration: "ONE_TO_THREE_MONTHS",
        engagement: "SHORT_TERM",
        client,
        status: "OPEN",
        visibility: "PUBLIC",
        publishedAt: daysAgo(index / 10),
      })),
    );

    const first = await search({ pageSize: "500" });
    expect(first.pageSize).toBe(50);
    expect(first.items).toHaveLength(50);
    expect(first.total).toBe(55);
    expect(first.totalPages).toBe(2);
    expect(first.items[0]?.title).toBe("Bulk listing number 1");

    const second = await search({ pageSize: "50", page: "2" });
    expect(second.items).toHaveLength(5);
    expect(new Set([...first.items, ...second.items].map((job) => job.id)).size).toBe(55);

    const beyond = await search({ page: "9" });
    expect(beyond.items).toEqual([]);
    expect(beyond.total).toBe(55);

    const clamped = await searchJobs(await freelancerViewer(), { ...parseJobSearchParams({}), page: -4, pageSize: 0 });
    expect(clamped).toMatchObject({ page: 1, pageSize: 20 });
  });
});

describe("job cards", () => {
  it("map to the §22 DTO with paise, ISO dates and client details", async () => {
    const taxonomy = await createTaxonomy();
    const client = await clientWithProfile({ companyName: "Saffron Labs", country: "India", ratingAvg: 4.6, ratingCount: 12 });
    const publishedAt = daysAgo(2);
    await webJob(taxonomy, {
      title: "Card mapping job",
      description: `${"Detailed requirements for the dashboard project. ".repeat(12)}Final line.`,
      client,
      skills: [taxonomy.react, taxonomy.node],
      budgetMin: 2_500_050,
      budgetMax: 5_000_000,
      proposalCount: 4,
      publishedAt,
    });

    const [card] = (await search({})).items;
    expect(card).toMatchObject({
      slug: expect.stringMatching(/^card-mapping-job/),
      title: "Card mapping job",
      budgetType: "FIXED",
      budgetMin: 2_500_050,
      budgetMax: 5_000_000,
      currency: "INR",
      experienceLevel: "INTERMEDIATE",
      status: "OPEN",
      category: { id: taxonomy.web.toHexString(), name: "Web development", slug: "web-development" },
      proposalCount: 4,
      publishedAt: publishedAt.toISOString(),
      isDemo: false,
      client: { id: client.toHexString(), displayName: "Saffron Labs", country: "India", ratingAvg: 4.6, ratingCount: 12, isPro: false },
    });
    expect(card?.skills.map((skill) => skill.slug).sort()).toEqual(["node-js", "react"]);
    expect(card?.excerpt.length).toBeLessThanOrEqual(221);
    expect(card?.excerpt.endsWith("…")).toBe(true);
    expect(Object.keys(card ?? {})).not.toContain("description");
  });
});

describe("listLatestJobs", () => {
  it("returns the newest listed jobs within the limit, genuine jobs before samples", async () => {
    const taxonomy = await createTaxonomy();
    await webJob(taxonomy, { title: "Latest older", ageDays: 3 });
    await webJob(taxonomy, { title: "Latest newer", ageDays: 1 });
    await webJob(taxonomy, { title: "Latest draft", status: "DRAFT" });
    await webJob(taxonomy, { title: "Latest sample", isDemo: true, ageDays: 0.1 });

    expect(titles(await listLatestJobs(null, 3))).toEqual(["Latest newer", "Latest older", "Latest sample"]);
    await setDemoMode(false);
    expect(titles(await listLatestJobs(null, 10))).toEqual(["Latest newer", "Latest older"]);
    expect(await listLatestJobs(null, 0)).toEqual([]);
    expect((await listLatestJobs(null, 500)).length).toBe(2);
  });
});
