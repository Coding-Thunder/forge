import { z } from "zod";
import {
  BUDGET_TYPES,
  ENGAGEMENT_TYPES,
  EXPERIENCE_LEVELS,
  JOB_DURATIONS,
  JOB_STATUSES,
  JOB_VISIBILITIES,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { formatMoney, MAX_AMOUNT_RUPEES, moneyRupees, toMinor } from "@/lib/money";
import { objectIdSchema, trimmedString } from "@/lib/validation/common";

/**
 * Job form and job action schemas (F4). One schema per form: the client form
 * validates with it through zodResolver and the server action parses the same
 * input again. Budgets are typed in rupees and come out as integer paise.
 */

/** Smallest budget a client can post, in rupees (largest: MAX_AMOUNT_RUPEES, ₹1,00,00,000). */
export const JOB_BUDGET_MIN_RUPEES = 100;
export const JOB_SKILLS_MIN = LIMITS.job.skillsMin;
export const JOB_SKILLS_MAX = LIMITS.job.skillsMax;
export const JOB_ATTACHMENTS_MAX = LIMITS.job.attachmentsMax;
export const JOB_FREELANCERS_MIN = LIMITS.job.freelancersNeededMin;
export const JOB_FREELANCERS_MAX = LIMITS.job.freelancersNeededMax;

/** A whole number typed into a text field ("3") or sent as a number, within [min, max]. */
export function wholeNumberInput(min: number, max: number) {
  return z.union([z.string(), z.number()]).transform((value, ctx) => {
    const text = typeof value === "number" ? String(value) : value.trim();
    if (text === "") {
      ctx.addIssue({ code: "custom", message: "Enter a number." });
      return z.NEVER;
    }
    if (!/^\d+$/.test(text)) {
      ctx.addIssue({ code: "custom", message: "Enter a whole number." });
      return z.NEVER;
    }
    const parsed = Number(text);
    if (parsed < min || parsed > max) {
      ctx.addIssue({ code: "custom", message: `Enter a number from ${min} to ${max}.` });
      return z.NEVER;
    }
    return parsed;
  });
}

const budgetAmount = moneyRupees({ min: JOB_BUDGET_MIN_RUPEES, max: MAX_AMOUNT_RUPEES });

const jobFields = {
  title: trimmedString(LIMITS.job.titleMin, LIMITS.job.titleMax),
  description: trimmedString(LIMITS.job.descriptionMin, LIMITS.job.descriptionMax),
  categoryId: z.string().trim().min(1, "Choose a category.").pipe(objectIdSchema),
  skillIds: z
    .array(objectIdSchema)
    .min(JOB_SKILLS_MIN, "Add at least one skill.")
    .max(JOB_SKILLS_MAX, `Choose at most ${JOB_SKILLS_MAX} skills.`),
  budgetType: z.enum(BUDGET_TYPES, "Choose fixed price or hourly."),
  budgetMin: budgetAmount,
  budgetMax: budgetAmount,
  experienceLevel: z.enum(EXPERIENCE_LEVELS, "Choose the experience level you need."),
  duration: z.enum(JOB_DURATIONS, "Choose how long the work will take."),
  engagement: z.enum(ENGAGEMENT_TYPES, "Choose the type of engagement."),
  freelancersNeeded: wholeNumberInput(JOB_FREELANCERS_MIN, JOB_FREELANCERS_MAX),
  visibility: z.enum(JOB_VISIBILITIES, "Choose who can see the job."),
  attachmentIds: z.array(objectIdSchema).max(JOB_ATTACHMENTS_MAX, `Attach at most ${JOB_ATTACHMENTS_MAX} files.`),
};

const BUDGET_RANGE_MESSAGE = "The maximum must be at least the minimum.";

function budgetInOrder(value: { budgetMin: number; budgetMax: number }): boolean {
  return value.budgetMin <= value.budgetMax;
}

/** The job form (create and edit). */
export const jobFormSchema = z.object(jobFields).refine(budgetInOrder, { path: ["budgetMax"], message: BUDGET_RANGE_MESSAGE });

/** `createJobAction`: the form plus which button was pressed ("Save draft" or "Publish"). */
export const createJobSchema = z
  .object({ ...jobFields, publish: z.boolean() })
  .refine(budgetInOrder, { path: ["budgetMax"], message: BUDGET_RANGE_MESSAGE });

/** `updateJobAction`: the form for an existing job; drafts may be published in the same step. */
export const updateJobSchema = z
  .object({ jobId: objectIdSchema, ...jobFields, publish: z.boolean().default(false) })
  .refine(budgetInOrder, { path: ["budgetMax"], message: BUDGET_RANGE_MESSAGE });

/** Publish, pause, reopen, close and delete-draft actions. */
export const jobIdSchema = z.object({ jobId: objectIdSchema });

export type JobFormInput = z.input<typeof jobFormSchema>;
export type JobFormValues = z.output<typeof jobFormSchema>;
export type CreateJobInput = z.input<typeof createJobSchema>;
export type UpdateJobInput = z.input<typeof updateJobSchema>;
export type UpdateJobValues = z.output<typeof updateJobSchema>;

/** Tabs of /client/jobs. "closed" lists CLOSED and FILLED jobs. */
export const CLIENT_JOB_TABS = ["open", "drafts", "paused", "closed"] as const;
export type ClientJobTab = (typeof CLIENT_JOB_TABS)[number];
export const CLIENT_JOB_TAB_LABELS: Record<ClientJobTab, string> = {
  open: "Open",
  drafts: "Drafts",
  paused: "Paused",
  closed: "Closed and filled",
};
export const CLIENT_JOB_TAB_STATUSES: Record<ClientJobTab, readonly (typeof JOB_STATUSES)[number][]> = {
  open: ["OPEN"],
  drafts: ["DRAFT"],
  paused: ["PAUSED"],
  closed: ["CLOSED", "FILLED"],
};

/** Applicant list sort orders on /client/jobs/[id]. */
export const APPLICANT_SORTS = ["newest", "bid_low", "bid_high"] as const;
export type ApplicantSort = (typeof APPLICANT_SORTS)[number];
export const APPLICANT_SORT_LABELS: Record<ApplicantSort, string> = {
  newest: "Newest first",
  bid_low: "Bid: low to high",
  bid_high: "Bid: high to low",
};

/** Compare mode takes 2 to 4 proposals. */
export const COMPARE_MIN = 2;
export const COMPARE_MAX = 4;

/** Budget limits as shown in the form ("₹100 to ₹1,00,00,000"). */
export const JOB_BUDGET_LIMITS_TEXT = `${formatMoney(toMinor(JOB_BUDGET_MIN_RUPEES))} to ${formatMoney(toMinor(MAX_AMOUNT_RUPEES))}`;
