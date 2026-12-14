import { describe, expect, it } from "vitest";
import { createReviewSchema, ratingSchema, REVIEW_WINDOW_DAYS } from "@/lib/validation/reviews";
import { reviewWindowEnd } from "@/server/services/reviews/service";

const CONTRACT_ID = "64b7f0c2a1b2c3d4e5f60001";

describe("review schemas", () => {
  it("accept whole star ratings from 1 to 5, typed or picked", () => {
    expect(ratingSchema.parse("4")).toBe(4);
    expect(ratingSchema.parse(5)).toBe(5);
    for (const bad of ["", "0", "6", "4.5", "four", 0]) expect(ratingSchema.safeParse(bad).success).toBe(false);
  });

  it("make the comment optional and limit it", () => {
    expect(createReviewSchema.parse({ contractId: CONTRACT_ID, rating: "3", comment: "  " }).comment).toBeNull();
    expect(createReviewSchema.safeParse({ contractId: CONTRACT_ID, rating: "3", comment: "x".repeat(2001) }).success).toBe(false);
  });
});

describe("reviewWindowEnd", () => {
  it(`ends ${REVIEW_WINDOW_DAYS} days after reviews open`, () => {
    const opened = new Date("2026-12-01T10:00:00.000Z");
    expect(reviewWindowEnd({ reviewsEnabledAt: opened, completedAt: null })?.toISOString()).toBe("2027-01-30T10:00:00.000Z");
    expect(reviewWindowEnd({ reviewsEnabledAt: null, completedAt: opened })?.toISOString()).toBe("2027-01-30T10:00:00.000Z");
    expect(reviewWindowEnd({ reviewsEnabledAt: null, completedAt: null })).toBeNull();
  });
});
