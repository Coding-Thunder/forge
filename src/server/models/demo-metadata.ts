import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import {
  DEMO_BATCH_KINDS,
  DEMO_BATCH_STATUSES,
  type DemoBatchKind,
  type DemoBatchStatus,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { registerModel, type TimestampAttrs } from "./_shared";
import { optionalRef, wholeNumber } from "./_fields";

/**
 * demoMetadata: one document per demo seed/generate batch (the batch itself
 * is not demo content). Owner: F10. `counts` maps a collection name to the
 * number of documents the batch created.
 *
 * Referential policy: kept after a reset (status RESET) as history.
 */

export interface DemoMetadataAttrs extends TimestampAttrs {
  batchId: string;
  seed: number;
  status: DemoBatchStatus;
  counts: Record<string, number>;
  startedAt: Date;
  finishedAt?: Date | null;
  createdBy?: Types.ObjectId | null;
  kind: DemoBatchKind;
  error?: string | null;
}

export type DemoMetadataDocument = HydratedDocument<DemoMetadataAttrs>;

function isCountMap(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((count) => Number.isInteger(count) && Number(count) >= 0);
}

const demoMetadataSchema = new Schema<DemoMetadataAttrs>(
  {
    batchId: { type: String, required: true, trim: true, maxlength: LIMITS.demo.batchIdMax },
    seed: { type: Number, required: true, validate: wholeNumber },
    status: { type: String, enum: DEMO_BATCH_STATUSES, default: "SEEDING" },
    counts: {
      type: Schema.Types.Mixed,
      default: () => ({}),
      validate: { validator: isCountMap, message: "counts must map names to whole numbers" },
    },
    startedAt: { type: Date, required: true, default: Date.now },
    finishedAt: { type: Date, default: null },
    createdBy: optionalRef("User"),
    kind: { type: String, enum: DEMO_BATCH_KINDS, required: true },
    error: { type: String, default: null, maxlength: LIMITS.demo.errorMax },
  },
  { collection: "demoMetadata", timestamps: true, minimize: false },
);

demoMetadataSchema.index({ batchId: 1 }, { unique: true });
demoMetadataSchema.index({ startedAt: -1 });

export const DemoMetadataModel = registerModel<DemoMetadataAttrs>("DemoMetadata", demoMetadataSchema);
