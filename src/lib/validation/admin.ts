import { z } from "zod";
import { isCategoryIconName } from "@/lib/domain/category-icons";
import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_LEVELS,
  PAYMENT_MODES,
  ROLES,
  type ReportStatus,
} from "@/lib/domain/enums";
import { GSTIN_PATTERN, LIMITS } from "@/lib/domain/limits";
import { moneyRupees } from "@/lib/money";
import { SLUG_PATTERN } from "@/lib/slug";
import { objectIdSchema, trimmedString } from "@/lib/validation/common";

/**
 * Admin console schemas (F8). Each schema is shared by the client form and
 * the server action that receives it. Money is typed in rupees and becomes
 * paise; dates are typed in India time ("YYYY-MM-DDTHH:mm").
 */

export const ADMIN_REASON_MIN = 3;
export const ADMIN_REASON_MAX = 500;

/** Why an admin did something; stored in the audit log and shown in the user's history. */
export const adminReasonSchema = trimmedString(ADMIN_REASON_MIN, ADMIN_REASON_MAX);

// Scopes and list filters ----------------------------------------------------------

/** Analytics read either real records (production) or the labelled demo records. */
export const ANALYTICS_SCOPES = ["production", "demo"] as const;
export type AnalyticsScope = (typeof ANALYTICS_SCOPES)[number];

export const GROWTH_INTERVALS = ["day", "week", "month"] as const;
export type GrowthInterval = (typeof GROWTH_INTERVALS)[number];
export const GROWTH_INTERVAL_LABELS: Record<GrowthInterval, string> = {
  day: "Daily",
  week: "Weekly",
  month: "Monthly",
};

/** `?data=` on admin lists. Absent means real (genuine) records only; staff read "Genuine" and "Sample" (§17). */
export const DATA_REALM_FILTERS = ["demo", "all"] as const;
export type DataRealmFilter = "real" | (typeof DATA_REALM_FILTERS)[number];
export const DATA_REALM_OPTIONS = [
  { value: "demo", label: "Sample records only" },
  { value: "all", label: "Genuine and sample records" },
] as const;
export const DATA_REALM_ALL_LABEL = "Genuine records only";

/** Membership filter on /admin/users (stored membership records, not the live computation). */
export const USER_MEMBERSHIP_FILTERS = ["active", "complimentary", "pending", "failed", "ended", "none"] as const;
export type UserMembershipFilter = (typeof USER_MEMBERSHIP_FILTERS)[number];
export const USER_MEMBERSHIP_FILTER_LABELS: Record<UserMembershipFilter, string> = {
  active: "Active (paid)",
  complimentary: "Active (complimentary)",
  pending: "Awaiting payment",
  failed: "Payment failed",
  ended: "Expired",
  none: "No membership",
};

/** "Ending within N days" filter on /admin/subscriptions. */
export const SUBSCRIPTION_ENDING_WINDOWS = ["7", "14", "30"] as const;

// Users ---------------------------------------------------------------------------

export const USER_STATUS_ACTIONS = ["SUSPEND", "BAN", "REACTIVATE"] as const;
export type UserStatusAction = (typeof USER_STATUS_ACTIONS)[number];

export const userStatusActionSchema = z.object({
  userId: objectIdSchema,
  action: z.enum(USER_STATUS_ACTIONS, "Choose what to do with the account."),
  reason: adminReasonSchema,
});
export type UserStatusActionInput = z.input<typeof userStatusActionSchema>;
export type UserStatusActionValues = z.output<typeof userStatusActionSchema>;

export const changeUserRoleSchema = z.object({
  userId: objectIdSchema,
  role: z.enum(ROLES, "Choose a role."),
  reason: adminReasonSchema,
});
export type ChangeUserRoleInput = z.input<typeof changeUserRoleSchema>;
export type ChangeUserRoleValues = z.output<typeof changeUserRoleSchema>;

export const userIdInputSchema = z.object({ userId: objectIdSchema });

// Jobs ----------------------------------------------------------------------------

