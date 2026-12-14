import { describe, expect, it } from "vitest";
import {
  CLIENT_JOB_TAB_STATUSES,
  JOB_BUDGET_LIMITS_TEXT,
  createJobSchema,
  jobFormSchema,
  jobIdSchema,
  updateJobSchema,
  wholeNumberInput,
  type JobFormInput,
} from "@/lib/validation/jobs";
import {
  INVITATION_TTL_DAYS,
  INVITATIONS_PER_DAY,
  isInvitationTab,
  respondToInvitationSchema,
  sendInvitationSchema,
} from "@/lib/validation/invitations";

const CATEGORY_ID = "64B7F0C2A1B2C3D4E5F60718";
const SKILL_ID = "64b7f0c2a1b2c3d4e5f60719";

function form(overrides: Partial<JobFormInput> = {}): JobFormInput {
  return {
    title: "  Build a booking dashboard for a yoga studio  ",
    description: "We run three yoga studios and need a booking dashboard for classes, instructors and memberships.",
    categoryId: CATEGORY_ID,
    skillIds: [SKILL_ID],
    budgetType: "FIXED",
    budgetMin: "₹20,000",
    budgetMax: "50000.50",
    experienceLevel: "INTERMEDIATE",
    duration: "ONE_TO_THREE_MONTHS",
    engagement: "SHORT_TERM",
    freelancersNeeded: "2",
    visibility: "PUBLIC",
    attachmentIds: [],
    ...overrides,
  };
}

function issuePaths(result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.path.map(String).join("."));
}

describe("job form schema", () => {
  it("trims text, lower-cases ids and turns rupees into paise", () => {
    const values = jobFormSchema.parse(form());
    expect(values).toMatchObject({
      title: "Build a booking dashboard for a yoga studio",
      categoryId: CATEGORY_ID.toLowerCase(),
      budgetMin: 2_000_000,
      budgetMax: 5_000_050,
      freelancersNeeded: 2,
    });
  });

  it("keeps the budget between ₹100 and ₹1,00,00,000 with the maximum at least the minimum", () => {
    expect(JOB_BUDGET_LIMITS_TEXT).toBe("₹100 to ₹1,00,00,000");
    expect(issuePaths(jobFormSchema.safeParse(form({ budgetMin: "99" })))).toEqual(["budgetMin"]);
    expect(issuePaths(jobFormSchema.safeParse(form({ budgetMax: "10000001" })))).toEqual(["budgetMax"]);
    expect(issuePaths(jobFormSchema.safeParse(form({ budgetMin: "60000", budgetMax: "50000" })))).toEqual(["budgetMax"]);
    expect(issuePaths(jobFormSchema.safeParse(form({ budgetMin: "12.345" })))).toEqual(["budgetMin"]);
    expect(jobFormSchema.safeParse(form({ budgetMin: "100", budgetMax: "100" })).success).toBe(true);
  });

  it("needs one to fifteen skills, a known category and a sensible headcount", () => {
    const sixteen = Array.from({ length: 16 }, (_, index) => `64b7f0c2a1b2c3d4e5f607${String(index).padStart(2, "0")}`);
    expect(issuePaths(jobFormSchema.safeParse(form({ skillIds: [] })))).toEqual(["skillIds"]);
    expect(issuePaths(jobFormSchema.safeParse(form({ skillIds: sixteen })))).toEqual(["skillIds"]);
    expect(issuePaths(jobFormSchema.safeParse(form({ categoryId: "" })))).toEqual(["categoryId"]);
    expect(issuePaths(jobFormSchema.safeParse(form({ categoryId: "web-development" })))).toEqual(["categoryId"]);
    expect(issuePaths(jobFormSchema.safeParse(form({ freelancersNeeded: "0" })))).toEqual(["freelancersNeeded"]);
    expect(issuePaths(jobFormSchema.safeParse(form({ freelancersNeeded: "51" })))).toEqual(["freelancersNeeded"]);
    expect(issuePaths(jobFormSchema.safeParse(form({ title: "Too short" })))).toEqual(["title"]);
    expect(issuePaths(jobFormSchema.safeParse(form({ description: "Not enough detail." })))).toEqual(["description"]);
  });

  it("adds what each action needs on top of the form", () => {
    expect(createJobSchema.parse({ ...form(), publish: true }).publish).toBe(true);
    expect(createJobSchema.safeParse(form()).success).toBe(false);
    expect(updateJobSchema.parse({ ...form(), jobId: SKILL_ID }).publish).toBe(false);
    expect(jobIdSchema.safeParse({ jobId: "not-an-id" }).success).toBe(false);
  });

  it("reads whole numbers typed into text fields", () => {
    const days = wholeNumberInput(1, 365);
    expect(days.parse(" 14 ")).toBe(14);
    expect(days.parse(30)).toBe(30);
    expect(days.safeParse("").success).toBe(false);
    expect(days.safeParse("2.5").success).toBe(false);
    expect(days.safeParse("366").success).toBe(false);
  });

  it("lists filled jobs under the closed tab", () => {
    expect(CLIENT_JOB_TAB_STATUSES.closed).toEqual(["CLOSED", "FILLED"]);
    expect(CLIENT_JOB_TAB_STATUSES.drafts).toEqual(["DRAFT"]);
  });
});

describe("invitation schemas", () => {
  it("accepts an optional message and turns an empty one into null", () => {
    expect(sendInvitationSchema.parse({ jobId: CATEGORY_ID, freelancerId: SKILL_ID, message: "   " }).message).toBeNull();
    expect(sendInvitationSchema.parse({ jobId: CATEGORY_ID, freelancerId: SKILL_ID }).message).toBeNull();
    expect(sendInvitationSchema.safeParse({ jobId: CATEGORY_ID, freelancerId: SKILL_ID, message: "x".repeat(2001) }).success).toBe(
      false,
    );
  });

  it("takes only ACCEPT or DECLINE as an answer", () => {
    expect(respondToInvitationSchema.safeParse({ invitationId: SKILL_ID, response: "ACCEPT" }).success).toBe(true);
    expect(respondToInvitationSchema.safeParse({ invitationId: SKILL_ID, response: "MAYBE" }).success).toBe(false);
  });

  it("documents the invitation limits and tabs", () => {
    expect(INVITATION_TTL_DAYS).toBe(14);
    expect(INVITATIONS_PER_DAY).toBe(30);
    expect(isInvitationTab("pending")).toBe(true);
    expect(isInvitationTab("archived")).toBe(false);
    expect(isInvitationTab(undefined)).toBe(false);
  });
});
