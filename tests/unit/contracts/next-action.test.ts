import { describe, expect, it } from "vitest";
import type { MilestonePaymentStatus, MilestoneStatus } from "@/lib/domain/enums";
import { nextActionFor } from "@/server/services/contracts/read";

function milestone(order: number, status: MilestoneStatus, payment: MilestonePaymentStatus = "UNPAID", title = `Part ${order + 1}`) {
  return { order, status, title, payment: { status: payment } };
}

const OFF = { reviewed: false, reviewOpen: true, paymentMode: "OFF_PLATFORM" as const };

describe("nextActionFor", () => {
  it("asks the freelancer to answer an offer", () => {
    expect(nextActionFor({ status: "PENDING_ACCEPTANCE" }, "FREELANCER", [milestone(0, "PENDING")], OFF)).toBe(
      "Accept or decline the offer",
    );
    expect(nextActionFor({ status: "PENDING_ACCEPTANCE" }, "CLIENT", [milestone(0, "PENDING")], OFF)).toBeNull();
  });

  it("guides the client through reviews, payments and completion", () => {
    expect(nextActionFor({ status: "ACTIVE" }, "CLIENT", [milestone(0, "SUBMITTED"), milestone(1, "SUBMITTED")], OFF)).toBe(
      "Review 2 submitted milestones",
    );
    expect(nextActionFor({ status: "ACTIVE" }, "CLIENT", [milestone(0, "APPROVED"), milestone(1, "PENDING")], OFF)).toBe(
      "Record 1 payment",
    );
    expect(
      nextActionFor({ status: "ACTIVE" }, "CLIENT", [milestone(0, "APPROVED")], { ...OFF, paymentMode: "RAZORPAY" }),
    ).toBe("Pay 1 approved milestone");
    expect(
      nextActionFor({ status: "ACTIVE" }, "CLIENT", [milestone(0, "APPROVED", "RECORDED_OFF_PLATFORM"), milestone(1, "CANCELLED")], OFF),
    ).toBe("Complete the contract");
  });

  it("guides the freelancer through the work", () => {
    expect(nextActionFor({ status: "ACTIVE" }, "FREELANCER", [milestone(0, "CHANGES_REQUESTED")], OFF)).toBe(
      "Make the requested changes",
    );
    expect(nextActionFor({ status: "ACTIVE" }, "FREELANCER", [milestone(0, "IN_PROGRESS", "UNPAID", "Design")], OFF)).toBe(
      'Submit "Design"',
    );
    expect(
      nextActionFor({ status: "ACTIVE" }, "FREELANCER", [milestone(0, "APPROVED", "RECORDED_OFF_PLATFORM"), milestone(1, "PENDING")], OFF),
    ).toBe("Confirm 1 payment");
    expect(nextActionFor({ status: "ACTIVE" }, "FREELANCER", [milestone(0, "APPROVED"), milestone(1, "PENDING", "UNPAID", "Build")], OFF)).toBe(
      'Start "Build"',
    );
  });

  it("asks for a review after completion, once", () => {
    expect(nextActionFor({ status: "COMPLETED" }, "FREELANCER", [milestone(0, "APPROVED", "CONFIRMED_OFF_PLATFORM")], OFF)).toBe(
      "Leave a review",
    );
    expect(
      nextActionFor({ status: "COMPLETED" }, "FREELANCER", [milestone(0, "APPROVED", "CONFIRMED_OFF_PLATFORM")], { ...OFF, reviewed: true }),
    ).toBeNull();
    expect(nextActionFor({ status: "COMPLETED" }, "CLIENT", [milestone(0, "APPROVED")], OFF)).toBe("Settle 1 approved milestone");
    expect(nextActionFor({ status: "DISPUTED" }, "CLIENT", [milestone(0, "SUBMITTED")], OFF)).toBe(
      "The FORGE team is reviewing the dispute",
    );
    expect(nextActionFor({ status: "DECLINED" }, "CLIENT", [], OFF)).toBeNull();
  });
});
