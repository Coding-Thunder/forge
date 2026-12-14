import { describe, expect, it } from "vitest";
import { addDisputeEvidenceSchema, openDisputeSchema, resolveDisputeSchema } from "@/lib/validation/disputes";
import { createReportSchema } from "@/lib/validation/reports";

const ID = "64b7f0c2a1b2c3d4e5f60001";
const DESCRIPTION = "The second milestone is two weeks late and there is no update.";

describe("dispute schemas", () => {
  it("open a dispute with an optional milestone and evidence", () => {
    const parsed = openDisputeSchema.parse({ contractId: ID, milestoneId: "", reason: "QUALITY", description: DESCRIPTION });
    expect(parsed).toMatchObject({ milestoneId: null, evidence: [] });
    expect(openDisputeSchema.safeParse({ contractId: ID, reason: "QUALITY", description: "Too short." }).success).toBe(false);
    expect(openDisputeSchema.safeParse({ contractId: ID, reason: "ANGRY", description: DESCRIPTION }).success).toBe(false);
    const files = Array.from({ length: 11 }, (_, index) => `64b7f0c2a1b2c3d4e5f600${String(index).padStart(2, "0")}`);
    expect(openDisputeSchema.safeParse({ contractId: ID, reason: "QUALITY", description: DESCRIPTION, evidence: files }).success).toBe(false);
  });

  it("need at least one evidence file to add", () => {
    expect(addDisputeEvidenceSchema.safeParse({ disputeId: ID, evidence: [] }).success).toBe(false);
    expect(addDisputeEvidenceSchema.parse({ disputeId: ID, evidence: [ID, ID] }).evidence).toEqual([ID]);
  });

  it("resolve with a known outcome and a note", () => {
    expect(resolveDisputeSchema.safeParse({ disputeId: ID, outcome: "REFUND", note: "Refund the client in full." }).success).toBe(false);
    expect(resolveDisputeSchema.safeParse({ disputeId: ID, outcome: "RESUME_CONTRACT", note: "OK" }).success).toBe(false);
    expect(resolveDisputeSchema.parse({ disputeId: ID, outcome: "CANCEL_CONTRACT", note: "The work was not delivered." }).outcome).toBe(
      "CANCEL_CONTRACT",
    );
  });
});

describe("report schema", () => {
  it("needs a known target and reason; details are optional", () => {
    expect(createReportSchema.parse({ targetType: "JOB", targetId: ID, reason: "SPAM", details: "" }).details).toBeNull();
    expect(createReportSchema.safeParse({ targetType: "COMPANY", targetId: ID, reason: "SPAM" }).success).toBe(false);
    expect(createReportSchema.safeParse({ targetType: "JOB", targetId: ID, reason: "BORING" }).success).toBe(false);
    expect(createReportSchema.safeParse({ targetType: "JOB", targetId: "x".repeat(65), reason: "SPAM" }).success).toBe(false);
    expect(createReportSchema.safeParse({ targetType: "JOB", targetId: ID, reason: "SPAM", details: "x".repeat(2001) }).success).toBe(false);
  });
});
