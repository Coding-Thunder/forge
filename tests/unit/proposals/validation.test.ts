import { describe, expect, it } from "vitest";
import {
  APPLICANT_STATUS_FILTER_LABELS,
  clientNoteSchema,
  isApplicantStatusFilter,
  isFreelancerProposalTab,
  proposalFormSchema,
  rejectProposalSchema,
  submitProposalSchema,
  updateProposalSchema,
  withdrawProposalSchema,
  type ProposalFormInput,
} from "@/lib/validation/proposals";

const JOB_ID = "64b7f0c2a1b2c3d4e5f60718";
const PROPOSAL_ID = "64b7f0c2a1b2c3d4e5f60719";
const COVER_LETTER =
  "I have built two booking systems for fitness studios this year and can start next week with a short call to confirm the scope.";

function form(overrides: Partial<ProposalFormInput> = {}): ProposalFormInput {
  return {
    coverLetter: COVER_LETTER,
    bidAmount: "35,000",
    deliveryDays: "21",
    portfolioRefs: [],
    attachmentIds: [],
    ...overrides,
  };
}

function issuePaths(result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.path.map(String).join("."));
}

describe("proposal form schema", () => {
  it("turns the bid into paise and the delivery time into days", () => {
    expect(proposalFormSchema.parse(form())).toMatchObject({ bidAmount: 3_500_000, deliveryDays: 21 });
    expect(proposalFormSchema.parse(form({ bidAmount: "899.50" })).bidAmount).toBe(89_950);
  });

  it("checks the cover letter, bid, delivery time and how much is attached", () => {
    const ids = (count: number) => Array.from({ length: count }, (_, index) => `64b7f0c2a1b2c3d4e5f607${String(index).padStart(2, "0")}`);
    expect(issuePaths(proposalFormSchema.safeParse(form({ coverLetter: "I can do this." })))).toEqual(["coverLetter"]);
    expect(issuePaths(proposalFormSchema.safeParse(form({ bidAmount: "99" })))).toEqual(["bidAmount"]);
    expect(issuePaths(proposalFormSchema.safeParse(form({ bidAmount: "" })))).toEqual(["bidAmount"]);
    expect(issuePaths(proposalFormSchema.safeParse(form({ deliveryDays: "0" })))).toEqual(["deliveryDays"]);
    expect(issuePaths(proposalFormSchema.safeParse(form({ deliveryDays: "366" })))).toEqual(["deliveryDays"]);
    expect(issuePaths(proposalFormSchema.safeParse(form({ portfolioRefs: ids(6) })))).toEqual(["portfolioRefs"]);
    expect(issuePaths(proposalFormSchema.safeParse(form({ attachmentIds: ids(4) })))).toEqual(["attachmentIds"]);
    expect(proposalFormSchema.safeParse(form({ portfolioRefs: ids(5), attachmentIds: ids(3) })).success).toBe(true);
  });

  it("adds the job and an optional invitation for sending, and the proposal for editing", () => {
    expect(submitProposalSchema.parse({ ...form(), jobId: JOB_ID.toUpperCase() })).toMatchObject({
      jobId: JOB_ID,
      invitationId: null,
    });
    expect(submitProposalSchema.parse({ ...form(), jobId: JOB_ID, invitationId: PROPOSAL_ID }).invitationId).toBe(PROPOSAL_ID);
    expect(submitProposalSchema.safeParse({ ...form(), jobId: "web-job" }).success).toBe(false);
    expect(updateProposalSchema.parse({ ...form(), proposalId: PROPOSAL_ID }).proposalId).toBe(PROPOSAL_ID);
  });
});

describe("review schemas", () => {
  it("makes the withdrawal reason, rejection message and client note optional", () => {
    expect(withdrawProposalSchema.parse({ proposalId: PROPOSAL_ID }).reason).toBeNull();
    expect(rejectProposalSchema.parse({ proposalId: PROPOSAL_ID, message: "  " }).message).toBeNull();
    expect(rejectProposalSchema.parse({ proposalId: PROPOSAL_ID, message: " Thanks for applying. " }).message).toBe(
      "Thanks for applying.",
    );
    expect(clientNoteSchema.parse({ proposalId: PROPOSAL_ID, note: "" }).note).toBeNull();
    expect(clientNoteSchema.safeParse({ proposalId: PROPOSAL_ID, note: "x".repeat(2001) }).success).toBe(false);
    expect(rejectProposalSchema.safeParse({ proposalId: PROPOSAL_ID, message: "x".repeat(1001) }).success).toBe(false);
  });

  it("recognises the status filters and tabs", () => {
    expect(isApplicantStatusFilter("SHORTLISTED")).toBe(true);
    expect(isApplicantStatusFilter("shortlisted")).toBe(false);
    expect(isFreelancerProposalTab("all")).toBe(true);
    expect(isFreelancerProposalTab(null)).toBe(false);
    expect(APPLICANT_STATUS_FILTER_LABELS.REJECTED).toBe("Not selected");
  });
});
