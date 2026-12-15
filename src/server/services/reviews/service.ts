import "server-only";
import type { ClientSession, Types } from "mongoose";
import { formatDate } from "@/lib/format";
import { REVIEW_WINDOW_DAYS, type CreateReviewValues } from "@/lib/validation/reviews";
import { can } from "@/server/auth/rbac";
import type { Actor } from "@/server/auth/viewer";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError } from "@/server/errors";
import { logger } from "@/server/logger";
import { ClientProfileModel } from "@/server/models/client-profile";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { ReviewModel } from "@/server/models/review";
import { notify } from "@/server/notifications";
import { assertNotSampleAccount } from "@/server/security/demo-guard";
import { contractPathFor, loadContractForActor, type LeanContract } from "@/server/services/contracts/shared";

/**
 * Reviews (F5, docs/ARCHITECTURE.md §8 reviews). After a contract is
 * completed, each party may review the other once, within
 * `REVIEW_WINDOW_DAYS` days. The reviewee's rating (freelancer profile for a
 * client's review, client profile for a freelancer's) is updated in the same
 * transaction with a single pipeline update, so concurrent reviews never
 * lose a count.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
export const ALREADY_REVIEWED_MESSAGE = "You have already reviewed this contract.";

/** When the parties can no longer review a completed contract (null when reviews never opened). */
export function reviewWindowEnd(contract: Pick<LeanContract, "reviewsEnabledAt" | "completedAt">): Date | null {
  const openedAt = contract.reviewsEnabledAt ?? contract.completedAt ?? null;
  return openedAt ? new Date(openedAt.getTime() + REVIEW_WINDOW_DAYS * DAY_MS) : null;
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

/**
 * New average and count from the stored ones, computed by the server inside
 * one update (the `$set` stage reads the values before the update).
 */
function ratingPipeline(rating: number) {
  const count = { $ifNull: ["$ratingCount", 0] };
  const average = { $ifNull: ["$ratingAvg", 0] };
  return [
    {
      $set: {
        ratingAvg: { $divide: [{ $add: [{ $multiply: [average, count] }, rating] }, { $add: [count, 1] }] },
        ratingCount: { $add: [count, 1] },
      },
    },
  ];
}

async function applyRating(
  direction: "CLIENT_TO_FREELANCER" | "FREELANCER_TO_CLIENT",
  reviewee: Types.ObjectId,
  rating: number,
  session: ClientSession | null,
): Promise<void> {
  const options = { session: session ?? undefined, updatePipeline: true };
  const result =
    direction === "CLIENT_TO_FREELANCER"
      ? await FreelancerProfileModel.updateOne({ user: reviewee }, ratingPipeline(rating), options)
      : await ClientProfileModel.updateOne({ user: reviewee }, ratingPipeline(rating), options);
  if (result.matchedCount === 0) {
    logger.warn("reviews.profile_missing", { direction, reviewee: reviewee.toHexString() });
  }
}

export async function createReview(actor: Actor, input: CreateReviewValues): Promise<{ reviewId: string; contractId: string }> {
  if (!can(actor.role, "review.create")) throw new ForbiddenError("Only the parties of a contract can review it.");
  const { contract, party } = await loadContractForActor(actor, input.contractId);
  if (input.comment) assertNotSampleAccount(actor, "reviewComment");
  if (contract.status !== "COMPLETED") throw new ConflictError("You can leave a review once the contract is completed.");
  const windowEnd = reviewWindowEnd(contract);
  if (!windowEnd) throw new ConflictError("Reviews are not open for this contract.");
  if (Date.now() > windowEnd.getTime()) {
    throw new ConflictError(`The review period for this contract ended on ${formatDate(windowEnd)}.`);
  }
  const reviewer = party === "CLIENT" ? contract.client : contract.freelancer;
  const reviewee = party === "CLIENT" ? contract.freelancer : contract.client;
  const direction = party === "CLIENT" ? "CLIENT_TO_FREELANCER" : "FREELANCER_TO_CLIENT";
  if (await ReviewModel.exists({ contract: contract._id, reviewer })) throw new ConflictError(ALREADY_REVIEWED_MESSAGE);

  try {
    const reviewId = await withTransaction(async (session) => {
      const [review] = await ReviewModel.create(
        [
          {
            contract: contract._id,
            reviewer,
            reviewee,
            direction,
            rating: input.rating,
            comment: input.comment ?? "",
            isDemo: Boolean(contract.isDemo),
          },
        ],
        { session: session ?? undefined },
      );
      if (!review) throw new ConflictError(ALREADY_REVIEWED_MESSAGE);
      await applyRating(direction, reviewee, input.rating, session);
      await notify({
        userId: reviewee.toHexString(),
        type: "REVIEW_RECEIVED",
        title: "New review",
        body: `${actor.fullName} left you a ${input.rating}-star review for "${contract.title}".`,
        link: contractPathFor(party === "CLIENT" ? "FREELANCER" : "CLIENT", contract._id.toHexString()),
        data: { contractId: contract._id.toHexString(), reviewId: review._id.toHexString() },
        email: { subject: `New review: ${contract.title}`, category: "CONTRACTS" },
        session,
      });
      return review._id.toHexString();
    });
    return { reviewId, contractId: contract._id.toHexString() };
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new ConflictError(ALREADY_REVIEWED_MESSAGE);
    throw error;
  }
}
