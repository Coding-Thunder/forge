import "server-only";
import { assertSafeForDestructiveOperation } from "@/server/db/safety";
import { failBatch } from "./batches";
import { prepareGenerate, runGenerate } from "./generate";
import { runReset } from "./reset";
import { prepareSeed, runSeed } from "./seed";
import type { GenerateOptions, IntegrityReport, ResetReport, SeedOptions, SeedReport } from "./types";
import { runVerify } from "./verify";

/**
 * Demo data service (docs/ARCHITECTURE.md §22, docs/DEMO-DATA.md).
 *
 * Seed, generate and reset (and preparing a batch) first run the
 * production-data guard (§27): they refuse anything but the local
 * development database or an ephemeral test database. Verify only reads.
 */

export async function seedDemoData(options: SeedOptions = {}): Promise<SeedReport> {
  await assertSafeForDestructiveOperation("demo seed");
  return runSeed(options);
}

export async function generateAdditionalDemoData(options: GenerateOptions): Promise<SeedReport> {
  await assertSafeForDestructiveOperation("demo generate");
  return runGenerate(options);
}

export async function resetDemoData(options: { confirm: true; actorId?: string }): Promise<ResetReport> {
  await assertSafeForDestructiveOperation("demo reset");
  return runReset(options);
}

export function verifyDemoData(): Promise<IntegrityReport> {
  return runVerify();
}

/**
 * Record a SEEDING batch (validated, holding the lock) so the admin page can
 * run the work in the background and show its progress; finish it with
 * `seedDemoData({ ...options, batchId })` or
 * `generateAdditionalDemoData({ ...options, batchId })`.
 */
export async function prepareDemoSeed(options: SeedOptions): Promise<{ batchId: string; seed: number }> {
  await assertSafeForDestructiveOperation("demo seed");
  return prepareSeed(options);
}

export async function prepareDemoGenerate(options: GenerateOptions): Promise<{ batchId: string; seed: number }> {
  await assertSafeForDestructiveOperation("demo generate");
  return prepareGenerate(options);
}

/** Marks a prepared batch FAILED before it ran (for example when its audit entry could not be written). */
export async function abandonPreparedBatch(batchId: string, error: unknown): Promise<void> {
  await failBatch(batchId, error);
}

export { getDemoDataOverview } from "./overview";
export {
  repairShowcaseCredentials,
  showcaseAvailability,
  showcasePassword,
  type ShowcaseAccount,
  type ShowcaseAvailability,
  type ShowcaseRepairReport,
} from "./showcase";
export { DEFAULT_SEED_QUANTITIES } from "./types";
export type {
  DemoBatchDTO,
  DemoDataOverview,
  DemoProgress,
  GenerateOptions,
  IntegrityCheck,
  IntegrityReport,
  ResetReport,
  SeedOptions,
  SeedQuantities,
  SeedReport,
} from "./types";
