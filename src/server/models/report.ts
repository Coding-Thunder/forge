import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import {
  REPORT_REASONS,
  REPORT_STATUSES,
  REPORT_TARGET_TYPES,
  type ReportReason,
  type ReportStatus,
  type ReportTargetType,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { demoFields, registerModel, type DemoAttrs, type TimestampAttrs } from "./_shared";
import { optionalRef, requiredRef } from "./_fields";

/**
 * reports (demo-capable): a user flags a user, job, proposal, message or
 * review for moderation. Owner: F5 (creation), F8 (handling).
 * `targetId` is the target's id as a string.
 *
 * Referential policy: kept after the target is removed (moderation history).
 */

export interface ReportAttrs extends DemoAttrs, TimestampAttrs {
  reporter: Types.ObjectId;
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  details?: string | null;
  status: ReportStatus;
  handledBy?: Types.ObjectId | null;
  handledAt?: Date | null;
  resolutionNote?: string | null;
}

export type ReportDocument = HydratedDocument<ReportAttrs>;

const L = LIMITS.report;

const reportSchema = new Schema<ReportAttrs>(
  {
    reporter: requiredRef("User"),
    targetType: { type: String, enum: REPORT_TARGET_TYPES, required: true },
    targetId: { type: String, required: true, trim: true, maxlength: L.targetIdMax },
    reason: { type: String, enum: REPORT_REASONS, required: true },
    details: { type: String, default: null, trim: true, maxlength: L.detailsMax },
    status: { type: String, enum: REPORT_STATUSES, default: "OPEN" },
    handledBy: optionalRef("User"),
    handledAt: { type: Date, default: null },
    resolutionNote: { type: String, default: null, trim: true, maxlength: L.resolutionNoteMax },
    ...demoFields,
  },
  { collection: "reports", timestamps: true },
);

reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ targetType: 1, targetId: 1 });
reportSchema.index({ reporter: 1, createdAt: -1 });
// One OPEN report per reporter and target (F5): a second one is a ConflictError.
reportSchema.index(
  { reporter: 1, targetType: 1, targetId: 1 },
  { unique: true, partialFilterExpression: { status: "OPEN" } },
);

export const ReportModel = registerModel<ReportAttrs>("Report", reportSchema);
