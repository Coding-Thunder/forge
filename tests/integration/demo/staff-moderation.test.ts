import { beforeEach, describe, expect, it } from "vitest";
import { JobModel } from "@/server/models/job";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { ProposalModel } from "@/server/models/proposal";
import { ReviewModel } from "@/server/models/review";
import { UserModel } from "@/server/models/user";
import { seedDemoData, verifyDemoData, type SeedQuantities } from "@/server/seed";
import { countDemoDocuments } from "@/server/seed/collections";
import { moderateJob } from "@/server/services/admin/jobs";
import { moderatePortfolioProject } from "@/server/services/admin/portfolio";
import { moderateReview } from "@/server/services/admin/reviews";
import { changeUserStatus } from "@/server/services/admin/users";
import { actorFromUser, createAdminUser } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { insertTaxonomy, TEST_ANCHOR } from "./helpers";

/**
 * Staff moderation of seeded records (§17): real staff remove sample jobs,
 * reviews and portfolio projects and suspend or ban sample accounts, and the
 * seeded batch still passes every integrity check afterwards. Each record is
 * changed in place (never deleted, so an insert-only seed run cannot bring it
 * back) and no sample account is notified.
 */

setupTestDatabase();

const QUANTITIES: SeedQuantities = {
  freelancers: 12,
  clients: 4,
  jobs: 16,
  proposals: 40,
  contracts: 8,
  reviews: 6,
  messages: 40,
  portfolioProjects: 10,
  notifications: 30,
};

async function one<T>(query: Promise<T | null>, what: string): Promise<T> {
  const found = await query;
  if (!found) throw new Error(`the seed has no ${what}`);
  return found;
}

beforeEach(async () => {
  await insertTaxonomy();
});

describe("staff moderation of seeded records", () => {
  it("keeps every record and every integrity check intact", async () => {
    await seedDemoData({ ...QUANTITIES, anchorDate: TEST_ANCHOR });
    const admin = actorFromUser(await createAdminUser());
    const before = await countDemoDocuments();

    const job = await one(JobModel.findOne({ isDemo: true, status: "OPEN" }).lean(), "open sample job");
    const review = await one(ReviewModel.findOne({ isDemo: true, deletedAt: null }).lean(), "sample review");
    const project = await one(PortfolioProjectModel.findOne({ isDemo: true, deletedAt: null }).lean(), "sample portfolio project");
    const openJobClients = await JobModel.distinct("client", { isDemo: true, status: "OPEN", _id: { $ne: job._id } });
    const client = await one(UserModel.findOne({ _id: { $in: openJobClients }, isShowcase: { $ne: true } }).lean(), "sample client with open jobs");
    const applicants = await ProposalModel.distinct("freelancer", { isDemo: true, status: { $in: ["SUBMITTED", "SHORTLISTED"] } });
    const freelancer = await one(
      UserModel.findOne({ _id: { $in: applicants }, isShowcase: { $ne: true } }).lean(),
      "sample freelancer with open proposals",
    );

    await moderateJob(admin, { jobId: job._id.toHexString(), action: "REMOVE", reason: "Hide this sample listing" });
    await moderateReview(admin, { reviewId: review._id.toHexString(), action: "REMOVE", reason: "Hide this sample review" });
    await moderatePortfolioProject(admin, { projectId: project._id.toHexString(), action: "REMOVE", reason: "Hide this sample project" });
    const suspended = await changeUserStatus(admin, { userId: client._id.toHexString(), action: "SUSPEND", reason: "Hide this sample client" });
    const banned = await changeUserStatus(admin, { userId: freelancer._id.toHexString(), action: "BAN", reason: "Hide this sample freelancer" });
    expect(suspended.listings?.jobsPaused).toBeGreaterThan(0);
    expect(banned.listings?.proposalsWithdrawn).toBeGreaterThan(0);

    const report = await verifyDemoData();
    expect(report.checks.filter((check) => !check.passed)).toEqual([]);
    // Nothing was deleted or added: no notification for a sample account, no record recreated.
    expect(await countDemoDocuments()).toEqual(before);
    expect(await JobModel.findById(job._id).lean()).toMatchObject({ isDemo: true, demoBatchId: job.demoBatchId, moderation: { status: "REMOVED" } });
    expect((await ReviewModel.findById(review._id).lean())?.deletedAt).toBeInstanceOf(Date);
    expect((await PortfolioProjectModel.findById(project._id).lean())?.deletedAt).toBeInstanceOf(Date);
    expect(await UserModel.findById(client._id).lean()).toMatchObject({ status: "SUSPENDED", isDemo: true, deletedAt: null });
    expect(await UserModel.findById(freelancer._id).lean()).toMatchObject({ status: "BANNED", isDemo: true, deletedAt: null });
  });
});