export const JOB_MODERATION_ACTIONS = ["FLAG", "REMOVE", "RESTORE"] as const;
export type JobModerationAction = (typeof JOB_MODERATION_ACTIONS)[number];

export const moderateJobSchema = z.object({
  jobId: objectIdSchema,
  action: z.enum(JOB_MODERATION_ACTIONS, "Choose a moderation action."),
  reason: trimmedString(ADMIN_REASON_MIN, LIMITS.job.moderationReasonMax),
});
export type ModerateJobInput = z.input<typeof moderateJobSchema>;
export type ModerateJobValues = z.output<typeof moderateJobSchema>;

export const REVIEW_MODERATION_ACTIONS = ["REMOVE", "RESTORE"] as const;
export type ReviewModerationAction = (typeof REVIEW_MODERATION_ACTIONS)[number];

export const moderateReviewSchema = z.object({
  reviewId: objectIdSchema,
  action: z.enum(REVIEW_MODERATION_ACTIONS, "Choose a moderation action."),
  reason: trimmedString(ADMIN_REASON_MIN, LIMITS.job.moderationReasonMax),
});
export type ModerateReviewInput = z.input<typeof moderateReviewSchema>;
export type ModerateReviewValues = z.output<typeof moderateReviewSchema>;

// Reports and contact messages ------------------------------------------------------

export const REPORT_OUTCOMES = ["ACTIONED", "DISMISSED"] as const satisfies readonly ReportStatus[];
export type ReportOutcome = (typeof REPORT_OUTCOMES)[number];

export const handleReportSchema = z.object({
  reportId: objectIdSchema,
  outcome: z.enum(REPORT_OUTCOMES, "Choose dismiss or actioned."),
  note: trimmedString(ADMIN_REASON_MIN, LIMITS.report.resolutionNoteMax),
});
export type HandleReportInput = z.input<typeof handleReportSchema>;

export const contactMessageIdSchema = z.object({ messageId: objectIdSchema });

export const REPORT_LIST_TABS = ["reports", "contact"] as const;
export type ReportListTab = (typeof REPORT_LIST_TABS)[number];

// Categories and skills ---------------------------------------------------------------

/** Optional slug: empty means "derive from the name". */
function optionalSlug(max: number) {
  return z
    .string()
    .trim()
    .toLowerCase()
    .max(max, `Use at most ${max} characters.`)
    .refine((value) => value === "" || SLUG_PATTERN.test(value), "Use lowercase letters, numbers and single hyphens.")
    .optional()
    .transform((value) => (value ? value : null));
}

export const categoryFormSchema = z.object({
  name: trimmedString(2, LIMITS.category.nameMax),
  slug: optionalSlug(LIMITS.category.slugMax),
  description: z
    .string()
    .trim()
    .max(LIMITS.category.descriptionMax, `Use at most ${LIMITS.category.descriptionMax} characters.`),
  icon: z.string().trim().refine(isCategoryIconName, "Choose an icon from the list."),
  isActive: z.boolean(),
});
export type CategoryFormInput = z.input<typeof categoryFormSchema>;
export type CategoryFormValues = z.output<typeof categoryFormSchema>;

export const createCategorySchema = categoryFormSchema;
export const updateCategorySchema = categoryFormSchema.extend({ categoryId: objectIdSchema });
export type UpdateCategoryInput = z.input<typeof updateCategorySchema>;

export const MOVE_DIRECTIONS = ["UP", "DOWN"] as const;
export const moveCategorySchema = z.object({ categoryId: objectIdSchema, direction: z.enum(MOVE_DIRECTIONS) });
export const setCategoryActiveSchema = z.object({ categoryId: objectIdSchema, isActive: z.boolean() });

export const skillFormSchema = z.object({
  name: trimmedString(1, LIMITS.skill.nameMax),
  slug: optionalSlug(LIMITS.skill.slugMax),
  categoryId: objectIdSchema,
  isActive: z.boolean(),
});
export type SkillFormInput = z.input<typeof skillFormSchema>;
export type SkillFormValues = z.output<typeof skillFormSchema>;

