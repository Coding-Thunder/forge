import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import {
  DISPUTE_OUTCOMES,
  DISPUTE_REASONS,
  DISPUTE_STATUSES,
  type DisputeOutcome,
  type DisputeReason,
  type DisputeStatus,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import {
  demoFields,
  fileRefSchema,
  registerModel,
  type DemoAttrs,
  type FileRefAttrs,
  type TimestampAttrs,
} from "./_shared";
import { maxItems, optionalRef, requiredRef } from "./_fields";

/**
 * disputes (demo-capable): raised by a contract party, resolved by an admin
 * with `admin.disputes.manage`. Owner: F5 (resolution via `resolveDispute`).
 * `notes` are internal admin notes, never shown to the parties.
 *
 * Referential policy: never deleted (audit trail); demo disputes go with a
 * reset.
 */

export interface DisputeResolution {
  outcome: DisputeOutcome;
  note: string;
  by: Types.ObjectId;
  at: Date;
}

export interface DisputeNote {
  by: Types.ObjectId;
  body: string;
  at: Date;
}

export interface DisputeAttrs extends DemoAttrs, TimestampAttrs {
  contract: Types.ObjectId;
  milestone?: Types.ObjectId | null;
  raisedBy: Types.ObjectId;
  against: Types.ObjectId;
  reason: DisputeReason;
  description: string;
  evidence: FileRefAttrs[];
  status: DisputeStatus;
  resolution?: DisputeResolution | null;
  notes: DisputeNote[];
}

export type DisputeDocument = HydratedDocument<DisputeAttrs>;

const L = LIMITS.dispute;

const resolutionSchema = new Schema<DisputeResolution>(
  {
    outcome: { type: String, enum: DISPUTE_OUTCOMES, required: true },
    note: { type: String, required: true, trim: true, maxlength: L.resolutionNoteMax },
    by: requiredRef("User"),
    at: { type: Date, required: true, default: Date.now },
  },
  { _id: false },
);

const noteSchema = new Schema<DisputeNote>(
  {
    by: requiredRef("User"),
    body: { type: String, required: true, trim: true, maxlength: L.noteMax },
    at: { type: Date, required: true, default: Date.now },
  },
  { _id: false },
);

const disputeSchema = new Schema<DisputeAttrs>(
  {
    contract: requiredRef("Contract"),
    milestone: optionalRef("Milestone"),
    raisedBy: requiredRef("User"),
    against: requiredRef("User"),
    reason: { type: String, enum: DISPUTE_REASONS, required: true },
    description: { type: String, required: true, trim: true, maxlength: L.descriptionMax },
    evidence: { type: [fileRefSchema], default: [], validate: maxItems(L.evidenceMax) },
    status: { type: String, enum: DISPUTE_STATUSES, default: "OPEN" },
    resolution: { type: resolutionSchema, default: null },
    notes: { type: [noteSchema], default: [] },
    ...demoFields,
  },
  { collection: "disputes", timestamps: true },
);

disputeSchema.index({ contract: 1 });
disputeSchema.index({ status: 1, createdAt: -1 });

export const DisputeModel = registerModel<DisputeAttrs>("Dispute", disputeSchema);
