import "server-only";
import mongoose from "mongoose";
import { env } from "@/lib/env";
import { connectDB } from "@/server/db/connect";
import {
  describeDatabaseTarget,
  formatDatabaseTarget,
  isLoopbackHost,
  type DatabaseTarget,
} from "@/server/db/target";
import { ProductionSafetyError } from "@/server/errors";
import { logger } from "@/server/logger";

export { ProductionSafetyError, describeDatabaseTarget, formatDatabaseTarget, isLoopbackHost, type DatabaseTarget };

/**
 * Production-data safety guards.
 *
 * Owner decision (2026-12-11): destructive operations, demo seeding and
 * database resets must never target a production database. There is
 * deliberately NO override flag for `assertSafeForDestructiveOperation`.
 *
 * Three independent checks protect a production database:
 * 1. Host: destructive operations run only against loopback hosts
 *    (127.0.0.0/8, localhost, ::1). `mongodb+srv://` is never local.
 * 2. Marker: every database carries an environment marker in the `forgeMeta`
 *    collection. `pnpm db:init` marks the local dev database "development";
 *    a production server marks its database "production" at startup. A
 *    "production" marker is permanent: it can never be changed back, so even a
 *    production database tunnelled to localhost stays protected.
 * 3. Runtime: destructive operations refuse to run when NODE_ENV is
 *    "production" (except the explicit local production-build test mode, which
 *    still requires checks 1 and 2 to pass).
 *
 * `connectDB()` adds two process-wide checks: development, test and local
 * production-build processes connect only to loopback databases, and refuse a
 * database marked "production" at all.
 *
 * The production marketplace seed, which only inserts labelled sample
 * records (owner decision 2026-12-15), has its own narrower guard,
 * `assertProductionSeedTarget`; it is not an exception to the checks above.
 *
 * Never print a full connection string: credentials live in it. Use
 * `formatDatabaseTarget()`, which keeps only scheme, hosts and database name.
 * Thrown messages name no hosts; the detailed target goes to the server log.
 */

export type DatabaseEnvironment = "development" | "production";

/**
 * Per-file Vitest databases (tests/setup/test-env.ts) start with this prefix.
 * Under NODE_ENV=test, a local database with this prefix counts as a
 * development database without a marker.
 */
export const EPHEMERAL_TEST_DATABASE_PREFIX = "forge_test_";

/** Target described by the configured environment (before connecting). */
export function configuredDatabaseTarget(): DatabaseTarget {
  const { MONGODB_URI, MONGODB_DB_NAME } = env();
  return describeDatabaseTarget(MONGODB_URI, MONGODB_DB_NAME ?? null);
}

interface ClientHostOptions {
  hosts?: Array<{ host?: string; port?: number; socketPath?: string }>;
  srvHost?: string;
}

/**
 * Target of the LIVE Mongoose connection (what we are really connected to),
 * read from the driver's resolved options rather than from configuration.
 */
async function liveDatabaseTarget(): Promise<DatabaseTarget> {
  await connectDB();
  const connection = mongoose.connection;
  const options = connection.getClient().options as unknown as ClientHostOptions;
  const database = connection.db?.databaseName ?? null;
  if (options.srvHost) {
    return { scheme: "mongodb+srv", hosts: [options.srvHost], database, loopbackOnly: false };
  }
  const hosts = (options.hosts ?? []).map((address) =>
    address.socketPath ? `unix:${address.socketPath}` : `${address.host ?? ""}:${address.port ?? 27017}`,
  );
  const loopbackOnly =
    hosts.length > 0 && hosts.every((host) => host.startsWith("unix:") || isLoopbackHost(host));
  return { scheme: "mongodb", hosts, database, loopbackOnly };
}

const META_COLLECTION = "forgeMeta";
const MARKER_ID = "environment";

interface EnvironmentMarker {
  _id: string;
  environment: DatabaseEnvironment;
  setAt: Date;
  setBy: string;
}

async function metaCollection() {
  await connectDB();
  const db = mongoose.connection.db;
  if (!db) throw new ProductionSafetyError("No database connection is available.");
  return db.collection<EnvironmentMarker>(META_COLLECTION);
}

export async function readDatabaseEnvironmentMarker(): Promise<DatabaseEnvironment | null> {
  const marker = await (await metaCollection()).findOne({ _id: MARKER_ID });
  return marker?.environment ?? null;
}

