import "server-only";
import type { ClientSession, Types } from "mongoose";
import type { ReviewDirection } from "@/lib/domain/enums";
import type { ReviewModerationAction } from "@/lib/validation/admin";
import { recordAudit } from "@/server/audit";
import { can } from "@/server/auth/rbac";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toObjectId } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { ClientProfileModel } from "@/server/models/client-profile";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { ReviewModel } from "@/server/models/review";
import { notify } from "@/server/notifications";
import { assertSameDataRealm } from "@/server/security/demo-guard";

/**
 * Review moderation (F8, admin.reports.manage): an admin removes a reported
 * review with a reason, or restores it. Removal soft-deletes the review
 * (`deletedAt`), so profiles and contract pages stop showing it; the
 * reviewee's rating is recomputed from the reviews still shown; the reviewer
 * is told; both moves are audited. Demo reviews are refused like other demo
 * records (§17).
 */

export interface ModerateReviewResult {
  reviewId: string;
  contractId: string;
  revieweeId: string;
  removed: boolean;
}

const ALREADY_REMOVED = "This review was already removed.";
const NOT_REMOVED = "This review is not removed.";

/** Recomputes the reviewee's rating from the reviews that are still shown. */
async function recomputeRating(direction: ReviewDirection, reviewee: Types.ObjectId, session: ClientSession | null): Promise<void> {
  const [totals] = await ReviewModel.aggregate<{ average: number; count: number }>([
    { $match: { reviewee, direction, deletedAt: null } },
    { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
  ]).session(session);
  const update = { $set: { ratingAvg: totals?.average ?? 0, ratingCount: totals?.count ?? 0 } };
  const options = { session: session ?? undefined };
  if (direction === "CLIENT_TO_FREELANCER") await FreelancerProfileModel.updateOne({ user: reviewee }, update, options);
  else await ClientProfileModel.updateOne({ user: reviewee }, update, options);
}

export async function moderateReview(
  actor: Actor,
  input: { reviewId: string; action: ReviewModerationAction; reason: string },
): Promise<ModerateReviewResult> {
  if (!can(actor.role, "admin.reports.manage")) throw new ForbiddenError();
  if (!isObjectIdString(input.reviewId)) throw new NotFoundError("Review not found.");
  await connectDB();
  const review = await ReviewModel.findById(toObjectId(input.reviewId)).lean();
  if (!review) throw new NotFoundError("Review not found.");
  assertSameDataRealm(actor, { isDemo: Boolean(review.isDemo) });
  const removing = input.action === "REMOVE";
  if (removing && review.deletedAt) throw new ConflictError(ALREADY_REMOVED);
  if (!removing && !review.deletedAt) throw new ConflictError(NOT_REMOVED);
  const reason = input.reason.trim();
  const reviewId = review._id.toHexString();
  const reviewerId = review.reviewer.toHexString();
  const contractId = review.contract.toHexString();
  const reviewerParty = review.direction === "CLIENT_TO_FREELANCER" ? "/client/contracts" : "/dashboard/projects";

  await withTransaction(async (session) => {
    const now = new Date();
    const updated = await ReviewModel.findOneAndUpdate(
      { _id: review._id, deletedAt: removing ? null : { $ne: null } },
      { $set: { deletedAt: removing ? now : null, moderation: { reason, by: toObjectId(actor.id), at: now } } },
      { returnDocument: "after", session },
    ).lean();
    if (!updated) throw new ConflictError(removing ? ALREADY_REMOVED : NOT_REMOVED);
    await recomputeRating(review.direction, review.reviewee, session);
    await recordAudit({
      actor,
      action: removing ? "review.removed" : "review.restored",
      targetType: "review",
      targetId: reviewId,
      targetUserId: reviewerId,
      metadata: { reason, rating: review.rating, reviewee: review.reviewee.toHexString(), contract: contractId },
      session,
    });
    await notify({
      userId: reviewerId,
      type: "SYSTEM",
      title: removing ? "Your review was removed" : "Your review is visible again",
      body: removing
        ? `The FORGE team removed a review you left. It no longer appears on profiles or the contract. Reason: ${reason}`
        : "The FORGE team restored a review you left. It appears on profiles and the contract again.",
      link: `${reviewerParty}/${contractId}`,
      email: { subject: removing ? "Your review was removed" : "Your review is visible again", category: "ACCOUNT" },
      session,
    });
  });

  return { reviewId, contractId, revieweeId: review.reviewee.toHexString(), removed: removing };
}
