import { z } from "zod";
import { LIMITS } from "@/lib/domain/limits";
import { objectIdSchema, optionalTrimmedString } from "@/lib/validation/common";

/**
 * Review schemas (F5): after a contract is completed, each party may review
 * the other once. Isomorphic.
 */

const R = LIMITS.review;

export const RATING_MIN = R.ratingMin;
export const RATING_MAX = R.ratingMax;
export const REVIEW_COMMENT_MAX = R.commentMax;
/** Days after completion during which the parties can leave their reviews. */
export const REVIEW_WINDOW_DAYS = 60;

/** A star rating sent as a number or picked in a radio group ("4"). */
export const ratingSchema = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const text = typeof value === "number" ? String(value) : value.trim();
  const rating = Number(text);
  if (text === "" || !Number.isInteger(rating) || rating < RATING_MIN || rating > RATING_MAX) {
    ctx.addIssue({ code: "custom", message: `Choose a rating from ${RATING_MIN} to ${RATING_MAX} stars.` });
    return z.NEVER;
  }
  return rating;
});

export const createReviewSchema = z.object({
  contractId: objectIdSchema,
  rating: ratingSchema,
  comment: optionalTrimmedString(REVIEW_COMMENT_MAX),
});
export type CreateReviewInput = z.input<typeof createReviewSchema>;
export type CreateReviewValues = z.output<typeof createReviewSchema>;
