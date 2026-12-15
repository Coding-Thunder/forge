// What: seeds the production marketplace with labelled sample records (owner decision 2026-12-15): dry run by default, --yes to insert (insert only, idempotent, resumable), --verify-only to check.
// Inputs: --confirm-database <name> (always), --yes --actor <super admin email>, --verify-only, --seed N, --anchor YYYY-MM-DD, --allow-remote (operator only, NODE_ENV=production); MONGODB_URI / MONGODB_DB_NAME from the environment or .env.local.
// Outputs: target, mode, batch id, per-collection counts, the checks and the next step on stdout; exit 0 done, no-op, dry run or verify passed; 1 refused, busy, failed or verify failed; 2 target refused or wrong usage.
import { connectDB, disconnectDB } from "@/server/db/connect";
import { assertProductionSeedTarget, ProductionSafetyError } from "@/server/db/safety";
import { isAppError } from "@/server/errors";
import { collectionLabel, DEMO_COLLECTION_DISPLAY_ORDER } from "@/server/seed/collections";
import {
  planProductionSeed,
  PRODUCTION_SEED_NEXT_STEP,
  ProductionSeedBusyError,
  ProductionSeedFailedError,
  ProductionSeedRefusedError,
  runProductionSeed,
  verifyProductionSeed,
  type ProductionSeedPlan,
  type ProductionSeedReport,
  type ProductionVerifyReport,
} from "@/server/seed/production";
import type { DemoProgress, IntegrityCheck } from "@/server/seed/types";
import { parseSeedProductionArgs, SEED_PRODUCTION_USAGE, SeedProductionUsageError, type SeedProductionArgs } from "./lib/seed-production-args";
import { guardScriptTarget } from "./lib/target";

const SCRIPT = "marketplace:seed-production";

type CommandArgs = Exclude<SeedProductionArgs, { command: "help" }>;

const number = (value: number) => value.toLocaleString("en-IN");

function pad(text: string, width: number, right = false): string {
  return right ? text.padStart(width) : text.padEnd(width);
}

/** A table of per-collection counts; collections that are zero in every column are left out. */
function printCounts(title: string, columns: readonly { header: string; counts: Record<string, number> }[]): void {
  const names = DEMO_COLLECTION_DISPLAY_ORDER.filter((name) => columns.some((column) => (column.counts[name] ?? 0) > 0));
  const rows = names.map((name) => [collectionLabel(name), ...columns.map((column) => number(column.counts[name] ?? 0))]);
  rows.push(["Total", ...columns.map((column) => number(Object.values(column.counts).reduce((sum, count) => sum + count, 0)))]);
  const headers = ["Records", ...columns.map((column) => column.header)];
  const widths = headers.map((header, index) => Math.max(header.length, ...rows.map((row) => (row[index] ?? "").length)));
  const line = (cells: readonly string[]) => cells.map((cell, index) => pad(cell, widths[index] ?? 0, index > 0)).join("  ");
  console.log(`\n${title}`);
  console.log(line(headers));
  console.log(widths.map((width) => "-".repeat(width)).join("  "));
  for (const row of rows) console.log(line(row));
}

function printChecks(checks: readonly IntegrityCheck[]): void {
  if (checks.length === 0) return;
  console.log("\nChecks");
  for (const check of checks) console.log(`  ${check.passed ? "[passed]" : "[FAILED]"} ${check.name}: ${check.details}`);
}

function printWarnings(warnings: readonly string[]): void {
  for (const warning of warnings) console.log(`\nWarning: ${warning}`);
}

function progressPrinter(): (progress: DemoProgress) => void {
  let lastStage = "";
  let lastStep = -1;
  return (progress) => {
    const step = progress.total > 0 ? Math.floor((progress.completed / progress.total) * 10) : -1;
    if (progress.stage === lastStage && step === lastStep) return;
    lastStage = progress.stage;
    lastStep = step;
    console.log(progress.total > 0 ? `  ${progress.stage}: ${number(progress.completed)} of ${number(progress.total)}` : `  ${progress.stage}`);
  };
}

