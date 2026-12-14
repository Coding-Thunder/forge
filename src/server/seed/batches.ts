import "server-only";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import type { DemoBatchKind } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toObjectId } from "@/server/db/dto";
import { ConflictError, NotFoundError } from "@/server/errors";
import { logger } from "@/server/logger";
import { DEMO_BATCH_LOCK, DemoMetadataModel, type DemoMetadataAttrs } from "@/server/models/demo-metadata";
import { removeDemoDocuments } from "./cleanup";
import type { DemoProgress } from "./types";

/**
 * Demo batch bookkeeping (`demoMetadata`). A batch is SEEDING while it
 * writes, then COMPLETE or FAILED; a reset marks batches RESET. The `lock`
 * field and its unique index let only one seed or generate run at a time.
 * A SEEDING batch whose heartbeat stopped (the process died) is failed by
 * the next seed, generate or reset: its documents are removed and the lock
 * is released.
 */

/** A running batch is considered interrupted after this long without a heartbeat. */
export const STALE_BATCH_AFTER_MS = 10 * 60 * 1000;

export const ALREADY_SEEDED_MESSAGE = "Demo data is already seeded. Reset it before seeding again, or generate an additional batch.";
export const BUSY_MESSAGE = "Another demo data batch is running. Wait for it to finish, then try again.";

export type DemoBatchRecord = DemoMetadataAttrs & { _id: mongoose.Types.ObjectId };

function newBatchId(kind: DemoBatchKind, at: Date): string {
  const stamp = at.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  return `demo-${kind.toLowerCase()}-${stamp}-${randomBytes(3).toString("hex")}`;
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000;
}

export function isStale(batch: Pick<DemoMetadataAttrs, "status" | "heartbeatAt" | "startedAt">, now = new Date()): boolean {
  if (batch.status !== "SEEDING") return false;
  const last = batch.heartbeatAt ?? batch.startedAt;
  return now.getTime() - last.getTime() > STALE_BATCH_AFTER_MS;
}

export async function hasCompleteSeed(): Promise<boolean> {
  await connectDB();
  return Boolean(await DemoMetadataModel.exists({ kind: "SEED", status: "COMPLETE" }));
}

/** Marks an interrupted batch FAILED and removes what it wrote. */
async function failInterruptedBatch(batch: DemoBatchRecord): Promise<void> {
  logger.warn("demo.batch_interrupted", { batchId: batch.batchId, kind: batch.kind });
  await removeDemoDocuments({ batchIds: [batch.batchId] });
  await DemoMetadataModel.updateOne(
    { _id: batch._id, status: "SEEDING" },
    { $set: { status: "FAILED", lock: null, finishedAt: new Date(), progress: null, error: "The process that ran this batch stopped before it finished. Its records were removed." } },
  );
}

/** The batch that is seeding right now (a stale one is reported, not changed). */
export async function runningBatch(): Promise<DemoBatchRecord | null> {
  await connectDB();
  return DemoMetadataModel.findOne({ status: "SEEDING" }).sort({ startedAt: -1 }).lean<DemoBatchRecord>();
}

/**
 * Fails interrupted batches and removes their records. Destructive: call it
 * only after `assertSafeForDestructiveOperation()` (seed, generate, reset).
 * Returns the batch that is still running, if any.
 */
export async function settleRunningBatches(): Promise<DemoBatchRecord | null> {
  await connectDB();
  const seeding = await DemoMetadataModel.find({ status: "SEEDING" }).sort({ startedAt: -1 }).lean<DemoBatchRecord[]>();
  let live: DemoBatchRecord | null = null;
  for (const batch of seeding) {
    if (isStale(batch)) await failInterruptedBatch(batch);
    else live ??= batch;
  }
  return live;
}

export interface StartBatchInput {
  kind: DemoBatchKind;
  seed: number;
  actorId?: string;
  quantities: Record<string, number>;
  anchorAt: Date | null;
}

/** Creates a SEEDING batch holding the lock (ConflictError while another batch runs). */
export async function startBatch(input: StartBatchInput): Promise<DemoBatchRecord> {
  await connectDB();
  if (await settleRunningBatches()) throw new ConflictError(BUSY_MESSAGE);
  if (input.kind === "SEED" && (await hasCompleteSeed())) throw new ConflictError(ALREADY_SEEDED_MESSAGE);
  const now = new Date();
  try {
    const created = await DemoMetadataModel.create({
      batchId: newBatchId(input.kind, now),
      seed: input.seed,
      kind: input.kind,
      status: "SEEDING",
      counts: {},
      startedAt: now,
      createdBy: input.actorId && isObjectIdString(input.actorId) ? toObjectId(input.actorId) : null,
      quantities: input.quantities,
      anchorAt: input.anchorAt,
      lock: DEMO_BATCH_LOCK,
      progress: { stage: "Queued", completed: 0, total: 0 },
      heartbeatAt: now,
    });
    return created.toObject<DemoBatchRecord>();
  } catch (error) {
    if (isDuplicateKey(error)) throw new ConflictError(BUSY_MESSAGE);
    throw error;
  }
}

/** A batch prepared by `startBatch` (the admin page starts the work in the background). */
export async function claimBatch(batchId: string, kind: DemoBatchKind): Promise<DemoBatchRecord> {
  await connectDB();
  const batch = await DemoMetadataModel.findOne({ batchId }).lean<DemoBatchRecord>();
  if (!batch || batch.kind !== kind) throw new NotFoundError("That demo batch does not exist.");
  if (batch.status !== "SEEDING") throw new ConflictError("That demo batch is no longer waiting to run.");
  return batch;
}

export async function reportProgress(batchId: string, progress: DemoProgress): Promise<void> {
  await DemoMetadataModel.updateOne(
    { batchId, status: "SEEDING" },
    { $set: { progress: { stage: progress.stage.slice(0, 120), completed: progress.completed, total: progress.total }, heartbeatAt: new Date() } },
  );
}

export async function completeBatch(batchId: string, counts: Record<string, number>, anchorAt: Date): Promise<void> {
  const result = await DemoMetadataModel.updateOne(
    { batchId, status: "SEEDING" },
    { $set: { status: "COMPLETE", counts, anchorAt, finishedAt: new Date(), lock: null, progress: null, heartbeatAt: new Date() } },
  );
  if (result.matchedCount === 0) throw new ConflictError("The demo batch was changed while it was running.");
}

export async function failBatch(batchId: string, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : "The batch failed.";
  try {
    await DemoMetadataModel.updateOne(
      { batchId, status: "SEEDING" },
      { $set: { status: "FAILED", error: message.slice(0, LIMITS.demo.errorMax), finishedAt: new Date(), lock: null, progress: null } },
    );
  } catch (updateError) {
    logger.error("demo.batch_fail_update_failed", { batchId, error: updateError });
  }
}
