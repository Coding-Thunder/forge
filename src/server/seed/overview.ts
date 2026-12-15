import "server-only";
import { connectDB } from "@/server/db/connect";
import { DemoMetadataModel, PRODUCTION_BATCH_PROFILE } from "@/server/models/demo-metadata";
import { hasCompleteSeed, isStale, type DemoBatchRecord } from "./batches";
import { collectionLabel, countDemoDocuments, DEMO_COLLECTION_DISPLAY_ORDER } from "./collections";
import { showcaseAvailability } from "./showcase";
import type { DemoBatchDTO, DemoDataOverview } from "./types";

/** What the admin demo-data page shows: counts, recent batches, the running batch, the production sample batch and the showcase accounts. */

const RECENT_BATCHES = 20;

export function toBatchDTO(batch: DemoBatchRecord, now = new Date()): DemoBatchDTO {
  const counts = batch.counts ?? {};
  return {
    batchId: batch.batchId,
    kind: batch.kind,
    status: batch.status,
    seed: batch.seed,
    startedAt: batch.startedAt.toISOString(),
    finishedAt: batch.finishedAt ? batch.finishedAt.toISOString() : null,
    total: Object.values(counts).reduce((sum, count) => sum + count, 0),
    counts,
    error: batch.error ?? null,
    progress: batch.progress ? { stage: batch.progress.stage, completed: batch.progress.completed, total: batch.progress.total } : null,
    stale: isStale(batch, now),
    profile: batch.profile === PRODUCTION_BATCH_PROFILE ? PRODUCTION_BATCH_PROFILE : null,
    attempts: batch.attempts ?? 0,
  };
}

export async function getDemoDataOverview(): Promise<DemoDataOverview> {
  await connectDB();
  const [counts, batches, seeded, showcase, production] = await Promise.all([
    countDemoDocuments(),
    DemoMetadataModel.find({}).sort({ startedAt: -1 }).limit(RECENT_BATCHES).lean<DemoBatchRecord[]>(),
    hasCompleteSeed(),
    showcaseAvailability(),
    DemoMetadataModel.findOne({ profile: PRODUCTION_BATCH_PROFILE, status: { $in: ["SEEDING", "COMPLETE", "FAILED"] } })
      .sort({ startedAt: -1 })
      .lean<DemoBatchRecord>(),
  ]);
  const now = new Date();
  const dtos = batches.map((batch) => toBatchDTO(batch, now));
  const rows = DEMO_COLLECTION_DISPLAY_ORDER.map((collection) => ({ collection, label: collectionLabel(collection), count: counts[collection] ?? 0 }));
  return {
    counts: rows,
    total: rows.reduce((sum, row) => sum + row.count, 0),
    batches: dtos,
    running: dtos.find((batch) => batch.status === "SEEDING") ?? null,
    seeded,
    production: production ? toBatchDTO(production, now) : null,
    showcase: {
      passwordSource: showcase.passwordSource,
      accounts: showcase.accounts.map((entry) => ({ role: entry.account, email: entry.email, exists: entry.exists })),
    },
  };
}
