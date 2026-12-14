import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import {
  BUDGET_TYPES,
  PROPOSAL_STATUSES,
  type BudgetType,
  type ProposalStatus,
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
 * proposals (demo-capable). Owner: F4.
 *
 * One proposal per (job, freelancer): re-applying after a withdrawal reuses
 * the same document. `client` is denormalised from the job. `bidAmount` is
 * integer paise. `clientNote` is private to the client. Every status change
 * appends to `statusHistory`.
 *
 * Referential policy: kept while the job exists (soft-deleted jobs keep their
 * proposals for the contract history).
 */

export interface ProposalStatusChange {
  status: ProposalStatus;
  at: Date;
  by: Types.ObjectId;
}

export interface ProposalAttrs extends DemoAttrs, TimestampAttrs {
  job: Types.ObjectId;
  freelancer: Types.ObjectId;
  client: Types.ObjectId;
  coverLetter: string;
  bidAmount: number;
  bidType: BudgetType;
  deliveryDays: number;
  portfolioRefs: Types.ObjectId[];
  attachments: FileRefAttrs[];
  status: ProposalStatus;
  statusHistory: ProposalStatusChange[];
  clientNote?: string | null;
  invitation?: Types.ObjectId | null;
  contract?: Types.ObjectId | null;
}

export type ProposalDocument = HydratedDocument<ProposalAttrs>;

const L = LIMITS.proposal;

const statusChangeSchema = new Schema<ProposalStatusChange>(
  {
    status: { type: String, enum: PROPOSAL_STATUSES, required: true },
    at: { type: Date, required: true, default: Date.now },
    by: requiredRef("User"),
  },
  { _id: false },
);

const proposalSchema = new Schema<ProposalAttrs>(
  {
    job: requiredRef("Job"),
    freelancer: requiredRef("User"),
    client: requiredRef("User"),
    coverLetter: { type: String, required: true, trim: true, minlength: L.coverLetterMin, maxlength: L.coverLetterMax },
    bidAmount: moneyField(),
    bidType: { type: String, enum: BUDGET_TYPES, required: true },
    deliveryDays: { type: Number, required: true, min: L.deliveryDaysMin, max: L.deliveryDaysMax, validate: wholeNumber },
    portfolioRefs: {
      type: [{ type: Schema.Types.ObjectId, ref: "PortfolioProject" }],
      default: [],
      validate: maxItems(L.portfolioRefsMax),
    },
    attachments: { type: [fileRefSchema], default: [], validate: maxItems(L.attachmentsMax) },
    status: { type: String, enum: PROPOSAL_STATUSES, default: "SUBMITTED" },
    statusHistory: { type: [statusChangeSchema], default: [] },
    clientNote: { type: String, default: null, trim: true, maxlength: L.clientNoteMax },
    invitation: optionalRef("JobInvitation"),
    contract: optionalRef("Contract"),
    ...demoFields,
  },
  { collection: "proposals", timestamps: true },
);

proposalSchema.index({ job: 1, freelancer: 1 }, { unique: true });
proposalSchema.index({ freelancer: 1, status: 1, createdAt: -1 });
proposalSchema.index({ job: 1, status: 1, createdAt: -1 });
proposalSchema.index({ client: 1, status: 1 });

export const ProposalModel = registerModel<ProposalAttrs>("Proposal", proposalSchema);
