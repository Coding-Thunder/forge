import { describe, expect, it } from "vitest";
import { parseSeedProductionArgs, SeedProductionUsageError } from "../../../scripts/lib/seed-production-args";

/**
 * Arguments of `pnpm marketplace:seed-production` (scripts/lib/seed-production-args.ts),
 * without a database: a dry run by default, --yes needs --actor, every
 * mode needs --confirm-database, and there are no quantity, profile or
 * showcase flags.
 */

const NOW = new Date("2026-12-15T10:00:00.000Z");
const parse = (...argv: string[]) => parseSeedProductionArgs(argv, NOW);

function usageError(argv: string[]): string {
  try {
    parseSeedProductionArgs(argv, NOW);
  } catch (error) {
    expect(error).toBeInstanceOf(SeedProductionUsageError);
    return (error as Error).message;
  }
  throw new Error(`no usage error for ${argv.join(" ")}`);
}

describe("parseSeedProductionArgs", () => {
  it("is a dry run unless --yes is given", () => {
    expect(parse("--confirm-database", "forge")).toEqual({
      command: "dry-run",
      confirmDatabase: "forge",
      actor: null,
      seed: null,
      anchor: null,
      allowRemote: false,
    });
    expect(parse("--confirm-database=forge", "--actor", "owner@forge.test")).toMatchObject({ command: "dry-run", actor: "owner@forge.test" });
  });

  it("seeds with --yes and --actor, verifies with --verify-only", () => {
    expect(parse("--confirm-database", "forge_prod", "--yes", "--actor=owner@forge.test", "--allow-remote")).toEqual({
      command: "seed",
      confirmDatabase: "forge_prod",
      actor: "owner@forge.test",
      seed: null,
      anchor: null,
      allowRemote: true,
    });
    expect(parse("--verify-only", "--confirm-database", "forge")).toMatchObject({ command: "verify", confirmDatabase: "forge" });
    expect(parse("--", "--confirm-database", "forge")).toMatchObject({ command: "dry-run" });
    expect(parse("--help")).toEqual({ command: "help" });
  });

  it("requires --confirm-database in every mode", () => {
    expect(usageError([])).toMatch(/--confirm-database <name> is required/);
    expect(usageError(["--yes", "--actor", "owner@forge.test"])).toMatch(/--confirm-database/);
    expect(usageError(["--verify-only"])).toMatch(/--confirm-database/);
    expect(usageError(["--confirm-database"])).toMatch(/--confirm-database needs a value/);
    expect(usageError(["--confirm-database", "--yes"])).toMatch(/needs a value/);
    expect(usageError(["--confirm-database="])).toMatch(/needs a value/);
  });

  it("requires --actor with --yes and refuses mixed modes", () => {
    expect(usageError(["--confirm-database", "forge", "--yes"])).toMatch(/--yes needs --actor/);
    expect(usageError(["--confirm-database", "forge", "--yes", "--verify-only", "--actor", "a@b.test"])).toMatch(/either --yes or --verify-only/);
    expect(usageError(["--confirm-database", "forge", "--verify-only", "--seed", "7"])).toMatch(/--verify-only takes only/);
    expect(usageError(["--confirm-database", "forge", "--verify-only", "--actor", "a@b.test"])).toMatch(/--verify-only takes only/);
  });

  it("refuses unknown flags, positional arguments, repeated flags and values on switches", () => {
    expect(usageError(["--confirm-database", "forge", "--freelancers", "10"])).toMatch(/Unknown option "--freelancers"/);
    expect(usageError(["--confirm-database", "forge", "--profile=dev"])).toMatch(/Unknown option "--profile"/);
    expect(usageError(["--confirm-database", "forge", "--showcase"])).toMatch(/Unknown option "--showcase"/);
    expect(usageError(["--confirm-database", "forge", "--discard-incomplete", "x"])).toMatch(/Unknown option/);
    expect(usageError(["seed", "--confirm-database", "forge"])).toMatch(/Unexpected argument "seed"/);
    expect(usageError(["--confirm-database", "a", "--confirm-database", "b"])).toMatch(/more than once/);
    expect(usageError(["--confirm-database", "forge", "--yes=true", "--actor", "a@b.test"])).toMatch(/takes no value/);
  });

  it("parses --seed as a whole number", () => {
    expect(parse("--confirm-database", "forge", "--seed", "20261211")).toMatchObject({ seed: 20261211 });
    expect(parse("--confirm-database", "forge", "--seed=0")).toMatchObject({ seed: 0 });
    expect(usageError(["--confirm-database", "forge", "--seed", "-1"])).toMatch(/--seed needs a whole number/);
    expect(usageError(["--confirm-database", "forge", "--seed", "1.5"])).toMatch(/--seed needs a whole number/);
    expect(usageError(["--confirm-database", "forge", "--seed", "abc"])).toMatch(/--seed needs a whole number/);
  });

  it("parses --anchor as a date (noon in India) or an ISO date-time, never in the future", () => {
    expect(parse("--confirm-database", "forge", "--anchor", "2026-12-01")).toMatchObject({ anchor: new Date("2026-12-01T06:30:00.000Z") });
    expect(parse("--confirm-database", "forge", "--anchor=2026-12-10T08:00:00Z")).toMatchObject({ anchor: new Date("2026-12-10T08:00:00.000Z") });
    expect(parse("--confirm-database", "forge", "--anchor", "2026-12-15T15:30:00+05:30")).toMatchObject({ anchor: new Date("2026-12-15T10:00:00.000Z") });
    expect(usageError(["--confirm-database", "forge", "--anchor", "2026-12-16"])).toMatch(/lies in the future/);
    expect(usageError(["--confirm-database", "forge", "--anchor", "2026-02-30"])).toMatch(/not a calendar date/);
    expect(usageError(["--confirm-database", "forge", "--anchor", "Dec 1"])).toMatch(/--anchor needs a date/);
    expect(usageError(["--confirm-database", "forge", "--anchor", "2026-12-01T08:00:00"])).toMatch(/--anchor needs a date/);
  });
});
