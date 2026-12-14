import { describe, expect, it } from "vitest";
import { cancelContractSchema, createContractSchema, declineOfferSchema, milestoneTotal } from "@/lib/validation/contracts";
import {
  addMilestoneSchema,
  dateInputSchema,
  optionalDateInputSchema,
  submissionLinksSchema,
  submitMilestoneSchema,
} from "@/lib/validation/milestones";

const PROPOSAL_ID = "64b7f0c2a1b2c3d4e5f60001";
const TERMS = "Deliver the agreed scope in two milestones. Each milestone is reviewed within three working days.";

function form(overrides: Record<string, unknown> = {}) {
  return {
    proposalId: PROPOSAL_ID,
    title: "Marketing site rebuild",
    terms: TERMS,
    type: "FIXED",
    amount: "30,000",
    startDate: "2026-12-15",
    deadline: "2027-01-31",
    milestones: [
      { title: "Design", amount: "12000.50", dueDate: "2026-12-31" },
      { title: "Build", amount: "17999.50", dueDate: "" },
    ],
    ...overrides,
  };
}

function issuePaths(result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.path.map(String).join("."));
}

describe("createContractSchema", () => {
  it("turns rupees into paise and dates into midnight India time", () => {
    const parsed = createContractSchema.parse(form());
    expect(parsed.amount).toBe(3_000_000);
    expect(parsed.milestones.map((milestone) => milestone.amount)).toEqual([1_200_050, 1_799_950]);
    expect(parsed.startDate.toISOString()).toBe("2026-12-14T18:30:00.000Z");
    expect(parsed.milestones[1]?.dueDate).toBeNull();
    expect(milestoneTotal(parsed.milestones)).toBe(parsed.amount);
  });

  it("requires fixed-price milestones to add up to the amount, to the paisa", () => {
    const result = createContractSchema.safeParse(form({ amount: "30000.01" }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toEqual(["milestones"]);
  });

  it("lets hourly billing periods differ from the hourly rate", () => {
    const result = createContractSchema.safeParse(form({ type: "HOURLY", amount: "1200" }));
    expect(result.success).toBe(true);
  });

  it("checks the dates", () => {
    const deadline = createContractSchema.safeParse(form({ deadline: "2026-12-01" }));
    expect(issuePaths(deadline)).toContain("deadline");
    const due = createContractSchema.safeParse(
      form({
        milestones: [
          { title: "Design", amount: "12000", dueDate: "2026-12-01" },
          { title: "Build", amount: "18000", dueDate: "2027-02-15" },
        ],
      }),
    );
    expect(issuePaths(due)).toEqual(["milestones.0.dueDate", "milestones.1.dueDate"]);
    expect(createContractSchema.safeParse(form({ startDate: "" })).success).toBe(false);
    expect(createContractSchema.safeParse(form({ startDate: "15/12/2026" })).success).toBe(false);
  });

  it("needs terms of at least 50 characters and 1 to 20 milestones", () => {
    expect(issuePaths(createContractSchema.safeParse(form({ terms: "Too short." })))).toContain("terms");
    expect(issuePaths(createContractSchema.safeParse(form({ milestones: [] })))).toContain("milestones");
    const many = Array.from({ length: 21 }, (_, index) => ({ title: `Part ${index}`, amount: "100" }));
    expect(issuePaths(createContractSchema.safeParse(form({ amount: "2100", milestones: many })))).toContain("milestones");
  });

  it("refuses negative, fractional-paise and oversized amounts", () => {
    expect(createContractSchema.safeParse(form({ amount: "-30000" })).success).toBe(false);
    expect(createContractSchema.safeParse(form({ amount: "30000.001" })).success).toBe(false);
    expect(createContractSchema.safeParse(form({ amount: "100000001" })).success).toBe(false);
  });

  it("reports field errors without failing when several fields are invalid at once", () => {
    const result = createContractSchema.safeParse(
      form({ amount: "abc", startDate: "soon", deadline: "later", milestones: [{ title: "", amount: "x", dueDate: "?" }] }),
    );
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toEqual(
      expect.arrayContaining(["amount", "startDate", "deadline", "milestones.0.title", "milestones.0.amount", "milestones.0.dueDate"]),
    );
  });
});

describe("offer and cancellation reasons", () => {
  it("are required and limited", () => {
    expect(declineOfferSchema.safeParse({ contractId: PROPOSAL_ID, reason: "" }).success).toBe(false);
    expect(declineOfferSchema.safeParse({ contractId: PROPOSAL_ID, reason: "x".repeat(501) }).success).toBe(false);
    expect(cancelContractSchema.safeParse({ contractId: PROPOSAL_ID, reason: "Too short" }).success).toBe(false);
    expect(cancelContractSchema.parse({ contractId: PROPOSAL_ID, reason: "  The budget was cut.  " }).reason).toBe("The budget was cut.");
  });
});

describe("milestone schemas", () => {
  it("parse links typed one per line", () => {
    expect(submissionLinksSchema.parse("https://a.example.com\n\n https://b.example.com \nhttps://a.example.com")).toEqual([
      "https://a.example.com",
      "https://b.example.com",
    ]);
    expect(submissionLinksSchema.parse(undefined)).toEqual([]);
    const bad = submissionLinksSchema.safeParse("https://ok.example.com\nnot a link");
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.message).toBe("Link 2 is not a full link starting with https://");
    const tooMany = Array.from({ length: 11 }, (_, index) => `https://site${index}.example.com`);
    expect(submissionLinksSchema.safeParse(tooMany).success).toBe(false);
  });

  it("need a note to submit work and remove duplicate files", () => {
    const fileId = "64b7f0c2a1b2c3d4e5f60002";
    expect(submitMilestoneSchema.safeParse({ milestoneId: PROPOSAL_ID, note: " ", fileIds: [] }).success).toBe(false);
    const parsed = submitMilestoneSchema.parse({ milestoneId: PROPOSAL_ID, note: "Done.", fileIds: [fileId, fileId] });
    expect(parsed.fileIds).toEqual([fileId]);
    expect(parsed.links).toEqual([]);
  });

  it("validate added milestones", () => {
    const parsed = addMilestoneSchema.parse({ contractId: PROPOSAL_ID, title: "Extra", amount: "1", dueDate: "" });
    expect(parsed).toMatchObject({ amount: 100, dueDate: null, description: null });
    expect(addMilestoneSchema.safeParse({ contractId: PROPOSAL_ID, title: "Extra", amount: "0" }).success).toBe(false);
    expect(addMilestoneSchema.safeParse({ contractId: PROPOSAL_ID, title: "No", amount: "10" }).success).toBe(false);
  });

  it("parse dates", () => {
    expect(dateInputSchema.safeParse("2026-02-30").success).toBe(true);
    expect(dateInputSchema.safeParse("2026-13-40").success).toBe(false);
    expect(optionalDateInputSchema.parse(null)).toBeNull();
  });
});
