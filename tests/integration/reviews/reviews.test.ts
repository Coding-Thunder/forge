import { describe, expect, it, vi } from "vitest";
import { createReviewSchema } from "@/lib/validation/reviews";
import { toObjectId } from "@/server/db/dto";
import { ConflictError, DemoRestrictedError, ForbiddenError, NotFoundError } from "@/server/errors";
import { ClientProfileModel } from "@/server/models/client-profile";
import { ContractModel } from "@/server/models/contract";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { ReviewModel } from "@/server/models/review";
import { createReview, reviewWindowEnd } from "@/server/services/reviews/service";
import { actorFromUser, createAdminUser, createContract, createJob, createProposal, daysFromNow } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { activeSetup, clientMember, freelancerMember, notificationsOf, type Member } from "../contracts/helpers";

vi.mock("@/server/services/messaging/service", () => ({
  ensureConversation: vi.fn(async () => ({ conversationId: "64b7f0c2a1b2c3d4e5f60799" })),
  postSystemMessage: vi.fn(async () => undefined),
}));

setupTestDatabase();

/** A COMPLETED contract between `client` and `freelancer` (completed `daysAgo` days ago). */
async function completedContract(client: Member, freelancer: Member, options: { daysAgo?: number; isDemo?: boolean } = {}) {
  const job = await createJob({ client: client.user._id, isDemo: options.isDemo ?? false });
  const proposal = await createProposal({
    job: job._id,
    freelancer: freelancer.user._id,
    status: "ACCEPTED",
    isDemo: options.isDemo ?? false,
  });
  const completedAt = daysFromNow(-(options.daysAgo ?? 1));
  const contract = await createContract({
    proposal: proposal._id,
    status: "COMPLETED",
    completedAt,
    reviewsEnabledAt: completedAt,
    isDemo: options.isDemo ?? false,
  });
  return contract._id.toHexString();
}

describe("createReview", () => {
  it("lets each party review the other once and updates the reviewee's rating", async () => {
    const client = await clientMember();
    const freelancer = await freelancerMember({}, { ratingAvg: 4, ratingCount: 3 });
    const contractId = await completedContract(client, freelancer);

    await createReview(client.actor, createReviewSchema.parse({ contractId, rating: "5", comment: "Excellent work." }));
    const profile = await FreelancerProfileModel.findOne({ user: freelancer.user._id }).orFail().lean();
    expect(profile.ratingCount).toBe(4);
    expect(profile.ratingAvg).toBeCloseTo(4.25, 10);
    expect(await notificationsOf(freelancer.user._id, "REVIEW_RECEIVED")).toHaveLength(1);

    expect(await catchError(createReview(client.actor, { contractId, rating: 1, comment: null }))).toBeInstanceOf(ConflictError);
    expect((await FreelancerProfileModel.findOne({ user: freelancer.user._id }).orFail().lean()).ratingCount).toBe(4);

    await createReview(freelancer.actor, { contractId, rating: 2, comment: "Slow to reply." });
    const clientProfile = await ClientProfileModel.findOne({ user: client.user._id }).orFail().lean();
    expect(clientProfile).toMatchObject({ ratingAvg: 2, ratingCount: 1 });
    const stored = await ReviewModel.find({ contract: contractId }).lean();
    expect(stored).toHaveLength(2);
  });

  it("keeps the rating right when many reviews land at once", async () => {
    const freelancer = await freelancerMember();
    const clients = await Promise.all(Array.from({ length: 6 }, () => clientMember()));
    const contracts: string[] = [];
    for (const client of clients) contracts.push(await completedContract(client, freelancer));
    const ratings = [5, 4, 3, 5, 2, 4];
    await Promise.all(clients.map((client, index) => createReview(client.actor, { contractId: contracts[index] ?? "", rating: ratings[index] ?? 5, comment: null })));
    const profile = await FreelancerProfileModel.findOne({ user: freelancer.user._id }).orFail().lean();
    expect(profile.ratingCount).toBe(6);
    expect(profile.ratingAvg).toBeCloseTo(ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length, 10);
  });

  it("refuses a second review sent at the same moment", async () => {
    const client = await clientMember();
    const freelancer = await freelancerMember();
    const contractId = await completedContract(client, freelancer);
    const results = await Promise.allSettled([
      createReview(client.actor, { contractId, rating: 5, comment: null }),
      createReview(client.actor, { contractId, rating: 1, comment: null }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    expect(rejected?.status === "rejected" ? rejected.reason : null).toBeInstanceOf(ConflictError);
    expect((await FreelancerProfileModel.findOne({ user: freelancer.user._id }).orFail().lean()).ratingCount).toBe(1);
  });

  it("is only for the parties", async () => {
    const client = await clientMember();
    const freelancer = await freelancerMember();
    const contractId = await completedContract(client, freelancer);
    const outsider = await clientMember();
    expect(await catchError(createReview(outsider.actor, { contractId, rating: 5, comment: null }))).toBeInstanceOf(NotFoundError);
    const admin = actorFromUser(await createAdminUser());
    expect(await catchError(createReview(admin, { contractId, rating: 5, comment: null }))).toBeInstanceOf(ForbiddenError);
    expect(await ReviewModel.countDocuments()).toBe(0);
  });

  it("is only for completed contracts", async () => {
    const setup = await activeSetup();
    expect(await catchError(createReview(setup.client.actor, { contractId: setup.contractId, rating: 5, comment: null }))).toBeInstanceOf(
      ConflictError,
    );
  });

  it(`closes ${60} days after completion`, async () => {
    const client = await clientMember();
    const freelancer = await freelancerMember();
    const late = await completedContract(client, freelancer, { daysAgo: 61 });
    const error = await catchError(createReview(client.actor, { contractId: late, rating: 5, comment: null }));
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).message).toMatch(/review period/);

    const inTime = await completedContract(client, freelancer, { daysAgo: 59 });
    await createReview(client.actor, { contractId: inTime, rating: 5, comment: null });
    const contract = await ContractModel.findById(toObjectId(inTime)).orFail().lean();
    expect(reviewWindowEnd(contract)?.getTime()).toBe((contract.reviewsEnabledAt?.getTime() ?? 0) + 60 * 24 * 60 * 60 * 1000);
  });

  it("works in the demo realm and keeps realms apart", async () => {
    const client = await clientMember({ isDemo: true });
    const freelancer = await freelancerMember({ isDemo: true });
    const contractId = await completedContract(client, freelancer, { isDemo: true });
    expect(await catchError(createReview({ ...client.actor, isDemo: false }, { contractId, rating: 5, comment: null }))).toBeInstanceOf(
      DemoRestrictedError,
    );
    // Every visitor shares the sample accounts, so their reviews carry a rating only.
    expect(await catchError(createReview(client.actor, { contractId, rating: 5, comment: "Sample feedback." }))).toBeInstanceOf(DemoRestrictedError);
    const { reviewId } = await createReview(client.actor, { contractId, rating: 5, comment: null });
    expect(await ReviewModel.findById(reviewId).orFail().lean()).toMatchObject({ isDemo: true, comment: "" });
  });
});
