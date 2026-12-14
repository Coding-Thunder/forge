import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import {
  MILESTONE_PAYMENT_STATUSES,
  MILESTONE_STATUSES,
  type MilestonePaymentStatus,
  type MilestoneStatus,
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
import { maxItems, moneyField, optionalRef, requiredRef, wholeNumber } from "./_fields";

/**
 * milestones (demo-capable): ordered steps of a contract. Owner: F5.
 *
 * `amount` is paise. `payment` tracks how the milestone was settled:
 * OFF_PLATFORM contracts go UNPAID → RECORDED_OFF_PLATFORM (client marks paid)
 * → CONFIRMED_OFF_PLATFORM (freelancer confirms); RAZORPAY contracts go
 * UNPAID → PENDING → PAID_ON_PLATFORM with `payment.transaction` set.
 *
 * Referential policy: belongs to its contract and is never deleted on its own
 * (cancelled milestones keep status CANCELLED).
 */

export interface MilestoneSubmission {
  note: string;
  links: string[];
  files: FileRefAttrs[];
  at: Date;
}

export interface MilestoneRevision {
  note: string;
  at: Date;
  by: Types.ObjectId;
}

export interface MilestoneApproval {
  at: Date;
  by: Types.ObjectId;
  feedback?: string | null;
}

export interface MilestonePayment {
  status: MilestonePaymentStatus;
  transaction?: Types.ObjectId | null;
  recordedAt?: Date | null;
  confirmedAt?: Date | null;
  reference?: string | null;
}

export interface MilestoneAttrs extends DemoAttrs, TimestampAttrs {
  contract: Types.ObjectId;
  order: number;
  title: string;
  description?: string | null;
  amount: number;
  dueDate?: Date | null;
  status: MilestoneStatus;
  submission?: MilestoneSubmission | null;
  revisions: MilestoneRevision[];
  approval?: MilestoneApproval | null;
  payment: MilestonePayment;
}

export type MilestoneDocument = HydratedDocument<MilestoneAttrs>;

const L = LIMITS.milestone;

const submissionSchema = new Schema<MilestoneSubmission>(
  {
    note: { type: String, default: "", trim: true, maxlength: L.submissionNoteMax },
    links: {
      type: [{ type: String, trim: true, maxlength: LIMITS.url.max }],
      default: [],
      validate: maxItems(L.submissionLinksMax),
    },
    files: { type: [fileRefSchema], default: [], validate: maxItems(L.submissionFilesMax) },
    at: { type: Date, required: true, default: Date.now },
  },
  { _id: false },
);

const revisionSchema = new Schema<MilestoneRevision>(
  {
    note: { type: String, required: true, trim: true, maxlength: L.revisionNoteMax },
    at: { type: Date, required: true, default: Date.now },
    by: requiredRef("User"),
  },
  { _id: false },
);

const approvalSchema = new Schema<MilestoneApproval>(
  {
    at: { type: Date, required: true, default: Date.now },
    by: requiredRef("User"),
    feedback: { type: String, default: null, trim: true, maxlength: L.feedbackMax },
  },
  { _id: false },
);

const milestoneSchema = new Schema<MilestoneAttrs>(
  {
    contract: requiredRef("Contract"),
    order: { type: Number, required: true, min: 0, validate: wholeNumber },
    title: { type: String, required: true, trim: true, maxlength: L.titleMax },
    description: { type: String, default: null, trim: true, maxlength: L.descriptionMax },
    amount: moneyField(),
    dueDate: { type: Date, default: null },
    status: { type: String, enum: MILESTONE_STATUSES, default: "PENDING" },
    submission: { type: submissionSchema, default: null },
    revisions: { type: [revisionSchema], default: [] },
    approval: { type: approvalSchema, default: null },
    payment: {
      status: { type: String, enum: MILESTONE_PAYMENT_STATUSES, default: "UNPAID" },
      transaction: optionalRef("Transaction"),
      recordedAt: { type: Date, default: null },
      confirmedAt: { type: Date, default: null },
      reference: { type: String, default: null, trim: true, maxlength: L.paymentReferenceMax },
    },
    ...demoFields,
  },
  { collection: "milestones", timestamps: true },
);

milestoneSchema.index({ contract: 1, order: 1 });

export const MilestoneModel = registerModel<MilestoneAttrs>("Milestone", milestoneSchema);
