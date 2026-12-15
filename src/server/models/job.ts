import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import {
  BUDGET_TYPES,
  CURRENCIES,
  ENGAGEMENT_TYPES,
  EXPERIENCE_LEVELS,
  JOB_DURATIONS,
  JOB_STATUSES,
  JOB_VISIBILITIES,
  MODERATION_STATUSES,
  type BudgetType,
  type Currency,
  type EngagementType,
  type ExperienceLevel,
  type JobDuration,
  type JobStatus,
  type JobVisibility,
  type ModerationStatus,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { SLUG_PATTERN } from "@/lib/slug";
import {
  demoFields,
  fileRefSchema,
  registerModel,
  softDeleteFields,
  type DemoAttrs,
  type FileRefAttrs,
  type SoftDeleteAttrs,
  type TimestampAttrs,
} from "./_shared";
import { counterField, itemCount, maxItems, moneyField, optionalRef, requiredRef, wholeNumber } from "./_fields";

/**
 * jobs (demo-capable, soft-deleted). Owner: F4 (jobs); public listing: F2.
 *
 * - `slug` = slugified title + "-" + 6-character suffix (`uniqueSlug`).
 * - Budgets are integer paise with budgetMin ≤ budgetMax (checked on save).
 * - Public listings: status OPEN, visibility PUBLIC, moderation.status not
 *   REMOVED, deletedAt null, plus `demoFilter()` from services/settings/demo.
 *
 * Referential policy: jobs are soft-deleted (`deletedAt`) once they have
 * proposals or contracts; saved jobs pointing at a hard-deleted job are removed
 * with it.
 */

export interface JobModeration {
  status: ModerationStatus;
  reason?: string | null;
  by?: Types.ObjectId | null;
  at?: Date | null;
}

export interface JobAttrs extends DemoAttrs, SoftDeleteAttrs, TimestampAttrs {
  title: string;
  slug: string;
  description: string;
  category: Types.ObjectId;
  skills: Types.ObjectId[];
  budgetType: BudgetType;
  budgetMin: number;
  budgetMax: number;
  currency: Currency;
  experienceLevel: ExperienceLevel;
  duration: JobDuration;
  engagement: EngagementType;
  freelancersNeeded: number;
  hiredCount: number;
  attachments: FileRefAttrs[];
  client: Types.ObjectId;
  status: JobStatus;
  visibility: JobVisibility;
  moderation: JobModeration;
  proposalCount: number;
  viewCount: number;
  publishedAt?: Date | null;
  closedAt?: Date | null;
}

export type JobDocument = HydratedDocument<JobAttrs>;

const jobSchema = new Schema<JobAttrs>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: LIMITS.job.titleMin,
      maxlength: LIMITS.job.titleMax,
    },
    slug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: LIMITS.job.slugMax,
      match: SLUG_PATTERN,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      minlength: LIMITS.job.descriptionMin,
      maxlength: LIMITS.job.descriptionMax,
    },
    category: requiredRef("Category"),
    skills: {
      type: [{ type: Schema.Types.ObjectId, ref: "Skill" }],
      validate: itemCount(LIMITS.job.skillsMin, LIMITS.job.skillsMax),
    },
    budgetType: { type: String, enum: BUDGET_TYPES, required: true },
    budgetMin: moneyField(),
    budgetMax: moneyField(),
    currency: { type: String, enum: CURRENCIES, default: "INR" },
    experienceLevel: { type: String, enum: EXPERIENCE_LEVELS, required: true },
    duration: { type: String, enum: JOB_DURATIONS, required: true },
    engagement: { type: String, enum: ENGAGEMENT_TYPES, required: true },
    freelancersNeeded: {
      type: Number,
      default: 1,
      min: LIMITS.job.freelancersNeededMin,
      max: LIMITS.job.freelancersNeededMax,
      validate: wholeNumber,
    },
    hiredCount: counterField(),
    attachments: { type: [fileRefSchema], default: [], validate: maxItems(LIMITS.job.attachmentsMax) },
    client: requiredRef("User"),
    status: { type: String, enum: JOB_STATUSES, default: "DRAFT" },
    visibility: { type: String, enum: JOB_VISIBILITIES, default: "PUBLIC" },
    moderation: {
      status: { type: String, enum: MODERATION_STATUSES, default: "OK" },
      reason: { type: String, default: null, trim: true, maxlength: LIMITS.job.moderationReasonMax },
      by: optionalRef("User"),
      at: { type: Date, default: null },
    },
    proposalCount: counterField(),
    viewCount: counterField(),
    publishedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
    ...demoFields,
    ...softDeleteFields,
  },
  { collection: "jobs", timestamps: true },
);

jobSchema.pre("validate", function checkBudgetRange() {
  if (this.budgetMin > this.budgetMax) {
    this.invalidate("budgetMax", "The maximum budget must be at least the minimum budget.", this.budgetMax);
  }
});

jobSchema.index({ slug: 1 }, { unique: true });
jobSchema.index({ title: "text", description: "text" }, { weights: { title: 10, description: 2 }, name: "job_text" });
jobSchema.index({ status: 1, "moderation.status": 1, publishedAt: -1 });
// Public listings, newest first with genuine jobs before samples (`genuineFirst`, §17).
jobSchema.index({ status: 1, visibility: 1, isDemo: 1, publishedAt: -1, _id: -1 });
jobSchema.index({ category: 1, status: 1, publishedAt: -1 });
jobSchema.index({ skills: 1, status: 1 });
jobSchema.index({ client: 1, status: 1, createdAt: -1 });
jobSchema.index({ budgetType: 1, budgetMax: 1 });
jobSchema.index({ isDemo: 1, status: 1 });

export const JobModel = registerModel<JobAttrs>("Job", jobSchema);