/**
 * Set the environment marker. "production" is permanent. "development" may
 * only be set on a loopback database that is not already marked production.
 */
export async function markDatabaseEnvironment(environment: DatabaseEnvironment, setBy: string): Promise<void> {
  const collection = await metaCollection();
  const existing = await collection.findOne({ _id: MARKER_ID });
  if (existing?.environment === environment) return;
  if (existing?.environment === "production") {
    throw new ProductionSafetyError("This database is marked as production. That marker is permanent and cannot be changed.");
  }
  if (environment === "development") {
    const target = await liveDatabaseTarget();
    if (!target.loopbackOnly) {
      throw new ProductionSafetyError("Only a local (loopback) database can be marked as a development database.");
    }
  }
  const filter = existing ? { _id: MARKER_ID, environment: existing.environment } : { _id: MARKER_ID };
  await collection.updateOne(filter, { $set: { environment, setAt: new Date(), setBy } }, { upsert: !existing });
  logger.info("db.environment_marked", { environment, setBy });
}

/**
 * Mark the CURRENT database as the local development database (`pnpm db:init`,
 * E2E global setup). Refuses non-local targets and databases marked
 * production. An unmarked database that already holds non-demo accounts could
 * be a copy of production or a tunnel to it, so it is marked only when the
 * operator confirms explicitly (`pnpm db:init --confirm-development-database`).
 */
export async function markLocalDevelopmentDatabase(
  setBy: string,
  options: { confirmExistingData?: boolean } = {},
): Promise<"already-marked" | "marked"> {
  const marker = await readDatabaseEnvironmentMarker();
  if (marker === "development") return "already-marked";
  if (marker === "production") {
    throw new ProductionSafetyError("This database is marked as production. That marker is permanent and cannot be changed.");
  }
  const target = await liveDatabaseTarget();
  if (!target.loopbackOnly) {
    throw new ProductionSafetyError("Only a local (loopback) database can be marked as a development database.");
  }
  const db = mongoose.connection.db;
  if (!db) throw new ProductionSafetyError("No database connection is available.");
  const existingAccounts = await db.collection("users").countDocuments({ isDemo: { $ne: true } }, { limit: 1 });
  if (existingAccounts > 0 && !options.confirmExistingData) {
    throw new ProductionSafetyError(
      "This local database has no environment marker but already holds accounts that are not demo accounts, so it could be a copy of production. If it is your development database, run `pnpm db:init --confirm-development-database` once.",
    );
  }
  await markDatabaseEnvironment("development", setBy);
  return "marked";
}

export type DestructiveOperationSafety =
  | { allowed: true; target: string }
  | { allowed: false; reason: string };

/**
 * Non-throwing form of the guard, for UI that must explain why demo tools are
 * unavailable (the admin demo-data page). `reason` names no hosts.
 */
export async function checkDestructiveOperationSafety(): Promise<DestructiveOperationSafety> {
  const settings = env();
  if (settings.NODE_ENV === "production" && !settings.FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION) {
    return { allowed: false, reason: "the server is running in production mode" };
  }
  const target = await liveDatabaseTarget();
  if (!target.loopbackOnly) {
    logger.warn("db.destructive_operation_target", { target: formatDatabaseTarget(target) });
    return { allowed: false, reason: "the database is not local" };
  }
  const marker = await readDatabaseEnvironmentMarker();
  if (marker === "production") return { allowed: false, reason: "the database is marked as production" };
  if (marker !== "development") {
    const ephemeralTestDatabase =
      settings.NODE_ENV === "test" && (target.database ?? "").startsWith(EPHEMERAL_TEST_DATABASE_PREFIX);
    if (!ephemeralTestDatabase) {
      return {
        allowed: false,
        reason:
          "the database is not marked as a development database (run pnpm db:init against the local dev database first)",
      };
    }
  }
  return { allowed: true, target: formatDatabaseTarget(target) };
}

/**
 * Throws ProductionSafetyError unless the CURRENT connection is a local
 * development (or ephemeral test) database. Call it at the start of every
 * destructive operation: demo seed/generate/reset, collection drops, test or
 * E2E database resets. No flag or environment variable can bypass it.
 */
