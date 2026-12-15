import "server-only";
import type { ClientSession, Types } from "mongoose";
import type { ReviewDirection } from "@/lib/domain/enums";
import type { ReviewModerationAction } from "@/lib/validation/admin";
import { recordAudit } from "@/server/audit";
import { can } from "@/server/auth/rbac";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toObjectId } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { ClientProfileModel } from "@/server/models/client-profile";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { ReviewModel, type ReviewAttrs } from "@/server/models/review";
import { notify } from "@/server/notifications";
import { assertCanModerate } from "@/server/security/demo-guard";
import {
  assertAdminPermission,
  excerpt,
  loadUserRefs,
  userRefOrMissing,
  type AdminUserRefDTO,
  type AdminViewer,
} from "./shared";

/**
 * Review moderation (F8, admin.reports.manage): an admin removes a review
 * with a reason, or restores it, from a report or from the member's admin
 * page. Removal soft-deletes the review (`deletedAt`), so profiles and
 * contract pages stop showing it; the reviewee's rating is recomputed from
 * the reviews still shown; the reviewer is told; both moves are audited.
 *
 * Real staff moderate sample reviews too (§17, `assertCanModerate`): the
 * seeded document is changed in place, never deleted, so an insert-only seed
 * run never brings a removed sample back, and sample reviewers are never
 * notified.
 */

type LeanReview = LeanDocument<ReviewAttrs>;

export interface ModerateReviewResult {
  reviewId: string;
  contractId: string;
  reviewerId: string;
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
  const isDemo = Boolean(review.isDemo);
  assertCanModerate(actor, { isDemo });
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
      metadata: { reason, rating: review.rating, reviewee: review.reviewee.toHexString(), contract: contractId, targetIsDemo: isDemo },
      session,
    });
    // Sample reviewers are not notified (§17): the notice would be a sample record outside any seeded batch.
    if (isDemo) return;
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

  return { reviewId, contractId, reviewerId, revieweeId: review.reviewee.toHexString(), removed: removing };
}

// A member's reviews on their admin page ---------------------------------------------------

/** Most reviews each list on the admin user page shows (newest first). */
export const ADMIN_USER_REVIEWS_LIMIT = 20;

export interface AdminReviewDTO {
  id: string;
  rating: number;
  excerpt: string | null;
  reviewer: AdminUserRefDTO | null;
  reviewee: AdminUserRefDTO | null;
  createdAt: string;
  /** Removed by the FORGE team (hidden everywhere; can be restored). */
  removed: boolean;
  /** The reason given with the last removal or restore. */
  moderationReason: string | null;
  isDemo: boolean;
}

export interface AdminReviewListDTO {
  items: AdminReviewDTO[];
  /** Every review in the list, including those past the limit. */
  total: number;
}

export interface AdminUserReviewsDTO {
  received: AdminReviewListDTO;
  given: AdminReviewListDTO;
}

/**
 * The reviews a member received and the ones they wrote, newest first and
 * removed ones included, so staff can remove or restore any of them
 * (admin.reports.manage). This is the way to reach a sample review in
 * production, where the demo data tools are off.
 */
export async function listAdminUserReviews(viewer: AdminViewer, userId: string): Promise<AdminUserReviewsDTO> {
  assertAdminPermission(viewer, "admin.reports.manage");
  if (!isObjectIdString(userId)) throw new NotFoundError("User not found.");
  await connectDB();
  const user = toObjectId(userId);
  const newest = (filter: { reviewee: Types.ObjectId } | { reviewer: Types.ObjectId }) =>
    ReviewModel.find(filter).sort({ createdAt: -1, _id: -1 }).limit(ADMIN_USER_REVIEWS_LIMIT).lean<LeanReview[]>();
  const [received, receivedTotal, given, givenTotal] = await Promise.all([
    newest({ reviewee: user }),
    ReviewModel.countDocuments({ reviewee: user }),
    newest({ reviewer: user }),
    ReviewModel.countDocuments({ reviewer: user }),
  ]);
  const refs = await loadUserRefs([...received, ...given].flatMap((review) => [review.reviewer, review.reviewee]));
  const toDTO = (review: LeanReview): AdminReviewDTO => ({
    id: review._id.toHexString(),
    rating: review.rating,
    excerpt: excerpt(review.comment),
    reviewer: userRefOrMissing(refs, review.reviewer),
    reviewee: userRefOrMissing(refs, review.reviewee),
    createdAt: toIso(review.createdAt),
    removed: Boolean(review.deletedAt),
    moderationReason: review.moderation?.reason ?? null,
    isDemo: Boolean(review.isDemo),
  });
  return {
    received: { items: received.map(toDTO), total: receivedTotal },
    given: { items: given.map(toDTO), total: givenTotal },
  };
}
