import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import { REVIEW_DIRECTIONS, type ReviewDirection } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import {
  demoFields,
  registerModel,
  softDeleteFields,
  type DemoAttrs,
  type SoftDeleteAttrs,
  type TimestampAttrs,
} from "./_shared";
import { requiredRef, wholeNumber } from "./_fields";

/**
 * reviews (demo-capable, soft-deleted). Owner: F5.
 *
 * Allowed only on COMPLETED contracts and only by the two parties; one review
 * per (contract, reviewer). Ratings are whole stars 1–5. Demo reviews carry
 * the caption "Sample review" (docs/ARCHITECTURE.md §17).
 *
 * Referential policy: soft-deleted (`deletedAt`) by moderation; profile rating
 * aggregates are recomputed when a review is added or removed. `moderation`
 * records the last admin decision (remove or restore) with its reason.
 */

export interface ReviewModerationAttrs {
  reason: string;
  by: Types.ObjectId;
  at: Date;
}

export interface ReviewAttrs extends DemoAttrs, SoftDeleteAttrs, TimestampAttrs {
  contract: Types.ObjectId;
  reviewer: Types.ObjectId;
  reviewee: Types.ObjectId;
  direction: ReviewDirection;
  rating: number;
  comment: string;
  moderation?: ReviewModerationAttrs | null;
}

export type ReviewDocument = HydratedDocument<ReviewAttrs>;

const L = LIMITS.review;

const reviewSchema = new Schema<ReviewAttrs>(
  {
    contract: requiredRef("Contract"),
    reviewer: requiredRef("User"),
    reviewee: requiredRef("User"),
    direction: { type: String, enum: REVIEW_DIRECTIONS, required: true },
    rating: { type: Number, required: true, min: L.ratingMin, max: L.ratingMax, validate: wholeNumber },
    comment: { type: String, default: "", trim: true, maxlength: L.commentMax },
    moderation: {
      type: new Schema<ReviewModerationAttrs>(
        {
          reason: { type: String, required: true, trim: true, maxlength: LIMITS.job.moderationReasonMax },
          by: requiredRef("User"),
          at: { type: Date, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
    ...demoFields,
    ...softDeleteFields,
  },
  { collection: "reviews", timestamps: true },
);

reviewSchema.index({ contract: 1, reviewer: 1 }, { unique: true });
reviewSchema.index({ reviewee: 1, createdAt: -1 });

export const ReviewModel = registerModel<ReviewAttrs>("Review", reviewSchema);
