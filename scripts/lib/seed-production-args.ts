// What: parses the arguments of pnpm marketplace:seed-production (pure: no database, no environment, no output).
// Inputs: the arguments after the script name (process.argv.slice(2)) and the current time (anchors may not lie in the future).
// Outputs: the parsed command (dry run, seed, verify or help), or a SeedProductionUsageError naming what is wrong (the CLI exits 2).

export const SEED_PRODUCTION_USAGE = [
  "Usage:",
  "  pnpm marketplace:seed-production --confirm-database <name> [--actor <super admin email>] [--seed N] [--anchor YYYY-MM-DD]",
  "      Dry run: checks everything and prints the plan. Writes nothing.",
  "  pnpm marketplace:seed-production --confirm-database <name> --yes --actor <super admin email> [--seed N] [--anchor YYYY-MM-DD]",
  "      Seeds the sample marketplace (or resumes an interrupted run). Only inserts labelled sample records.",
  "  pnpm marketplace:seed-production --confirm-database <name> --verify-only",
  "      Runs the checks on the existing sample batch. Writes nothing.",
  "",
  "  --confirm-database  the name of the database the command connects to (required).",
  "  --allow-remote      required for a remote database, with NODE_ENV=production (operator only).",
  "  --seed, --anchor    only for a new batch; a resumed batch keeps its own (omit them or repeat them exactly).",
].join("\n");

/** Wrong usage (exit code 2). */
export class SeedProductionUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedProductionUsageError";
  }
}

export interface SeedProductionOptions {
  confirmDatabase: string;
  /** `--actor`: required with --yes; a dry run checks it when given. */
  actor: string | null;
  seed: number | null;
  anchor: Date | null;
  allowRemote: boolean;
}

export type SeedProductionArgs =
  | { command: "help" }
  | ({ command: "dry-run" | "seed" | "verify" } & SeedProductionOptions);

const VALUE_FLAGS = ["--confirm-database", "--actor", "--seed", "--anchor"] as const;
const SWITCHES = ["--yes", "--verify-only", "--allow-remote", "--help"] as const;
type ValueFlag = (typeof VALUE_FLAGS)[number];
type Switch = (typeof SWITCHES)[number];

const isValueFlag = (name: string): name is ValueFlag => (VALUE_FLAGS as readonly string[]).includes(name);
const isSwitch = (name: string): name is Switch => (SWITCHES as readonly string[]).includes(name);

/** Anchors as in pnpm demo:seed: a date means noon in India that day; otherwise an ISO date-time. */
function parseAnchor(raw: string, now: Date): Date {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  if (!dateOnly && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(raw)) {
    throw new SeedProductionUsageError(`--anchor needs a date such as 2026-12-01 or an ISO date-time with a time zone (got "${raw}").`);
  }
  if (dateOnly && new Date(`${raw}T00:00:00Z`).toISOString().slice(0, 10) !== raw) {
    throw new SeedProductionUsageError(`--anchor ${raw} is not a calendar date.`);
  }
  const anchor = new Date(dateOnly ? `${raw}T12:00:00+05:30` : raw);
  if (Number.isNaN(anchor.getTime())) throw new SeedProductionUsageError(`--anchor ${raw} is not a valid date.`);
  if (anchor.getTime() > now.getTime() + 60_000) throw new SeedProductionUsageError(`--anchor ${raw} lies in the future; the sample marketplace is anchored at a past moment or now.`);
  return anchor;
}

function parseSeed(raw: string): number {
  if (!/^\d{1,15}$/.test(raw)) throw new SeedProductionUsageError(`--seed needs a whole number (got "${raw}").`);
  return Number(raw);
}

/**
 * `--name value` or `--name=value`. Every flag at most once; unknown flags
 * and positional arguments are refused (a lone `--`, which some pnpm versions
 * pass on, is ignored).
 */
export function parseSeedProductionArgs(argv: readonly string[], now = new Date()): SeedProductionArgs {
  const values = new Map<ValueFlag, string>();
  const switches = new Set<Switch>();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? "";
    if (arg === "--") continue;
    if (!arg.startsWith("--")) throw new SeedProductionUsageError(`Unexpected argument "${arg}".`);
    const equals = arg.indexOf("=");
    const name = equals === -1 ? arg : arg.slice(0, equals);
    if (isValueFlag(name)) {
      let value: string | undefined;
      if (equals === -1) {
        value = argv[index + 1];
        index += 1;
      } else {
        value = arg.slice(equals + 1);
      }
      if (value === undefined || value.trim() === "" || value.startsWith("--")) throw new SeedProductionUsageError(`${name} needs a value.`);
      if (values.has(name)) throw new SeedProductionUsageError(`${name} is given more than once.`);
      values.set(name, value.trim());
    } else if (isSwitch(name)) {
      if (equals !== -1) throw new SeedProductionUsageError(`${name} takes no value.`);
      if (switches.has(name)) throw new SeedProductionUsageError(`${name} is given more than once.`);
      switches.add(name);
    } else {
      throw new SeedProductionUsageError(`Unknown option "${name}". There are no options for quantities, profiles or sample sign-in accounts.`);
    }
  }
  if (switches.has("--help")) return { command: "help" };

  const confirmDatabase = values.get("--confirm-database");
  if (!confirmDatabase) throw new SeedProductionUsageError("--confirm-database <name> is required: name the database this command connects to.");
  const yes = switches.has("--yes");
  const verifyOnly = switches.has("--verify-only");
  const actor = values.get("--actor") ?? null;
  if (yes && verifyOnly) throw new SeedProductionUsageError("Use either --yes or --verify-only, not both.");
  if (verifyOnly && (actor !== null || values.has("--seed") || values.has("--anchor"))) {
    throw new SeedProductionUsageError("--verify-only takes only --confirm-database (and --allow-remote).");
  }
  if (yes && actor === null) throw new SeedProductionUsageError("--yes needs --actor <email of an active super admin>.");
  const rawSeed = values.get("--seed");
  const rawAnchor = values.get("--anchor");
  return {
    command: yes ? "seed" : verifyOnly ? "verify" : "dry-run",
    confirmDatabase,
    actor,
    seed: rawSeed === undefined ? null : parseSeed(rawSeed),
    anchor: rawAnchor === undefined ? null : parseAnchor(rawAnchor, now),
    allowRemote: switches.has("--allow-remote"),
  };
}
