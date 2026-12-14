// What: manages the labelled demo data set: seed it, generate an additional batch, verify its integrity or reset it (local development database only).
// Inputs: a command and flags: seed [--freelancers N --clients N --jobs N --proposals N --contracts N --reviews N --messages N --portfolio-projects N --notifications N --seed N --anchor YYYY-MM-DD], generate --jobs N --freelancers N --clients N [--seed N], verify, reset --yes; MONGODB_URI / MONGODB_DB_NAME from .env.local.
// Outputs: progress lines and a summary table on stdout; exit code 0 on success, 1 on failure or a failed check, 2 when the database target is refused.
import { connectDB, disconnectDB } from "@/server/db/connect";
import { isAppError } from "@/server/errors";
import { generateAdditionalDemoData, resetDemoData, seedDemoData, verifyDemoData } from "@/server/seed";
import type { DemoProgress, IntegrityReport, ResetReport, SeedQuantities, SeedReport } from "@/server/seed";
import { guardScriptTarget, hasFlag } from "./lib/target";

const COMMANDS = ["seed", "generate", "verify", "reset"] as const;
type Command = (typeof COMMANDS)[number];

const SEED_FLAGS: Record<string, keyof SeedQuantities> = {
  "--freelancers": "freelancers",
  "--clients": "clients",
  "--jobs": "jobs",
  "--proposals": "proposals",
  "--contracts": "contracts",
  "--reviews": "reviews",
  "--messages": "messages",
  "--portfolio-projects": "portfolioProjects",
  "--notifications": "notifications",
};

const USAGE = [
  "Usage:",
  "  pnpm demo:seed [--freelancers N] [--clients N] [--jobs N] [--proposals N] [--contracts N] [--reviews N] [--messages N] [--portfolio-projects N] [--notifications N] [--seed N] [--anchor YYYY-MM-DD]",
  "  pnpm demo:generate --jobs N --freelancers N --clients N [--seed N]",
  "  pnpm demo:verify",
  "  pnpm demo:reset --yes",
].join("\n");

class UsageError extends Error {}

function isCommand(value: string | undefined): value is Command {
  return COMMANDS.some((command) => command === value);
}

/** `--name N` or `--name=N`. */
function flagValue(args: readonly string[], name: string): string | undefined {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (arg === name) return args[index + 1];
    if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
  }
  return undefined;
}

function wholeNumber(args: readonly string[], name: string): number | undefined {
  const raw = flagValue(args, name);
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw)) throw new UsageError(`${name} needs a whole number (got "${raw}").`);
  return Number(raw);
}

