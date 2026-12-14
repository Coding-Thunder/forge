import { z } from "zod";
import { LIMITS } from "@/lib/domain/limits";
import { MAX_AMOUNT_RUPEES, moneyRupees } from "@/lib/money";
import { httpUrlSchema, objectIdSchema, optionalTrimmedString, trimmedString } from "@/lib/validation/common";

/**
 * Milestone schemas (F5), shared by the contract workspace forms and their
 * server actions. Isomorphic. Amounts are typed in rupees and come out as
 * integer paise; dates are "YYYY-MM-DD" (a calendar day in India) and come out
 * as midnight India time.
 */

const M = LIMITS.milestone;

export const MILESTONE_TITLE_MIN = 3;
export const MILESTONE_TITLE_MAX = M.titleMax;
export const MILESTONE_DESCRIPTION_MAX = M.descriptionMax;
/** Smallest milestone amount, in rupees. */
export const MILESTONE_AMOUNT_MIN_RUPEES = 1;
/** Most milestones one contract can have (cancelled milestones do not count). */
export const CONTRACT_MILESTONES_MAX = 20;
export const SUBMISSION_NOTE_MAX = M.submissionNoteMax;
export const SUBMISSION_LINKS_MAX = M.submissionLinksMax;
export const SUBMISSION_FILES_MAX = M.submissionFilesMax;
export const REVISION_NOTE_MIN = 10;
export const REVISION_NOTE_MAX = M.revisionNoteMax;
export const APPROVAL_FEEDBACK_MAX = M.feedbackMax;
export const PAYMENT_REFERENCE_MAX = M.paymentReferenceMax;

const DATE_INPUT = /^\d{4}-\d{2}-\d{2}$/;

/** "YYYY-MM-DD" → that day at midnight India time, or an issue. */
function parseDateInput(value: string, ctx: z.RefinementCtx): Date {
  if (!DATE_INPUT.test(value)) {
    ctx.addIssue({ code: "custom", message: "Enter a date like 2026-03-31." });
    return z.NEVER;
  }
  const date = new Date(`${value}T00:00:00+05:30`);
  if (Number.isNaN(date.getTime())) {
    ctx.addIssue({ code: "custom", message: "Enter a valid date." });
    return z.NEVER;
  }
  return date;
}

/** A required calendar date ("YYYY-MM-DD", India). */
export const dateInputSchema = z
  .string("Choose a date.")
  .trim()
  .min(1, "Choose a date.")
  .transform((value, ctx) => parseDateInput(value, ctx));

/** An optional calendar date: empty input becomes `null`. */
export const optionalDateInputSchema = z
  .string()
  .trim()
  .nullish()
  .transform((value, ctx) => (value ? parseDateInput(value, ctx) : null));

/** The fields a client sets on a milestone (hire form, add and edit). */
export const milestoneFields = {
  title: trimmedString(MILESTONE_TITLE_MIN, MILESTONE_TITLE_MAX),
  description: optionalTrimmedString(MILESTONE_DESCRIPTION_MAX),
  amount: moneyRupees({ min: MILESTONE_AMOUNT_MIN_RUPEES, max: MAX_AMOUNT_RUPEES }),
  dueDate: optionalDateInputSchema,
};

export const milestoneDraftSchema = z.object(milestoneFields);
export type MilestoneDraftInput = z.input<typeof milestoneDraftSchema>;
export type MilestoneDraftValues = z.output<typeof milestoneDraftSchema>;

export const milestoneIdSchema = z.object({ milestoneId: objectIdSchema });
export type MilestoneIdInput = z.input<typeof milestoneIdSchema>;

/**
 * Links typed one per line (or sent as a list): blank lines are dropped,
 * duplicates removed, and every link must be a full http(s) address.
 */
export const submissionLinksSchema = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((value, ctx) => {
    const lines = (Array.isArray(value) ? value : (value ?? "").split(/\r?\n/))
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    const links: string[] = [];
    for (const [index, line] of lines.entries()) {
      const parsed = httpUrlSchema.safeParse(line);
      if (!parsed.success) {
        ctx.addIssue({ code: "custom", message: `Link ${index + 1} is not a full link starting with https://` });
        return z.NEVER;
      }
      if (!links.includes(parsed.data)) links.push(parsed.data);
    }
    if (links.length > SUBMISSION_LINKS_MAX) {
      ctx.addIssue({ code: "custom", message: `Add at most ${SUBMISSION_LINKS_MAX} links.` });
      return z.NEVER;
    }
    return links;
  });

export const submitMilestoneSchema = z.object({
  milestoneId: objectIdSchema,
  note: trimmedString(1, SUBMISSION_NOTE_MAX),
  links: submissionLinksSchema,
  fileIds: z
    .array(objectIdSchema)
    .max(SUBMISSION_FILES_MAX, `Attach at most ${SUBMISSION_FILES_MAX} files.`)
    .default([])
    .transform((ids) => [...new Set(ids)]),
});
export type SubmitMilestoneInput = z.input<typeof submitMilestoneSchema>;
export type SubmitMilestoneValues = z.output<typeof submitMilestoneSchema>;

export const approveMilestoneSchema = z.object({
  milestoneId: objectIdSchema,
  feedback: optionalTrimmedString(APPROVAL_FEEDBACK_MAX),
});
export type ApproveMilestoneInput = z.input<typeof approveMilestoneSchema>;
export type ApproveMilestoneValues = z.output<typeof approveMilestoneSchema>;

export const requestChangesSchema = z.object({
  milestoneId: objectIdSchema,
  note: trimmedString(REVISION_NOTE_MIN, REVISION_NOTE_MAX),
});
export type RequestChangesInput = z.input<typeof requestChangesSchema>;
export type RequestChangesValues = z.output<typeof requestChangesSchema>;

export const addMilestoneSchema = z.object({ contractId: objectIdSchema, ...milestoneFields });
export type AddMilestoneInput = z.input<typeof addMilestoneSchema>;
export type AddMilestoneValues = z.output<typeof addMilestoneSchema>;

export const updateMilestoneSchema = z.object({ milestoneId: objectIdSchema, ...milestoneFields });
export type UpdateMilestoneInput = z.input<typeof updateMilestoneSchema>;
export type UpdateMilestoneValues = z.output<typeof updateMilestoneSchema>;

export const recordPaymentSchema = z.object({
  milestoneId: objectIdSchema,
  reference: optionalTrimmedString(PAYMENT_REFERENCE_MAX),
});
export type RecordPaymentInput = z.input<typeof recordPaymentSchema>;
export type RecordPaymentValues = z.output<typeof recordPaymentSchema>;