/** The --yes command matching this dry run (NODE_ENV=production is part of it on production). */
function seedCommand(args: CommandArgs, mode: ProductionSeedPlan["target"]["mode"]): string {
  const anchor = args.anchor ? ` --anchor ${args.anchor.toISOString()}` : "";
  const seed = args.seed !== null ? ` --seed ${args.seed}` : "";
  const remote = args.allowRemote ? " --allow-remote" : "";
  const environment = mode === "production" ? "NODE_ENV=production " : "";
  return `${environment}pnpm marketplace:seed-production${remote} --confirm-database ${args.confirmDatabase} --yes --actor ${args.actor ?? "<super admin email>"}${seed}${anchor}`;
}

function printPlan(plan: ProductionSeedPlan, args: CommandArgs): void {
  console.log(`\n[${SCRIPT}] Dry run: nothing was written.`);
  if (plan.status === "already-seeded" && plan.batch) {
    console.log(`Already seeded: batch ${plan.batch.batchId} is complete (attempt ${plan.attempt}, seed ${plan.seed}, anchor ${plan.anchorAt}).`);
    printCounts("Sample records", [
      { header: "Recorded", counts: plan.planned },
      { header: "Stored", counts: plan.stored },
    ]);
    printWarnings(plan.warnings);
    console.log(`\nNothing to do. ${PRODUCTION_SEED_NEXT_STEP}`);
    return;
  }
  if (plan.status === "would-resume" && plan.batch) {
    const stored = Object.values(plan.stored).reduce((sum, count) => sum + count, 0);
    const planned = Object.values(plan.planned).reduce((sum, count) => sum + count, 0);
    const digest = plan.digestMatches === null ? "no world recorded yet" : plan.digestMatches ? "the world matches the first attempt" : "the world differs, but nothing is stored yet";
    console.log(
      `Would resume batch ${plan.batch.batchId} (${plan.batch.status}), attempt ${plan.attempt}: ${number(stored)} of ${number(planned)} records present; ${digest}.`,
    );
    if (plan.batch.error) console.log(`Last error: ${plan.batch.error}`);
  } else {
    const anchor = args.anchor ? plan.anchorAt : `${plan.anchorAt} (without --anchor, a real run anchors at the moment it starts)`;
    console.log(`Would create a new batch (its id is assigned when seeding), attempt 1, seed ${plan.seed}, anchor ${anchor}.`);
  }
  printCounts("Sample records", [
    { header: "Planned", counts: plan.planned },
    { header: "Stored", counts: plan.stored },
  ]);
  if (plan.digest) console.log(`\nWorld digest${plan.status === "would-create" ? " (provisional: record ids depend on the batch id)" : ""}: ${plan.digest}`);
  printChecks(plan.checks);
  printWarnings(plan.warnings);
  console.log(`\nNext step: ${seedCommand(args, plan.target.mode)}`);
}

function printSeedReport(report: ProductionSeedReport): void {
  if (report.status === "already-seeded") {
    console.log(`\n[${SCRIPT}] Already seeded: batch ${report.batchId} is complete (attempt ${report.attempt}, seed ${report.seed}, anchor ${report.anchorAt}). Nothing was written.`);
    printCounts("Sample records", [{ header: "Recorded", counts: report.planned }]);
    printWarnings(report.warnings);
    console.log(`\nNext step: ${PRODUCTION_SEED_NEXT_STEP}`);
    return;
  }
  console.log(
    `\n[${SCRIPT}] ${report.resumed ? "Resumed and completed" : "Seeded"} batch ${report.batchId} (attempt ${report.attempt}, seed ${report.seed}, anchor ${report.anchorAt}) in ${(report.durationMs / 1000).toFixed(1)} s.`,
  );
  printCounts("Sample records", [
    { header: "Planned", counts: report.planned },
    { header: "Inserted", counts: report.inserted },
    { header: "Skipped", counts: report.skipped },
  ]);
  if (report.digest) console.log(`\nWorld digest: ${report.digest}`);
  printChecks(report.checks);
  printWarnings(report.warnings);
  console.log(`\nNext step: ${PRODUCTION_SEED_NEXT_STEP}`);
}