function anchorDate(args: readonly string[]): Date | undefined {
  const raw = flagValue(args, "--anchor");
  if (raw === undefined) return undefined;
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T12:00:00+05:30` : raw);
  if (Number.isNaN(date.getTime())) throw new UsageError(`--anchor needs a date such as 2026-12-01 (got "${raw}").`);
  return date;
}

function pad(text: string, width: number, right = false): string {
  return right ? text.padStart(width) : text.padEnd(width);
}

function printTable(title: string, rows: readonly (readonly [string, string])[]): void {
  const width = Math.max(...rows.map(([label]) => label.length), 10);
  const valueWidth = Math.max(...rows.map(([, value]) => value.length), 5);
  console.log(`\n${title}`);
  console.log(`${"-".repeat(width)}  ${"-".repeat(valueWidth)}`);
  for (const [label, value] of rows) console.log(`${pad(label, width)}  ${pad(value, valueWidth, true)}`);
}

const number = (value: number) => value.toLocaleString("en-IN");

function progressPrinter(): (progress: DemoProgress) => void {
  let lastStage = "";
  let lastPercent = -1;
  return (progress) => {
    const percent = progress.total > 0 ? Math.floor((progress.completed / progress.total) * 10) * 10 : -1;
    if (progress.stage === lastStage && percent === lastPercent) return;
    lastStage = progress.stage;
    lastPercent = percent;
    console.log(progress.total > 0 ? `  ${progress.stage}: ${number(progress.completed)} of ${number(progress.total)}` : `  ${progress.stage}`);
  };
}

function printSeedReport(report: SeedReport): void {
  printTable(`${report.kind === "SEED" ? "Seeded" : "Generated"} batch ${report.batchId} (seed ${report.seed})`, [
    ...Object.entries(report.counts).map(([name, count]) => [name, number(count)] as const),
    ["total", number(report.total)],
    ["duration", `${(report.durationMs / 1000).toFixed(1)} s`],
    ["anchor", report.anchorAt],
  ]);
  if (report.showcase) console.log(`\nShowcase accounts: ${report.showcase.freelancerEmail}, ${report.showcase.clientEmail}`);
  if (report.sampleJobTitles.length > 0) console.log(`\nFirst jobs:\n${report.sampleJobTitles.map((title, index) => `  ${index + 1}. ${title}`).join("\n")}`);
}

function printVerifyReport(report: IntegrityReport): void {
  printTable("Demo records", Object.entries(report.counts).map(([name, count]) => [name, number(count)] as const));
  printTable(
    `Integrity checks (${(report.durationMs / 1000).toFixed(1)} s)`,
    report.checks.map((check) => [check.name, check.passed ? "passed" : "FAILED"] as const),
  );
  for (const check of report.checks) console.log(`\n${check.passed ? "[passed]" : "[FAILED]"} ${check.name}: ${check.details}`);
  console.log(report.ok ? "\nAll checks passed." : "\nSome checks failed.");
}

function printResetReport(report: ResetReport): void {
  printTable("Deleted demo records", [
    ...Object.entries(report.counts).map(([name, count]) => [name, number(count)] as const),
    ["total", number(report.total)],
    ["real saved jobs removed", number(report.realSavedJobsRemoved)],
    ["real notifications removed", number(report.realNotificationsRemoved)],
    ["files removed", number(report.filesRemoved)],
    ["batches marked reset", number(report.batchesReset)],
    ["duration", `${(report.durationMs / 1000).toFixed(1)} s`],
  ]);
}

async function run(command: Command, args: readonly string[]): Promise<boolean> {
  switch (command) {
    case "seed": {
      const quantities: Partial<SeedQuantities> = {};
      for (const [flag, key] of Object.entries(SEED_FLAGS)) {
        const value = wholeNumber(args, flag);
        if (value !== undefined) quantities[key] = value;
      }
      const report = await seedDemoData({ ...quantities, seed: wholeNumber(args, "--seed"), anchorDate: anchorDate(args), onProgress: progressPrinter() });
      printSeedReport(report);
      return true;
    }
    case "generate": {
      const report = await generateAdditionalDemoData({
        jobs: wholeNumber(args, "--jobs"),
        freelancers: wholeNumber(args, "--freelancers"),
        clients: wholeNumber(args, "--clients"),
        seed: wholeNumber(args, "--seed"),
        anchorDate: anchorDate(args),
        onProgress: progressPrinter(),
      });
      printSeedReport(report);
      return true;
    }
    case "verify": {
      const report = await verifyDemoData();
      printVerifyReport(report);
      return report.ok;
    }
    case "reset": {
      if (!hasFlag("--yes")) throw new UsageError("Resetting deletes every demo record. Run it again with --yes to confirm.");
      const report = await resetDemoData({ confirm: true });
      printResetReport(report);
      return true;
    }
  }
}

function describeError(error: unknown): string {
  if (isAppError(error)) {
    const fields = error.fieldErrors ? Object.entries(error.fieldErrors).map(([field, messages]) => `\n  ${field}: ${messages.join(" ")}`).join("") : "";
    return `${error.message}${fields}`;
  }
  return error instanceof Error ? error.message : String(error);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (!isCommand(command)) {
    console.error(`${command ? `Unknown command "${command}".\n` : ""}${USAGE}`);
    process.exitCode = 1;
    return;
  }
  guardScriptTarget(`demo:${command}`, { remoteAllowed: false });
  try {
    await connectDB();
    const ok = await run(command, args);
    process.exitCode = ok ? 0 : 1;
  } catch (error) {
    console.error(`\n[demo:${command}] ${error instanceof UsageError ? `${error.message}\n${USAGE}` : describeError(error)}`);
    process.exitCode = 1;
  } finally {
    await disconnectDB();
  }
}

void main();
