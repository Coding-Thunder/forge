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
 * - `lock` is "demo-data" while a batch is SEEDING and null otherwise; the
 *   unique partial index lets only one seed or generate run at a time.
 * - `anchorAt` is the moment the batch's timestamps are relative to.
 * - `progress` and `heartbeatAt` let the admin page show a running batch and
 *   tell an interrupted one (no heartbeat for a while) from a live one.
 *
 * Referential policy: kept after a reset (status RESET) as history.
 */

export const DEMO_BATCH_LOCK = "demo-data";

export interface DemoBatchProgress {
  stage: string;
  completed: number;
  total: number;
}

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
  /** Requested quantities (generate: jobs, freelancers, clients). */
  quantities?: Record<string, number> | null;
  anchorAt?: Date | null;
  lock?: string | null;
  progress?: DemoBatchProgress | null;
  heartbeatAt?: Date | null;
  resetAt?: Date | null;
}

export type DemoMetadataDocument = HydratedDocument<DemoMetadataAttrs>;

function isCountMap(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((count) => Number.isInteger(count) && Number(count) >= 0);
}

const progressSchema = new Schema<DemoBatchProgress>(
  {
    stage: { type: String, required: true, trim: true, maxlength: 120 },
    completed: { type: Number, required: true, min: 0, validate: wholeNumber },
    total: { type: Number, required: true, min: 0, validate: wholeNumber },
  },
  { _id: false },
);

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
    quantities: {
      type: Schema.Types.Mixed,
      default: null,
      validate: {
        validator: (value: unknown) => value === null || value === undefined || isCountMap(value),
        message: "quantities must map names to whole numbers",
      },
    },
    anchorAt: { type: Date, default: null },
    lock: { type: String, default: null, enum: [DEMO_BATCH_LOCK, null] },
    progress: { type: progressSchema, default: null },
    heartbeatAt: { type: Date, default: null },
    resetAt: { type: Date, default: null },
  },
  { collection: "demoMetadata", timestamps: true, minimize: false },
);

demoMetadataSchema.index({ batchId: 1 }, { unique: true });
demoMetadataSchema.index({ startedAt: -1 });
// One running seed or generate at a time (the lock is cleared when the batch finishes).
demoMetadataSchema.index({ lock: 1 }, { unique: true, partialFilterExpression: { lock: { $type: "string" } } });

export const DemoMetadataModel = registerModel<DemoMetadataAttrs>("DemoMetadata", demoMetadataSchema);
