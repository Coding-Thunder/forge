import { z } from "zod";
import { REPORT_REASONS, REPORT_TARGET_TYPES } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { optionalTrimmedString, pageParamsSchema } from "@/lib/validation/common";

/**
 * Report schemas (F5): any member can flag a user, job, proposal, message or
 * review for the moderation team (F8 handles them). Isomorphic: the report
 * dialog validates with the same schema the action re-checks.
 */

export const REPORT_DETAILS_MAX = LIMITS.report.detailsMax;
/** Reports one member can send in 24 hours. */
export const REPORTS_PER_DAY = 10;

export const reportTargetTypeSchema = z.enum(REPORT_TARGET_TYPES, "Choose what you are reporting.");
export const reportReasonSchema = z.enum(REPORT_REASONS, "Choose a reason.");

export const createReportSchema = z.object({
  targetType: reportTargetTypeSchema,
  targetId: z
    .string()
    .trim()
    .min(1, "Choose what you are reporting.")
    .max(LIMITS.report.targetIdMax, "This item cannot be reported."),
  reason: reportReasonSchema,
  details: optionalTrimmedString(REPORT_DETAILS_MAX),
});

export type CreateReportInput = z.input<typeof createReportSchema>;
export type CreateReportValues = z.output<typeof createReportSchema>;

export const listMyReportsSchema = pageParamsSchema;
export type ListMyReportsParams = z.output<typeof listMyReportsSchema>;
