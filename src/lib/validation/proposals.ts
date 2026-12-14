import { z } from "zod";
import { LIMITS } from "@/lib/domain/limits";
import { MAX_AMOUNT_RUPEES, moneyRupees } from "@/lib/money";
import { objectIdSchema, optionalTrimmedString, trimmedString } from "@/lib/validation/common";
import { wholeNumberInput } from "@/lib/validation/jobs";

/**
 * Proposal form and proposal action schemas (F4). The bid is typed in rupees
 * and comes out as integer paise; its type (fixed or hourly) always follows
 * the job's budget type and is set by the server.
 */

export const PROPOSAL_COVER_LETTER_MIN = LIMITS.proposal.coverLetterMin;
export const PROPOSAL_COVER_LETTER_MAX = LIMITS.proposal.coverLetterMax;
export const PROPOSAL_BID_MIN_RUPEES = 100;
export const PROPOSAL_DELIVERY_DAYS_MIN = LIMITS.proposal.deliveryDaysMin;
export const PROPOSAL_DELIVERY_DAYS_MAX = LIMITS.proposal.deliveryDaysMax;
export const PROPOSAL_PORTFOLIO_MAX = LIMITS.proposal.portfolioRefsMax;
/** Files a freelancer can attach to one proposal (the stored limit is higher; the form allows 3). */
export const PROPOSAL_ATTACHMENTS_MAX = 3;
export const REJECTION_MESSAGE_MAX = 1000;
export const WITHDRAW_REASON_MAX = 500;
export const CLIENT_NOTE_MAX = LIMITS.proposal.clientNoteMax;

const proposalFields = {
  coverLetter: trimmedString(PROPOSAL_COVER_LETTER_MIN, PROPOSAL_COVER_LETTER_MAX),
  bidAmount: moneyRupees({ min: PROPOSAL_BID_MIN_RUPEES, max: MAX_AMOUNT_RUPEES }),
  deliveryDays: wholeNumberInput(PROPOSAL_DELIVERY_DAYS_MIN, PROPOSAL_DELIVERY_DAYS_MAX),
  portfolioRefs: z
    .array(objectIdSchema)
    .max(PROPOSAL_PORTFOLIO_MAX, `Choose at most ${PROPOSAL_PORTFOLIO_MAX} portfolio projects.`),
  attachmentIds: z.array(objectIdSchema).max(PROPOSAL_ATTACHMENTS_MAX, `Attach at most ${PROPOSAL_ATTACHMENTS_MAX} files.`),
};

/** The proposal form (apply and edit). */
export const proposalFormSchema = z.object(proposalFields);

/** `submitProposalAction`: the form plus the job and, when the freelancer was invited, the invitation. */
export const submitProposalSchema = z.object({
  jobId: objectIdSchema,
  invitationId: objectIdSchema.nullish().transform((value) => value ?? null),
  ...proposalFields,
});

/** `updateProposalAction`: the form for a proposal that is still SUBMITTED. */
export const updateProposalSchema = z.object({ proposalId: objectIdSchema, ...proposalFields });

export const withdrawProposalSchema = z.object({
  proposalId: objectIdSchema,
  reason: optionalTrimmedString(WITHDRAW_REASON_MAX),
});

/** Shortlist and unshortlist. */
export const proposalIdSchema = z.object({ proposalId: objectIdSchema });

export const rejectProposalSchema = z.object({
  proposalId: objectIdSchema,
  message: optionalTrimmedString(REJECTION_MESSAGE_MAX),
});

export const clientNoteSchema = z.object({
  proposalId: objectIdSchema,
  note: optionalTrimmedString(CLIENT_NOTE_MAX),
});

export type ProposalFormInput = z.input<typeof proposalFormSchema>;
export type ProposalFormValues = z.output<typeof proposalFormSchema>;
export type SubmitProposalInput = z.output<typeof submitProposalSchema>;
export type UpdateProposalInput = z.output<typeof updateProposalSchema>;
export type WithdrawProposalInput = z.output<typeof withdrawProposalSchema>;
export type RejectProposalInput = z.output<typeof rejectProposalSchema>;
export type ClientNoteInput = z.output<typeof clientNoteSchema>;

/** Tabs of /dashboard/applications (`?status=`); "all" is the default. */
export const FREELANCER_PROPOSAL_TABS = ["all", "SUBMITTED", "SHORTLISTED", "ACCEPTED", "REJECTED", "WITHDRAWN"] as const;
export type FreelancerProposalTab = (typeof FREELANCER_PROPOSAL_TABS)[number];
export const FREELANCER_PROPOSAL_TAB_LABELS: Record<FreelancerProposalTab, string> = {
  all: "All",
  SUBMITTED: "Submitted",
  SHORTLISTED: "Shortlisted",
  ACCEPTED: "Accepted",
  REJECTED: "Not selected",
  WITHDRAWN: "Withdrawn",
};

/** Applicant status filter on /client/jobs/[id] and /client/applications (`?status=`); "all" hides withdrawn proposals. */
export const APPLICANT_STATUS_FILTERS = ["all", "SUBMITTED", "SHORTLISTED", "ACCEPTED", "REJECTED", "WITHDRAWN"] as const;
export type ApplicantStatusFilter = (typeof APPLICANT_STATUS_FILTERS)[number];
export const APPLICANT_STATUS_FILTER_LABELS: Record<ApplicantStatusFilter, string> = {
  all: "All applicants",
  SUBMITTED: "New",
  SHORTLISTED: "Shortlisted",
  ACCEPTED: "Accepted",
  REJECTED: "Not selected",
  WITHDRAWN: "Withdrawn",
};

export function isApplicantStatusFilter(value: unknown): value is ApplicantStatusFilter {
  return typeof value === "string" && (APPLICANT_STATUS_FILTERS as readonly string[]).includes(value);
}

export function isFreelancerProposalTab(value: unknown): value is FreelancerProposalTab {
  return typeof value === "string" && (FREELANCER_PROPOSAL_TABS as readonly string[]).includes(value);
}
