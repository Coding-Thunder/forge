import "server-only";
import { env } from "@/lib/env";
import { connectDB } from "@/server/db/connect";
import { logger } from "@/server/logger";
import { UserModel } from "@/server/models/user";
import { getPlatformSettings } from "@/server/services/settings";
import { claimBatch, completeBatch, failBatch, startBatch, type DemoBatchRecord } from "./batches";
import { buildSeedWorld, SHOWCASE_EMAILS, validateSeedQuantities } from "./build/assemble";
import { buildDocuments, documentCounts, type ExistingUserUpdates } from "./build/documents";
import { removeDemoDocuments } from "./cleanup";
import { auditDemoOperation, invalidateDemoDependentCaches, loadTakenIdentifiers, progressReporter, resolveAnchor } from "./context";
import { createShowcaseAccounts } from "./showcase";
import { loadTaxonomy } from "./taxonomy";
import { DEFAULT_SEED_QUANTITIES, type SeedOptions, type SeedQuantities, type SeedReport } from "./types";
import { writeDocuments } from "./write";

/** The initial demo seed (call through `seedDemoData`, which runs the production-data guard first). */

const SAMPLE_TITLES = 5;

export function resolveSeedQuantities(options: Partial<SeedQuantities>): SeedQuantities {
  const pick = (key: keyof SeedQuantities) => options[key] ?? DEFAULT_SEED_QUANTITIES[key];
  return {
    freelancers: pick("freelancers"),
    clients: pick("clients"),
    jobs: pick("jobs"),
    proposals: pick("proposals"),
    contracts: pick("contracts"),
    reviews: pick("reviews"),
    messages: pick("messages"),
    portfolioProjects: pick("portfolioProjects"),
    notifications: pick("notifications"),
  };
}

/** The quantities a batch recorded when it was prepared (the batch record is the source of truth). */
function recordedSeedQuantities(batch: DemoBatchRecord): SeedQuantities {
  const recorded: Partial<SeedQuantities> = {};
  for (const key of Object.keys(DEFAULT_SEED_QUANTITIES) as (keyof SeedQuantities)[]) {
    const value = batch.quantities?.[key];
    if (typeof value === "number") recorded[key] = value;
  }
  return resolveSeedQuantities(recorded);
}

/** Showcase accounts were inserted by Better Auth: give them the generated profile fields. */
export async function applyShowcaseUpdates(existing: ExistingUserUpdates): Promise<void> {
  for (const update of existing.showcase) {
    await UserModel.collection.updateOne({ _id: update.id }, { $set: update.set });
  }
}

/** Validates and records a SEED batch (SEEDING, holding the lock); run it with `batchId`. */
export async function prepareSeed(options: SeedOptions): Promise<{ batchId: string; seed: number }> {
  const seed = options.seed ?? env().DEMO_SEED;
  const quantities = resolveSeedQuantities(options);
  validateSeedQuantities(quantities);
  const anchorAt = options.anchorDate ? resolveAnchor(options.anchorDate) : null;
  await connectDB();
  const batch = await startBatch({ kind: "SEED", seed, actorId: options.actorId, quantities: { ...quantities }, anchorAt });
  return { batchId: batch.batchId, seed };
}

export async function runSeed(options: SeedOptions): Promise<SeedReport> {
  const started = Date.now();
  const batchId = options.batchId ?? (await prepareSeed(options)).batchId;
  const batch = await claimBatch(batchId, "SEED");
  const quantities = recordedSeedQuantities(batch);
  const seed = batch.seed;
  const progress = progressReporter(batchId, options.onProgress);
  logger.info("demo.seed_started", { batchId, seed, quantities });

  try {
    validateSeedQuantities(quantities);
    const anchor = resolveAnchor(batch.anchorAt ?? undefined);
    await progress({ stage: "Reading the taxonomy and settings", completed: 0, total: 0 });
    const [taxonomy, settings, identifiers] = await Promise.all([loadTaxonomy(), getPlatformSettings(), loadTakenIdentifiers()]);
    // The two showcase accounts are part of every initial seed with people of both roles (they count towards the totals).
    const withShowcase = quantities.freelancers > 0 && quantities.clients > 0;
    if (withShowcase) await progress({ stage: "Creating showcase accounts", completed: 0, total: 0 });
    const showcase = withShowcase ? await createShowcaseAccounts(batchId) : null;
    await progress({ stage: "Building the demo data", completed: 0, total: 0 });
    const world = buildSeedWorld({
      seed,
      batchId,
      anchor,
      quantities,
      taxonomy,
      pricing: settings.pricing,
      taken: identifiers.taken,
      takenSlugs: identifiers.takenSlugs,
      showcase,
    });
    const { documents, existing } = buildDocuments(world);
    await writeDocuments(documents, progress);
    await applyShowcaseUpdates(existing);
    const counts = { ...documentCounts(documents), users: documents.users.length + existing.showcase.length };
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
    await completeBatch(batchId, counts, anchor);
    const report: SeedReport = {
      batchId,
      kind: "SEED",
      seed,
      anchorAt: anchor.toISOString(),
      durationMs: Date.now() - started,
      counts,
      total,
      showcase: showcase ? { freelancerEmail: SHOWCASE_EMAILS.FREELANCER, clientEmail: SHOWCASE_EMAILS.CLIENT } : null,
      sampleJobTitles: world.jobs.slice(0, SAMPLE_TITLES).map((job) => job.title),
    };
    await auditDemoOperation(options.actorId, "demo.seed", batchId, { seed, total, counts, durationMs: report.durationMs, showcase: Boolean(showcase) });
    invalidateDemoDependentCaches();
    logger.info("demo.seed_completed", { batchId, total, durationMs: report.durationMs });
    return report;
  } catch (error) {
    logger.error("demo.seed_failed", { batchId, error });
    try {
      await removeDemoDocuments({ batchIds: [batchId] });
    } catch (cleanupError) {
      logger.error("demo.seed_cleanup_failed", { batchId, error: cleanupError });
    }
    await failBatch(batchId, error);
    throw error;
  }
}
