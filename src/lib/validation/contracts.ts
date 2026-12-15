import { z } from "zod";
import { CONTRACT_TYPES } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { formatMoney, MAX_AMOUNT_RUPEES, moneyRupees } from "@/lib/money";
import { objectIdSchema, trimmedString } from "@/lib/validation/common";
import { CONTRACT_MILESTONES_MAX, dateInputSchema, milestoneDraftSchema, optionalDateInputSchema } from "@/lib/validation/milestones";

/**
 * Contract schemas (F5): the hire form and the offer, completion and
 * cancellation actions. Isomorphic. Amounts are typed in rupees and come out
 * as integer paise. For a fixed-price contract the amount is the total and
 * must equal the sum of the milestones; for an hourly contract the amount is
 * the agreed hourly rate and each milestone is a billing period.
 */

const C = LIMITS.contract;

function isDate(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

export const CONTRACT_TITLE_MIN = 3;
export const CONTRACT_TITLE_MAX = C.titleMax;

/**
 * The contract title the hire form starts with: the job's title, cut to the
 * contract title limit. A sample account's offer must keep it (§17).
 */
export function contractTitleFromJob(jobTitle: string): string {
  return jobTitle.slice(0, CONTRACT_TITLE_MAX).trim();
}
export const CONTRACT_TERMS_MIN = 50;
export const CONTRACT_TERMS_MAX = C.termsMax;
/** Smallest contract amount (total or hourly rate), in rupees. */
export const CONTRACT_AMOUNT_MIN_RUPEES = 100;
export const OFFER_REASON_MIN = 5;
/** Decline and withdrawal reasons are kept in the contract's status history. */
export const OFFER_REASON_MAX = C.statusNoteMax;
export const CANCELLATION_REASON_MIN = 10;
export const CANCELLATION_REASON_MAX = C.cancellationReasonMax;

export const createContractSchema = z
  .object({
    proposalId: objectIdSchema,
    title: trimmedString(CONTRACT_TITLE_MIN, CONTRACT_TITLE_MAX),
    terms: trimmedString(CONTRACT_TERMS_MIN, CONTRACT_TERMS_MAX),
    type: z.enum(CONTRACT_TYPES, "Choose fixed price or hourly."),
    amount: moneyRupees({ min: CONTRACT_AMOUNT_MIN_RUPEES, max: MAX_AMOUNT_RUPEES }),
    startDate: dateInputSchema,
    deadline: optionalDateInputSchema,
    milestones: z
      .array(milestoneDraftSchema)
      .min(1, "Add at least one milestone.")
      .max(CONTRACT_MILESTONES_MAX, `Add at most ${CONTRACT_MILESTONES_MAX} milestones.`),
  })
  .superRefine((value, ctx) => {
    // Zod still runs this when a field failed, so every value is checked before use.
    const start = isDate(value.startDate) ? value.startDate : null;
    const deadline = isDate(value.deadline) ? value.deadline : null;
    const milestones = Array.isArray(value.milestones) ? value.milestones : [];
    if (start && deadline && deadline.getTime() < start.getTime()) {
      ctx.addIssue({ code: "custom", path: ["deadline"], message: "The deadline cannot be before the start date." });
    }
    milestones.forEach((milestone, index) => {
      const due = isDate(milestone?.dueDate) ? milestone.dueDate : null;
      if (!due) return;
      if (start && due.getTime() < start.getTime()) {
        ctx.addIssue({
          code: "custom",
          path: ["milestones", index, "dueDate"],
          message: "The due date cannot be before the start date.",
        });
      } else if (deadline && due.getTime() > deadline.getTime()) {
        ctx.addIssue({
          code: "custom",
          path: ["milestones", index, "dueDate"],
          message: "The due date cannot be after the deadline.",
        });
      }
    });
    const amountsKnown =
      Number.isInteger(value.amount) && milestones.length > 0 && milestones.every((milestone) => Number.isInteger(milestone?.amount));
    if (value.type === "FIXED" && amountsKnown) {
      const total = milestoneTotal(milestones);
      if (total !== value.amount) {
        ctx.addIssue({
          code: "custom",
          path: ["milestones"],
          message: `The milestones add up to ${formatMoney(total)}. For a fixed-price contract they must add up to the contract amount, ${formatMoney(value.amount)}.`,
        });
      }
    }
  });

export type CreateContractInput = z.output<typeof createContractSchema>;
export type CreateContractFormValues = z.input<typeof createContractSchema>;

/** Sum of milestone amounts in paise. */
export function milestoneTotal(milestones: readonly { amount: number }[]): number {
  return milestones.reduce((sum, milestone) => sum + milestone.amount, 0);
}

export const contractIdSchema = z.object({ contractId: objectIdSchema });
export type ContractIdInput = z.input<typeof contractIdSchema>;

export const declineOfferSchema = z.object({
  contractId: objectIdSchema,
  reason: trimmedString(OFFER_REASON_MIN, OFFER_REASON_MAX),
});
export type DeclineOfferInput = z.input<typeof declineOfferSchema>;
export type DeclineOfferValues = z.output<typeof declineOfferSchema>;

export const withdrawOfferSchema = declineOfferSchema;
export type WithdrawOfferInput = DeclineOfferInput;
export type WithdrawOfferValues = DeclineOfferValues;

export const cancelContractSchema = z.object({
  contractId: objectIdSchema,
  reason: trimmedString(CANCELLATION_REASON_MIN, CANCELLATION_REASON_MAX),
});
export type CancelContractInput = z.input<typeof cancelContractSchema>;
export type CancelContractValues = z.output<typeof cancelContractSchema>;

/** The tabs of the contract lists. */
export const CONTRACT_TABS = ["offers", "active", "completed", "closed"] as const;
export type ContractTab = (typeof CONTRACT_TABS)[number];
export const DEFAULT_CONTRACT_TAB: ContractTab = "active";
