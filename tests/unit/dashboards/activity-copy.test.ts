import { describe, expect, it } from "vitest";
import { activityCopy, type DashboardRole } from "@/components/dashboard/activity-copy";
import { SAMPLE_REVIEW } from "@/components/marketplace/sample-copy";
import { ACTIVITY_KINDS, type ActivityEventDTO, type ActivityKind } from "@/server/services/dashboards/types";

const ROLES = ["FREELANCER", "CLIENT"] as const satisfies readonly DashboardRole[];
const PAYMENT_KINDS = ["PAYMENT_PAID_ON_PLATFORM", "PAYMENT_RECORDED_OFF_PLATFORM", "PAYMENT_CONFIRMED"] as const satisfies readonly ActivityKind[];
const REVIEW_KINDS = ["REVIEW_RECEIVED", "REVIEW_GIVEN"] as const satisfies readonly ActivityKind[];
const TONES = ["neutral", "info", "success", "warning", "danger", "accent"];

function event(kind: ActivityKind, overrides: Partial<ActivityEventDTO> = {}): ActivityEventDTO {
  return {
    id: `event:${kind}`,
    kind,
    at: "2026-12-14T06:30:00.000Z",
    subject: "Brand guidelines",
    detail: null,
    counterpartyName: "Asha Rao",
    rating: null,
    href: null,
    isDemo: false,
    ...overrides,
  };
}

describe("activityCopy", () => {
  it.each(ROLES)("words every kind of event for a %s in plain sentence case", (role) => {
    for (const kind of ACTIVITY_KINDS) {
      for (const isDemo of [false, true]) {
        for (const counterpartyName of ["Asha Rao", null]) {
          const copy = activityCopy(event(kind, { isDemo, counterpartyName }), role);
          expect(copy.title, kind).toMatch(/^[A-Z][^!]*[^.!]$/);
          expect(copy.title, kind).not.toMatch(/escrow|guarantee|protect|premium|\bpro\b|\bdemo\b|simulated|verified/i);
          expect(TONES, kind).toContain(copy.tone);
        }
      }
    }
  });

  it("names the other party in the viewer's terms", () => {
    expect(activityCopy(event("OFFER_SENT"), "FREELANCER").title).toBe("Asha Rao sent you an offer");
    expect(activityCopy(event("OFFER_SENT"), "CLIENT").title).toBe("You sent an offer to Asha Rao");
    expect(activityCopy(event("PROPOSAL_SUBMITTED"), "FREELANCER").title).toBe("You sent a proposal");
    expect(activityCopy(event("PROPOSAL_SUBMITTED"), "CLIENT").title).toBe("Asha Rao sent a proposal");
    expect(activityCopy(event("PROPOSAL_REJECTED"), "FREELANCER").title).toBe("Your proposal was not selected");
    expect(activityCopy(event("MILESTONE_SUBMITTED"), "CLIENT").title).toBe("Asha Rao submitted a milestone for review");
    expect(activityCopy(event("JOB_PUBLISHED"), "CLIENT").title).toBe("You published a job");
  });

  it("falls back to the role when the other party's name is unknown", () => {
    const unnamed = { counterpartyName: null };
    expect(activityCopy(event("INVITATION_SENT", unnamed), "FREELANCER").title).toBe("Your client invited you to apply");
    expect(activityCopy(event("REVIEW_GIVEN", unnamed), "FREELANCER").title).toBe("You reviewed your client");
    expect(activityCopy(event("OFFER_ACCEPTED", unnamed), "CLIENT").title).toBe("Your freelancer accepted your offer");
    expect(activityCopy(event("PROPOSAL_SHORTLISTED", unnamed), "CLIENT").title).toBe("You shortlisted your freelancer");
  });

  it("describes the event by its job or contract, the milestone first", () => {
    expect(activityCopy(event("PROPOSAL_SUBMITTED"), "FREELANCER").description).toBe("Brand guidelines");
    expect(activityCopy(event("MILESTONE_APPROVED", { detail: "Logo concepts" }), "FREELANCER").description).toBe(
      "Logo concepts · Brand guidelines",
    );
  });

  it("states payments plainly in the real marketplace", () => {
    expect(activityCopy(event("PAYMENT_PAID_ON_PLATFORM"), "FREELANCER").title).toBe("Asha Rao paid a milestone through FORGE");
    expect(activityCopy(event("PAYMENT_RECORDED_OFF_PLATFORM"), "FREELANCER").title).toBe(
      "Asha Rao recorded a payment made outside FORGE",
    );
    expect(activityCopy(event("PAYMENT_CONFIRMED"), "CLIENT").title).toBe("Asha Rao confirmed receiving your payment");
  });

  it.each(ROLES)("never describes a sample payment as paid or earned (%s)", (role) => {
    for (const kind of PAYMENT_KINDS) {
      const copy = activityCopy(event(kind, { isDemo: true }), role);
      expect(copy.title, kind).toMatch(/^Sample payment (recorded|confirmed)$/);
      expect(copy.title, kind).not.toMatch(/paid|earn|received/i);
    }
  });

  it("gives a review's rating when there is one", () => {
    expect(activityCopy(event("REVIEW_RECEIVED", { rating: 5 }), "FREELANCER").title).toBe("Asha Rao left you a 5-star review");
    expect(activityCopy(event("REVIEW_RECEIVED", { rating: null }), "CLIENT").title).toBe("Asha Rao left you a review");
  });

  it.each(ROLES)("labels only sample reviews as sample reviews (%s)", (role) => {
    for (const kind of ACTIVITY_KINDS) {
      const real = activityCopy(event(kind), role);
      const demo = activityCopy(event(kind, { isDemo: true }), role);
      expect(real.note, kind).toBeNull();
      expect(demo.note, kind).toBe((REVIEW_KINDS as readonly ActivityKind[]).includes(kind) ? SAMPLE_REVIEW : null);
    }
  });
});