function printVerifyReport(report: ProductionVerifyReport): void {
  if (report.batch) {
    console.log(`\n[${SCRIPT}] Batch ${report.batch.batchId}: ${report.batch.status}, ${report.batch.attempts} attempt(s), seed ${report.batch.seed}, anchor ${report.batch.anchorAt ?? "none"}.`);
    printCounts("Sample records", [
      { header: "Recorded", counts: report.batch.counts },
      { header: "Stored", counts: report.stored },
    ]);
  }
  printChecks(report.checks);
  console.log(report.ok ? "\nAll checks passed." : "\nSome checks failed.");
}

async function dispatch(args: CommandArgs): Promise<boolean> {
  const common = { confirmDatabase: args.confirmDatabase, seed: args.seed ?? undefined, anchor: args.anchor ?? undefined };
  switch (args.command) {
    case "dry-run": {
      printPlan(await planProductionSeed({ ...common, actorEmail: args.actor ?? undefined }), args);
      return true;
    }
    case "seed": {
      if (!args.actor) throw new SeedProductionUsageError("--yes needs --actor <email of an active super admin>.");
      console.log(`\n[${SCRIPT}] Seeding (insert only).`);
      printSeedReport(await runProductionSeed({ ...common, actorEmail: args.actor, onProgress: progressPrinter() }));
      return true;
    }
    case "verify": {
      const report = await verifyProductionSeed({ confirmDatabase: args.confirmDatabase });
      printVerifyReport(report);
      return report.ok;
    }
  }
}

function describeError(error: unknown): string {
  if (isAppError(error) && error.fieldErrors) {
    return `${error.message}${Object.entries(error.fieldErrors).map(([field, messages]) => `\n  ${field}: ${messages.join(" ")}`).join("")}`;
  }
  return error instanceof Error ? error.message : String(error);
}

async function main(): Promise<void> {
  let args: SeedProductionArgs;
  try {
    args = parseSeedProductionArgs(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof SeedProductionUsageError)) throw error;
    console.error(`[${SCRIPT}] ${error.message}\n\n${SEED_PRODUCTION_USAGE}`);
    process.exitCode = 2;
    return;
  }
  if (args.command === "help") {
    console.log(SEED_PRODUCTION_USAGE);
    return;
  }
  try {
    // Exits 2 for a remote database without --allow-remote and NODE_ENV=production; a connection string it cannot read is refused below (exit 2).
    guardScriptTarget(SCRIPT, { remoteAllowed: true });
    await connectDB();
    const target = await assertProductionSeedTarget({ confirmDatabase: args.confirmDatabase });
    console.log(`[${SCRIPT}] target: ${target.target}, mode: ${target.mode}`);
    process.exitCode = (await dispatch(args)) ? 0 : 1;
  } catch (error) {
    if (error instanceof ProductionSafetyError || error instanceof SeedProductionUsageError) {
      console.error(`\n[${SCRIPT}] ${error.message}`);
      process.exitCode = 2;
    } else if (error instanceof ProductionSeedRefusedError || error instanceof ProductionSeedFailedError) {
      printChecks(error.checks);
      console.error(`\n[${SCRIPT}] ${error.message}`);
      process.exitCode = 1;
    } else if (error instanceof ProductionSeedBusyError) {
      console.error(`\n[${SCRIPT}] ${error.message} (batch ${error.batchId})`);
      process.exitCode = 1;
    } else {
      console.error(`\n[${SCRIPT}] ${describeError(error)}`);
      process.exitCode = 1;
    }
  } finally {
    await disconnectDB();
  }
}

void main();
