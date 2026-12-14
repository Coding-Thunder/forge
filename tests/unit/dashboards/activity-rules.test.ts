import { describe, expect, it } from "vitest";
import { ACTIVITY_LIMIT, contractChangeKind, mergeActivity, proposalChangeKind } from "@/server/services/dashboards/activity";
import { toFreelancerEarnings } from "@/server/services/dashboards/freelancer";
import { sameSitePath } from "@/server/services/dashboards/sections";
import type { ActivityEventDTO } from "@/server/services/dashboards/types";

describe("proposalChangeKind", () => {
  it("treats a first submission and a new application after withdrawing as a proposal sent", () => {
    expect(proposalChangeKind("SUBMITTED", null)).toBe("PROPOSAL_SUBMITTED");
    expect(proposalChangeKind("SUBMITTED", "WITHDRAWN")).toBe("PROPOSAL_SUBMITTED");
  });

  it("ignores a proposal the client takes off the shortlist", () => {
    expect(proposalChangeKind("SUBMITTED", "SHORTLISTED")).toBeNull();
  });

  it("ignores the return to the shortlist when an offer is declined or withdrawn", () => {
    expect(proposalChangeKind("SHORTLISTED", "SUBMITTED")).toBe("PROPOSAL_SHORTLISTED");
    expect(proposalChangeKind("SHORTLISTED", "ACCEPTED")).toBeNull();
  });

  it("leaves acceptance to the contract's offer events", () => {
    expect(proposalChangeKind("ACCEPTED", "SHORTLISTED")).toBeNull();
  });

  it("reports proposals not selected and withdrawn", () => {
    expect(proposalChangeKind("REJECTED", "SUBMITTED")).toBe("PROPOSAL_REJECTED");
    expect(proposalChangeKind("REJECTED", "SHORTLISTED")).toBe("PROPOSAL_REJECTED");
    expect(proposalChangeKind("WITHDRAWN", "SUBMITTED")).toBe("PROPOSAL_WITHDRAWN");
  });
});

describe("contractChangeKind", () => {
  it.each([
    ["PENDING_ACCEPTANCE", null, "OFFER_SENT"],
    ["ACTIVE", "PENDING_ACCEPTANCE", "OFFER_ACCEPTED"],
    ["ACTIVE", "DISPUTED", "CONTRACT_RESUMED"],
    ["DECLINED", "PENDING_ACCEPTANCE", "OFFER_DECLINED"],
    ["CANCELLED", "PENDING_ACCEPTANCE", "OFFER_WITHDRAWN"],
    ["CANCELLED", "ACTIVE", "CONTRACT_CANCELLED"],
    ["CANCELLED", "DISPUTED", "CONTRACT_CANCELLED"],
    ["COMPLETED", "ACTIVE", "CONTRACT_COMPLETED"],
    ["COMPLETED", "DISPUTED", "CONTRACT_COMPLETED"],
    ["DISPUTED", "ACTIVE", "DISPUTE_OPENED"],
  ] as const)("%s after %s is %s", (status, previous, kind) => {
    expect(contractChangeKind(status, previous)).toBe(kind);
  });
});

describe("mergeActivity", () => {
  function event(id: string, at: string): ActivityEventDTO {
    return {
      id,
      kind: "PROPOSAL_SUBMITTED",
      at,
      subject: "Brand guidelines",
      detail: null,
      counterpartyName: null,
      rating: null,
      href: null,
      isDemo: false,
    };
  }

  it("orders events from every source newest first", () => {
    const merged = mergeActivity([
      [event("proposal:a:0", "2026-12-10T06:00:00.000Z"), event("proposal:b:0", "2026-12-01T06:00:00.000Z")],
      [event("review:c", "2026-12-12T06:00:00.000Z")],
      [],
      [event("contract:d:1", "2026-12-05T06:00:00.000Z")],
    ]);
    expect(merged.map((item) => item.id)).toEqual(["review:c", "proposal:a:0", "contract:d:1", "proposal:b:0"]);
  });

  it("orders events at the same moment by id, so the feed is stable", () => {
    const at = "2026-12-10T06:00:00.000Z";
    const merged = mergeActivity([[event("milestone:z:approved", at)], [event("contract:y:2", at), event("job:x", at)]]);
    expect(merged.map((item) => item.id)).toEqual(["contract:y:2", "job:x", "milestone:z:approved"]);
  });

  it(`keeps the ${ACTIVITY_LIMIT} most recent events`, () => {
    const events = Array.from({ length: 12 }, (_, index) =>
      event(`job:${String(index).padStart(2, "0")}`, new Date(Date.UTC(2026, 11, index + 1)).toISOString()),
    );
    const merged = mergeActivity([events.slice(0, 6), events.slice(6)]);
    expect(merged).toHaveLength(ACTIVITY_LIMIT);
    expect(merged[0]?.id).toBe("job:11");
    expect(merged.at(-1)?.id).toBe("job:04");
    expect(mergeActivity([events], 3).map((item) => item.id)).toEqual(["job:11", "job:10", "job:09"]);
  });
});

describe("toFreelancerEarnings", () => {
  it("keeps money paid through FORGE and money recorded outside it apart, and adds up only pending money", () => {
    const earnings = toFreelancerEarnings({
      paidOnPlatform: 300_000,
      confirmedOffPlatform: 100_000,
      awaitingConfirmation: 50_000,
      approvedUnpaid: 200_000,
      inReview: 75_000,
      isDemo: false,
    });
    expect(earnings).toEqual({
      paidOnPlatform: 300_000,
      recordedOffPlatform: 100_000,
      pendingPayments: 250_000,
      approvedUnpaid: 200_000,
      awaitingConfirmation: 50_000,
      isDemo: false,
    });
    expect(Object.values(earnings)).not.toContain(400_000);
  });
});

describe("sameSitePath", () => {
  it("keeps same-site paths", () => {
    expect(sameSitePath("/dashboard/projects/abc")).toBe("/dashboard/projects/abc");
    expect(sameSitePath(" /client/jobs/abc?tab=applicants ")).toBe("/client/jobs/abc?tab=applicants");
  });

  it.each([
    null,
    undefined,
    "",
    "https://example.com/dashboard",
    "//example.com/dashboard",
    "/\\example.com",
    "javascript:alert(1)",
    "dashboard/projects",
    "/dashboard\nSet-Cookie: a=b",
    "/dashboard\u0000",
  ])("drops %j", (link) => {
    expect(sameSitePath(link)).toBeNull();
  });
});
