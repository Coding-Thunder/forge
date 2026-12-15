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
 * - `profile` is "PRODUCTION" for the batch of the production marketplace
 *   seed (`pnpm marketplace:seed-production`, owner decision 2026-12-15) and
 *   null for development batches. Only that batch uses `worldDigest`,
 *   `taxonomyDigest`, `claimToken` and `attempts`, which let an interrupted
 *   run resume the same batch (src/server/seed/production.ts).
 *
 * Referential policy: kept after a reset (status RESET) as history.
 */

export const DEMO_BATCH_LOCK = "demo-data";

/** `profile` of the production marketplace seed's batch. */
export const PRODUCTION_BATCH_PROFILE = "PRODUCTION";
export type DemoBatchProfile = typeof PRODUCTION_BATCH_PROFILE;

/** Length of a hex SHA-256 digest (`worldDigest`, `taxonomyDigest`). */
const DIGEST_LENGTH = 64;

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
  /** "PRODUCTION" for the production marketplace seed; null (or missing) for development batches. */
  profile?: DemoBatchProfile | null;
  /** Production seed: SHA-256 of the documents the first attempt built; every resume must build the same. */
  worldDigest?: string | null;
  /** Production seed: SHA-256 of the taxonomy the first attempt built from (explains a changed world). */
  taxonomyDigest?: string | null;
  /** Production seed: random token of the run that holds the batch; its updates filter on it. */
  claimToken?: string | null;
  /** Production seed: how many runs have claimed the batch (1 when the first run finished it). */
  attempts?: number;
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
    profile: { type: String, default: null, enum: [PRODUCTION_BATCH_PROFILE, null] },
    worldDigest: { type: String, default: null, minlength: DIGEST_LENGTH, maxlength: DIGEST_LENGTH },
    taxonomyDigest: { type: String, default: null, minlength: DIGEST_LENGTH, maxlength: DIGEST_LENGTH },
    claimToken: { type: String, default: null, maxlength: 64 },
    attempts: { type: Number, default: 0, min: 0, validate: wholeNumber },
  },
  { collection: "demoMetadata", timestamps: true, minimize: false },
);

demoMetadataSchema.index({ batchId: 1 }, { unique: true });
demoMetadataSchema.index({ startedAt: -1 });
// One running seed or generate at a time (the lock is cleared when the batch finishes).
demoMetadataSchema.index({ lock: 1 }, { unique: true, partialFilterExpression: { lock: { $type: "string" } } });

export const DemoMetadataModel = registerModel<DemoMetadataAttrs>("DemoMetadata", demoMetadataSchema);
