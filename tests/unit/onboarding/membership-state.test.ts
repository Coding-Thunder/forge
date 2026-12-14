import { describe, expect, it } from "vitest";
import { membershipStepState } from "@/lib/validation/onboarding";

describe("membershipStepState (onboarding step 9)", () => {
  it("lets members continue whatever else is true", () => {
    expect(membershipStepState({ emailVerified: true, membership: { hasAccess: true, status: "ACTIVE" } })).toBe("ACTIVE");
    // Access (for example a period that is cancelled but not over yet) wins over the stored status.
    expect(membershipStepState({ emailVerified: true, membership: { hasAccess: true, status: "CANCELLED" } })).toBe("ACTIVE");
    expect(membershipStepState({ emailVerified: false, membership: { hasAccess: true, status: "ACTIVE" } })).toBe("ACTIVE");
  });

  it("asks for a verified email before checkout", () => {
    expect(membershipStepState({ emailVerified: false, membership: { hasAccess: false, status: "NONE" } })).toBe("VERIFY_EMAIL");
    expect(membershipStepState({ emailVerified: false, membership: { hasAccess: false, status: "PENDING" } })).toBe("VERIFY_EMAIL");
  });

  it("reports a payment that is still being confirmed", () => {
    expect(membershipStepState({ emailVerified: true, membership: { hasAccess: false, status: "PENDING" } })).toBe("PENDING");
  });

  it("shows the plans otherwise", () => {
    for (const status of ["NONE", "EXPIRED", "CANCELLED", "PAST_DUE"]) {
      expect(membershipStepState({ emailVerified: true, membership: { hasAccess: false, status } })).toBe("CHOOSE_PLAN");
    }
  });
});
