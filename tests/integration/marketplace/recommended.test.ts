import { describe, expect, it } from "vitest";
import type { JobSearchFilters } from "@/lib/validation/marketplace";
import type { UserDocument } from "@/server/models/user";
import { getRecommendedJobs, listRecommendedJobs } from "@/server/services/marketplace/jobs";
import type { JobCardDTO } from "@/server/services/marketplace/types";
import { createClientUser, createFreelancerProfile, createFreelancerUser, createJob, createProposal } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { createTaxonomy, daysAgo, setDemoMode, viewerOf, webJob, type Taxonomy } from "./helpers";

setupTestDatabase();

const NO_FILTERS: JobSearchFilters = { skills: [], experience: [], duration: [], engagement: [] };
const FIRST_PAGE = { page: 1, pageSize: 20 };

const titles = (jobs: JobCardDTO[]) => jobs.map((job) => job.title);

/** A freelancer whose profile lists React and Node.js in web development. */
async function webFreelancer(taxonomy: Taxonomy, isDemo = false): Promise<UserDocument> {
  const user = await createFreelancerUser({ isDemo });
  await createFreelancerProfile({ user: user._id, skills: [taxonomy.react, taxonomy.node], primaryCategory: taxonomy.web, isDemo });
  return user;
}

describe("recommended jobs", () => {
  it("rank open public jobs by overlap with the profile's skills and category", async () => {
    const taxonomy = await createTaxonomy();
    const freelancer = await webFreelancer(taxonomy);
    await webJob(taxonomy, { title: "Category only match", skills: [taxonomy.figma], ageDays: 1 });
    await webJob(taxonomy, { title: "Both skills and category", skills: [taxonomy.react, taxonomy.node], ageDays: 6 });
    await createJob({ title: "One skill elsewhere", category: taxonomy.design, skills: [taxonomy.node], publishedAt: daysAgo(3) });
    await createJob({ title: "No overlap at all", category: taxonomy.design, skills: [taxonomy.figma] });
    await webJob(taxonomy, { title: "Closed but matching", skills: [taxonomy.react, taxonomy.node], status: "CLOSED" });
    await webJob(taxonomy, { title: "Invite only but matching", visibility: "INVITE_ONLY" });
    await webJob(taxonomy, { title: "Removed but matching", moderation: { status: "REMOVED", reason: "Spam" } });

    const viewer = viewerOf(freelancer);
    expect(titles(await getRecommendedJobs(viewer, 10))).toEqual([
      "Both skills and category",
      "One skill elsewhere",
      "Category only match",
    ]);
    const page = await listRecommendedJobs(viewer, FIRST_PAGE);
    expect(page.basis).toBe("profile");
    expect(page.total).toBe(3);
    expect(titles(page.items)).toEqual(["Both skills and category", "One skill elsewhere", "Category only match"]);
  });

  it("leave out jobs the freelancer already applied to, whatever the proposal's status", async () => {
    const taxonomy = await createTaxonomy();
    const freelancer = await webFreelancer(taxonomy);
    const applied = await webJob(taxonomy, { title: "Already applied", skills: [taxonomy.react, taxonomy.node] });
    const withdrawn = await webJob(taxonomy, { title: "Applied then withdrew" });
    await createProposal({ job: applied._id, freelancer: freelancer._id });
    await createProposal({ job: withdrawn._id, freelancer: freelancer._id, status: "WITHDRAWN" });
    await webJob(taxonomy, { title: "Not applied yet" });
    // Another freelancer's proposal does not hide the job.
    const contested = await webJob(taxonomy, { title: "Someone else applied" });
    await createProposal({ job: contested._id });

    const viewer = viewerOf(freelancer);
    expect(titles(await getRecommendedJobs(viewer, 10)).sort()).toEqual(["Not applied yet", "Someone else applied"]);
    expect((await listRecommendedJobs(viewer, FIRST_PAGE)).total).toBe(2);
  });

  it("keep each account in its own data realm", async () => {
    const taxonomy = await createTaxonomy();
    await webJob(taxonomy, { title: "Real web job" });
    await webJob(taxonomy, { title: "Sample web job", isDemo: true });
    const real = viewerOf(await webFreelancer(taxonomy));
    const demo = viewerOf(await webFreelancer(taxonomy, true));

    expect(titles(await getRecommendedJobs(real, 10))).toEqual(["Real web job"]);
    expect(titles(await getRecommendedJobs(demo, 10))).toEqual(["Sample web job"]);

    await setDemoMode(false);
    expect(titles(await getRecommendedJobs(real, 10))).toEqual(["Real web job"]);
    expect(await getRecommendedJobs(demo, 10)).toEqual([]);
    const page = await listRecommendedJobs(demo, FIRST_PAGE);
    expect(page.items).toEqual([]);
    expect(page.total).toBe(0);
  });

  it("fall back to the newest jobs when the profile has no skills or category", async () => {
    const taxonomy = await createTaxonomy();
    await webJob(taxonomy, { title: "Older web job", ageDays: 4 });
    await createJob({ title: "Newest design job", category: taxonomy.design, skills: [taxonomy.figma], publishedAt: daysAgo(1) });

    const emptyProfile = await createFreelancerUser();
    await createFreelancerProfile({ user: emptyProfile._id, skills: [], primaryCategory: null });
    const noProfile = await createFreelancerUser();

    for (const user of [emptyProfile, noProfile]) {
      const page = await listRecommendedJobs(viewerOf(user), FIRST_PAGE);
      expect(page.basis).toBe("recent");
      expect(titles(page.items)).toEqual(["Newest design job", "Older web job"]);
    }
  });

  it("narrow best matches with the job search filters", async () => {
    const taxonomy = await createTaxonomy();
    const viewer = viewerOf(await webFreelancer(taxonomy));
    await webJob(taxonomy, { title: "Hourly React work", budgetType: "HOURLY", budgetMin: 60_000, budgetMax: 120_000 });
    await webJob(taxonomy, { title: "Fixed price React build" });
    await createJob({ title: "Design job using Node.js", category: taxonomy.design, skills: [taxonomy.node] });

    const hourly = await listRecommendedJobs(viewer, FIRST_PAGE, { ...NO_FILTERS, budgetType: "HOURLY" });
    expect(titles(hourly.items)).toEqual(["Hourly React work"]);
    expect(hourly.basis).toBe("profile");

    const design = await listRecommendedJobs(viewer, FIRST_PAGE, { ...NO_FILTERS, category: taxonomy.designSlug });
    expect(titles(design.items)).toEqual(["Design job using Node.js"]);

    const searched = await listRecommendedJobs(viewer, FIRST_PAGE, { ...NO_FILTERS, q: "price" });
    expect(titles(searched.items)).toEqual(["Fixed price React build"]);

    const unknownSkill = await listRecommendedJobs(viewer, FIRST_PAGE, { ...NO_FILTERS, skills: ["no-such-skill"] });
    expect(unknownSkill.items).toEqual([]);
    expect(unknownSkill.total).toBe(0);
  });

  it("respect the limit and page size", async () => {
    const taxonomy = await createTaxonomy();
    const viewer = viewerOf(await webFreelancer(taxonomy));
    for (const ageDays of [1, 2, 3]) await webJob(taxonomy, { title: `Matching job posted ${ageDays} days ago`, ageDays });

    expect(await getRecommendedJobs(viewer, 2)).toHaveLength(2);
    expect(await getRecommendedJobs(viewer, 0)).toEqual([]);
    expect(await getRecommendedJobs(viewer, 500)).toHaveLength(3);

    const second = await listRecommendedJobs(viewer, { page: 2, pageSize: 2 });
    expect(second.total).toBe(3);
    expect(second.totalPages).toBe(2);
    expect(titles(second.items)).toEqual(["Matching job posted 3 days ago"]);
  });

  it("give clients the newest jobs", async () => {
    const taxonomy = await createTaxonomy();
    await webJob(taxonomy, { title: "Visible to a client" });
    const page = await listRecommendedJobs(viewerOf(await createClientUser()), FIRST_PAGE);
    expect(page.basis).toBe("recent");
    expect(titles(page.items)).toEqual(["Visible to a client"]);
  });
});