export async function assertSafeForDestructiveOperation(operation: string): Promise<void> {
  const safety = await checkDestructiveOperationSafety();
  if (!safety.allowed) {
    logger.error("db.destructive_operation_refused", { operation, reason: safety.reason });
    throw new ProductionSafetyError(
      `Refusing to run "${operation}": ${safety.reason}. Demo seeding, resets and other destructive operations only run against the local development database.`,
    );
  }
  logger.info("db.destructive_operation_allowed", { operation, target: safety.target });
}

/**
 * Where the production marketplace seed may run:
 * - "production": a real production process against the database marked production;
 * - "rehearsal": any other process against a local database marked development;
 * - "test": a Vitest process against its own unmarked `forge_test_*` database.
 */
export type ProductionSeedMode = "production" | "rehearsal" | "test";

export interface ProductionSeedTarget {
  mode: ProductionSeedMode;
  /** Credential-free description of the live connection (`formatDatabaseTarget`). */
  target: string;
  /** Name of the connected database. */
  database: string;
}

/**
 * Guard of the production marketplace seed (`pnpm marketplace:seed-production`,
 * owner decision 2026-12-15). That command only inserts labelled sample
 * records, so it gets this narrower check instead of an exception to
 * `assertSafeForDestructiveOperation`, which keeps refusing production. It
 * throws ProductionSafetyError unless:
 * 1. the connected database is the one the operator named (`confirmDatabase`);
 * 2. a real production process (NODE_ENV=production without
 *    FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION) targets a database marked
 *    production; or any other process targets a local (loopback) database
 *    marked development (a rehearsal), or, under NODE_ENV=test only, an
 *    unmarked ephemeral `forge_test_*` database.
 * Every other combination is refused. No flag or environment variable
 * bypasses it. The reasons name databases but never hosts.
 */
export async function assertProductionSeedTarget(options: { confirmDatabase: string }): Promise<ProductionSeedTarget> {
  const settings = env();
  const live = await liveDatabaseTarget();
  const database = live.database ?? "";
  const target = formatDatabaseTarget(live);
  const refuse = (reason: string): never => {
    logger.error("db.production_seed_refused", { reason, target });
    throw new ProductionSafetyError(`Refusing to seed the marketplace: ${reason}`);
  };

  if (!options.confirmDatabase || options.confirmDatabase !== database) {
    refuse(`--confirm-database names "${options.confirmDatabase}", but the connected database is "${database || "(none)"}".`);
  }
  const marker = await readDatabaseEnvironmentMarker();
  let mode: ProductionSeedMode;
  if (settings.NODE_ENV === "production" && !settings.FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION) {
    if (marker === "development") refuse("the database is marked as a development database, and a production process seeds only the production database.");
    if (marker !== "production") refuse("the database is not marked as production yet (run NODE_ENV=production pnpm db:init --allow-remote against it first).");
    mode = "production";
  } else {
    if (!live.loopbackOnly) refuse("the database is not local, and only a production process may seed a remote database.");
    if (marker === "production") refuse("the database is marked as production, and this is not a production process.");
    if (marker === "development") {
      mode = "rehearsal";
    } else if (settings.NODE_ENV === "test" && database.startsWith(EPHEMERAL_TEST_DATABASE_PREFIX)) {
      mode = "test";
    } else {
      mode = refuse("the database is not marked as a development database (run pnpm db:init against the local development database first).");
    }
  }
  logger.info("db.production_seed_target", { mode, target });
  return { mode, target, database };
}

/**
 * For production servers (called from instrumentation at startup): marks the
 * database "production" if unmarked, and refuses to start against a database
 * marked "development". Connectivity failures are logged and retried at the
 * next start; they do not stop the server.
 */
export async function ensureProductionMarkerAtStartup(): Promise<void> {
  const settings = env();
  if (settings.NODE_ENV !== "production" || settings.FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION) return;
  let marker: DatabaseEnvironment | null;
  try {
    marker = await readDatabaseEnvironmentMarker();
  } catch (error) {
    if (error instanceof ProductionSafetyError) throw error;
    logger.warn("db.environment_marker_unavailable", { error });
    return;
  }
  if (marker === "development") {
    throw new ProductionSafetyError("A production server must not run against a database marked as development.");
  }
  if (marker === null) await markDatabaseEnvironment("production", "production-server-startup");
}
