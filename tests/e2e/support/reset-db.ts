// What: empties the E2E database (forge_e2e on the local dev MongoDB) for a fresh Playwright run: drops every collection except the forgeMeta environment marker, after the production-data guards pass.
// Inputs: ONLY the explicit E2E environment (tests/e2e/support/env.ts) passed by the global setup: MONGODB_URI must be exactly the E2E URI and MONGODB_DB_NAME exactly forge_e2e; no .env files, never --allow-remote.
// Outputs: progress lines on stdout; exit code 0 on success, 1 on failure, 2 when the target is refused (nothing is touched then).
import mongoose from "mongoose";
import { env } from "@/lib/env";
import { connectDB, disconnectDB } from "@/server/db/connect";
import {
  assertSafeForDestructiveOperation,
  markLocalDevelopmentDatabase,
  ProductionSafetyError,
  readDatabaseEnvironmentMarker,
} from "@/server/db/safety";
import { isAppError } from "@/server/errors";
import { guardScriptTarget } from "../../../scripts/lib/target";
import { E2E_DB_NAME, isE2eAccountEmail } from "./constants";
import { e2eTargetProblem } from "./env";

type Db = mongoose.mongo.Db;

const SCRIPT = "e2e:reset-db";
const MARKED_BY = "tests/e2e global setup";
/** Kept so the database stays marked "development" between the drop and db:init. */
const KEEP_COLLECTIONS = new Set(["forgeMeta"]);

/** Exit code 2: the target was refused before anything was touched. */
class TargetRefused extends Error {}

function say(line: string): void {
  process.stdout.write(`[${SCRIPT}] ${line}\n`);
}

function complain(line: string): void {
  process.stderr.write(`[${SCRIPT}] ${line}\n`);
}

/** The configured target must be exactly the E2E database; checked before any connection is opened. */
function assertE2eTarget(): void {
  let settings: ReturnType<typeof env>;
  try {
    settings = env();
  } catch (error) {
    throw new TargetRefused(`The environment is invalid, so the target cannot be checked: ${error instanceof Error ? error.message : String(error)}`);
  }
  const problem = e2eTargetProblem(settings.MONGODB_URI, settings.MONGODB_DB_NAME);
  if (problem) throw new TargetRefused(problem);
  // Prints the credential-free target; exits with code 2 for any non-local database.
  const target = guardScriptTarget(SCRIPT, { remoteAllowed: false });
  if (!target.loopbackOnly || target.database !== E2E_DB_NAME) {
    throw new TargetRefused(`The configured database is not ${E2E_DB_NAME} on a local host.`);
  }
}

/**
 * Marks forge_e2e as a local development database. An unmarked database that
 * already holds accounts is confirmed only when every non-demo account is one
 * the harness created (an @e2e.forge.test address); anything else is refused.
 */
async function markAsDevelopment(db: Db): Promise<void> {
  const marker = await readDatabaseEnvironmentMarker();
  if (marker === "development") {
    say("database is marked as a local development database");
    return;
  }
  if (marker === "production") {
    throw new ProductionSafetyError("forge_e2e is marked as production. Refusing to touch it.");
  }
  const accounts = await db
    .collection<{ email?: unknown }>("users")
    .find({ isDemo: { $ne: true } }, { projection: { email: 1 } })
    .limit(10_000)
    .toArray();
  const onlyE2eAccounts =
    accounts.length > 0 && accounts.every((account) => typeof account.email === "string" && isE2eAccountEmail(account.email));
  if (accounts.length > 0 && !onlyE2eAccounts) {
    throw new ProductionSafetyError(
      "forge_e2e has no environment marker and holds accounts the E2E harness did not create. Refusing to mark or reset it; inspect it by hand.",
    );
  }
  const result = await markLocalDevelopmentDatabase(MARKED_BY, { confirmExistingData: onlyE2eAccounts });
  say(
    result === "marked"
      ? `marked as a local development database${onlyE2eAccounts ? ` (it held ${accounts.length} E2E account(s) only)` : ""}`
      : "database is marked as a local development database",
  );
}

async function dropCollections(db: Db): Promise<string[]> {
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  const dropped: string[] = [];
  for (const { name } of collections) {
    if (KEEP_COLLECTIONS.has(name) || name.startsWith("system.")) continue;
    await db.dropCollection(name);
    dropped.push(name);
  }
  return dropped.sort();
}

async function main(): Promise<number> {
  assertE2eTarget();
  await connectDB();
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== E2E_DB_NAME) {
    throw new TargetRefused(`Connected to an unexpected database; refusing to continue.`);
  }
  await markAsDevelopment(db);
  await assertSafeForDestructiveOperation("e2e database reset");
  const dropped = await dropCollections(db);
  say(dropped.length > 0 ? `dropped ${dropped.length} collection(s): ${dropped.join(", ")}` : "the database was already empty");
  return 0;
}

main()
  .catch((error: unknown) => {
    if (error instanceof TargetRefused) {
      complain(`Refusing to reset: ${error.message}`);
      return 2;
    }
    if (error instanceof ProductionSafetyError || (isAppError(error) && error.expose)) {
      complain(`Refusing to reset: ${error instanceof Error ? error.message : String(error)}`);
      return 2;
    }
    complain(`Reset failed: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`);
    return 1;
  })
  .then(async (code) => {
    await disconnectDB().catch(() => undefined);
    process.exit(code);
  });