export const createSkillSchema = skillFormSchema;
export const updateSkillSchema = skillFormSchema.extend({ skillId: objectIdSchema });
export type UpdateSkillInput = z.input<typeof updateSkillSchema>;
export const setSkillActiveSchema = z.object({ skillId: objectIdSchema, isActive: z.boolean() });

// Announcements -------------------------------------------------------------------------

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const IST_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** "2026-12-14T09:30" typed in India time → the UTC instant, or null when malformed. */
export function istDateTimeToDate(value: string): Date | null {
  const match = IST_DATE_TIME.exec(value.trim());
  if (!match) return null;
  const [, year, month, day, hours, minutes] = match.map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hours > 23 || minutes > 59) return null;
  const utc = Date.UTC(year, month - 1, day, hours, minutes) - IST_OFFSET_MS;
  const check = new Date(utc + IST_OFFSET_MS);
  if (check.getUTCDate() !== day || check.getUTCMonth() !== month - 1) return null;
  return new Date(utc);
}

/** A date as the value of <input type="datetime-local"> in India time. */
export function toIstDateTimeInputValue(value: Date | string | number): string {
  const shifted = new Date(new Date(value).getTime() + IST_OFFSET_MS);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(
    shifted.getUTCHours(),
  )}:${pad(shifted.getUTCMinutes())}`;
}

const istDateTime = z
  .string()
  .trim()
  .refine((value) => istDateTimeToDate(value) !== null, "Choose a date and time.");

const optionalIstDateTime = z
  .string()
  .trim()
  .refine((value) => value === "" || istDateTimeToDate(value) !== null, "Choose a date and time, or leave it empty.");

const announcementFields = z.object({
  title: trimmedString(3, LIMITS.announcement.titleMax),
  body: trimmedString(3, LIMITS.announcement.bodyMax),
  audience: z.enum(ANNOUNCEMENT_AUDIENCES, "Choose who sees it."),
  level: z.enum(ANNOUNCEMENT_LEVELS, "Choose a level."),
  /** India time, "YYYY-MM-DDTHH:mm". */
  startsAt: istDateTime,
  /** India time, or "" for no end. */
  endsAt: optionalIstDateTime,
  isActive: z.boolean(),
});

function endsAfterStart(value: { startsAt: string; endsAt: string }, ctx: z.RefinementCtx): void {
  if (!value.endsAt) return;
  const start = istDateTimeToDate(value.startsAt);
  const end = istDateTimeToDate(value.endsAt);
  if (start && end && end <= start) {
    ctx.addIssue({ code: "custom", path: ["endsAt"], message: "The end must be after the start." });
  }
}

export const announcementFormSchema = announcementFields.superRefine(endsAfterStart);
export type AnnouncementFormInput = z.input<typeof announcementFormSchema>;
export type AnnouncementFormValues = z.output<typeof announcementFormSchema>;

export const createAnnouncementSchema = announcementFormSchema;
export const updateAnnouncementSchema = announcementFields
  .extend({ announcementId: objectIdSchema })
  .superRefine(endsAfterStart);
export type UpdateAnnouncementInput = z.input<typeof updateAnnouncementSchema>;
export const announcementIdSchema = z.object({ announcementId: objectIdSchema });
export const setAnnouncementActiveSchema = z.object({ announcementId: objectIdSchema, isActive: z.boolean() });

// Platform settings -----------------------------------------------------------------------

/** 5.1 and 0.07 pass even though 5.1 * 100 is 509.99999999999994 in floating point. */
function hasAtMostTwoDecimals(value: number): boolean {
  const scaled = value * 100;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
}

/** A whole number typed into a text field (empty is rejected, not read as 0). */
function wholeNumber(min: number, max: number) {
  return z.union([z.string(), z.number()]).transform((value, ctx) => {
    const text = typeof value === "number" ? String(value) : value.trim().replace(/,/g, "");
    if (!/^\d+$/.test(text)) {
      ctx.addIssue({ code: "custom", message: "Enter a whole number." });
      return z.NEVER;
    }
    const parsed = Number(text);
    if (parsed < min || parsed > max) {
      ctx.addIssue({ code: "custom", message: `Use a number from ${min} to ${max.toLocaleString("en-IN")}.` });
      return z.NEVER;
    }
    return parsed;
  });
}

const taxRate = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const text = typeof value === "number" ? String(value) : value.trim();
  const parsed = text === "" ? Number.NaN : Number(text);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    ctx.addIssue({ code: "custom", message: "Enter a rate from 0 to 100." });
    return z.NEVER;
  }
  if (!hasAtMostTwoDecimals(parsed)) {
    ctx.addIssue({ code: "custom", message: "Use at most two decimal places." });
    return z.NEVER;
  }
  return parsed;
});

const SUPPORT_PHONE_PATTERN = /^\+?[0-9][0-9 ()-]{6,18}$/;

/**
 * The /admin/settings form. Prices are rupees in the form and paise after
 * parsing; the server turns the result into a settings patch for
 * `updatePlatformSettings` with the version the editor loaded.
 */
export const adminSettingsFormSchema = z
  .object({
    expectedVersion: z.number().int().min(1, "Reload the page and try again."),
    pricing: z.object({
      monthly: moneyRupees({ min: 1 }),
      introMonthly: moneyRupees({ min: 1 }),
      introPeriods: wholeNumber(0, 24),
      annual: moneyRupees({ min: 1 }),
    }),
    plans: z.object({
      member: z.object({
        freelancerProposalsPerMonth: wholeNumber(1, 10_000),
        clientOpenJobs: wholeNumber(1, 10_000),
      }),
    }),
    features: z.object({
      demoMode: z.boolean(),
      showcaseLogins: z.boolean(),
      milestonePaymentsMode: z.enum(PAYMENT_MODES, "Choose how milestone payments work."),
      withdrawalsEnabled: z.boolean(),
      registrationsOpen: z.boolean(),
    }),
    billing: z.object({
      sellerName: trimmedString(1, LIMITS.settings.sellerNameMax),
      sellerAddress: z
        .string()
        .trim()
        .max(LIMITS.settings.sellerAddressMax, `Use at most ${LIMITS.settings.sellerAddressMax} characters.`),
      gstin: z
        .string()
        .trim()
        .toUpperCase()
        .refine((value) => value === "" || GSTIN_PATTERN.test(value), "Enter a valid 15-character GSTIN, or leave it empty."),
      taxRatePercent: taxRate,
      pricesIncludeTax: z.boolean(),
    }),
    support: z.object({
      email: z
        .string()
        .trim()
        .toLowerCase()
        .max(LIMITS.email.max)
        .refine((value) => value === "" || z.email().safeParse(value).success, "Enter a valid email address, or leave it empty."),
      phone: z
        .string()
        .trim()
        .max(20, "Use at most 20 characters.")
        .refine(
          (value) => value === "" || SUPPORT_PHONE_PATTERN.test(value),
          "Enter a valid phone number, for example +91 98765 43210, or leave it empty.",
        ),
    }),
    legal: z.object({ reviewed: z.boolean() }),
  })
  .superRefine((value, ctx) => {
    if (value.pricing.introMonthly > value.pricing.monthly) {
      ctx.addIssue({
        code: "custom",
        path: ["pricing", "introMonthly"],
        message: "The introductory price cannot be higher than the monthly price.",
      });
    }
  });
export type AdminSettingsFormInput = z.input<typeof adminSettingsFormSchema>;
export type AdminSettingsFormValues = z.output<typeof adminSettingsFormSchema>;

// Audit logs ----------------------------------------------------------------------------

const IST_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** "YYYY-MM-DD" (India) → start of that day as a UTC instant, or null. */
export function istDateStart(value: string | undefined): Date | null {
  if (!value || !IST_DATE.test(value)) return null;
  return istDateTimeToDate(`${value}T00:00`);
}

/** "YYYY-MM-DD" (India) → start of the next day as a UTC instant (exclusive end), or null. */
export function istDateEndExclusive(value: string | undefined): Date | null {
  const start = istDateStart(value);
  return start ? new Date(start.getTime() + 24 * 60 * 60 * 1000) : null;
}
