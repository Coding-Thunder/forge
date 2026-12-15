// Database-target guard for CLI scripts: prints where a script will run (no credentials) and stops it on non-local targets.
// Inputs: the script name, whether the script may ever run remotely, the --allow-remote flag, NODE_ENV and MONGODB_URI/MONGODB_DB_NAME via env().
// Outputs: one console line describing the target; exits with code 2 when the target is refused.
import { env } from "@/lib/env";
import { configuredDatabaseTarget, formatDatabaseTarget, type DatabaseTarget } from "@/server/db/safety";

export function hasFlag(name: string): boolean {
  return process.argv.slice(2).includes(name);
}

/**
 * - Local (loopback) targets always pass.
 * - Scripts with `remoteAllowed: false` (demo seed/reset/generate) never run
 *   against a non-local database, whatever flags are given.
 * - Scripts with `remoteAllowed: true` (db:init, admin:bootstrap,
 *   maintenance:run, marketplace:seed-production) need an explicit
 *   --allow-remote AND NODE_ENV=production for a non-local target (connectDB
 *   refuses remote databases in every other process). That path exists for a
 *   future, deliberate production deployment by the operator in the hosting
 *   environment; it must never be used during development or by automated
 *   agents.
 * - marketplace:seed-production (owner decision 2026-12-15) only inserts
 *   labelled sample records and adds its own guard after connecting
 *   (`assertProductionSeedTarget`: --confirm-database must name the connected
 *   database, and a production process seeds only a database marked
 *   production). The demo:* scripts stay local only.
 */
export function guardScriptTarget(scriptName: string, options: { remoteAllowed: boolean }): DatabaseTarget {
  const target = configuredDatabaseTarget();
  console.log(`[${scriptName}] database: ${formatDatabaseTarget(target)} (${target.loopbackOnly ? "local" : "REMOTE"})`);
  if (target.loopbackOnly) return target;

  if (!options.remoteAllowed) {
    console.error(
      `[${scriptName}] Refusing to run against a non-local database. This script only runs against the local development database (pnpm db:dev).`,
    );
    process.exit(2);
  }
  if (!hasFlag("--allow-remote")) {
    console.error(
      `[${scriptName}] Refusing to run against a non-local database without --allow-remote. For development, point MONGODB_URI at the local database (pnpm db:dev).`,
    );
    process.exit(2);
  }
  if (env().NODE_ENV !== "production") {
    console.error(
      `[${scriptName}] Remote databases are only used by production processes. Run this in the production environment with NODE_ENV=production.`,
    );
    process.exit(2);
  }
  console.warn(`[${scriptName}] --allow-remote given: running against a REMOTE database.`);
  return target;
}
