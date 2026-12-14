import { mkdirSync } from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import { afterAll, afterEach, beforeAll, inject, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { clearCache } from "@/server/cache";
import { connectDB, disconnectDB } from "@/server/db/connect";
import { assertSafeForDestructiveOperation, ProductionSafetyError } from "@/server/db/safety";
import { describeDatabaseTarget } from "@/server/db/target";
import { newTestDatabaseName, TEST_DB_PREFIX, testDatabaseUri } from "./env";

/**
 * Database lifecycle for integration tests. Each test file already has its
 * own database (tests/setup/test-env.ts); call `setupTestDatabase()` (alias of
 * `useTestDatabase()`) once at the top level of a test file that touches
 * MongoDB:
 *
 *   beforeAll  connect, then wait until the indexes of every model imported by
 *              the file are built (unique-index tests depend on it)
 *   afterEach  delete every document in every collection (indexes stay)
 *   afterAll   drop the database, then disconnect
 *
 * Production-data guards (docs/ARCHITECTURE.md §27): every clear and drop
 * first calls `assertSafeForDestructiveOperation()`. Cleanup runs against the
 * real test environment: env stubs, spies and fake timers left by the test are
 * undone first. When the guard refuses (a test marked its own database
 * "production" on purpose), that database is left untouched and the file
 * continues on a fresh `forge_test_*` database.
 *
 * Why the alias: ESLint's react-hooks/rules-of-hooks treats every top-level
 * `use*()` call as a misplaced React hook, so `useTestDatabase()` at module
 * level fails `pnpm lint`. `setupTestDatabase()` is the same function.
 */

function assertTestDatabase(): mongoose.mongo.Db {
  const db = mongoose.connection.db;
  if (!db) throw new Error("tests/helpers/db: not connected; call setupTestDatabase() first");
  if (!db.databaseName.startsWith(TEST_DB_PREFIX)) {
    throw new Error(`tests/helpers/db: refusing to touch "${db.databaseName}" (not a ${TEST_DB_PREFIX}* database)`);
  }
  return db;
}

/** Wait for every registered model's index build (and collection creation). */
export async function ensureModelIndexes(): Promise<void> {
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
}

/** Delete every document in every collection of the test database (after the production-data guard). */
export async function clearDatabase(): Promise<void> {
  await connectDB();
  const db = assertTestDatabase();
  await assertSafeForDestructiveOperation("clear test database");
  const collections = await db.collections();
  await Promise.all(
    collections
      .filter((collection) => !collection.collectionName.startsWith("system."))
      .map((collection) => collection.deleteMany({})),
  );
}

/** Undo what a test may have left behind that would mislead cleanup. */
function restoreRealEnvironment(): void {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetEnvCache();
}

/**
 * Move this test file to a new, empty database (the old one stays as it is)
 * and build the indexes of every registered model there.
 */
async function switchToFreshDatabase(): Promise<void> {
  const dbName = newTestDatabaseName();
  const uri = testDatabaseUri(inject("mongoBaseUri"), dbName);
  if (!describeDatabaseTarget(uri, dbName).loopbackOnly) {
    throw new Error("tests/helpers/db: refusing a non-local test database");
  }
  const storageDir = path.join(inject("testRunDir"), dbName, "uploads");
  mkdirSync(storageDir, { recursive: true });
  process.env.MONGODB_URI = uri;
  process.env.MONGODB_DB_NAME = dbName;
  process.env.LOCAL_STORAGE_DIR = storageDir;
  resetEnvCache();
  clearCache();
  await disconnectDB();
  await connectDB();
  assertTestDatabase();
  // Model.init() runs once per process, so build the indexes explicitly.
  await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
}

async function resetAfterTest(): Promise<void> {
  restoreRealEnvironment();
  try {
    await clearDatabase();
  } catch (error) {
    if (!(error instanceof ProductionSafetyError)) throw error;
    await switchToFreshDatabase();
  }
}

export function setupTestDatabase(): void {
  beforeAll(async () => {
    await connectDB();
    assertTestDatabase();
    await ensureModelIndexes();
  });

  afterEach(async () => {
    await resetAfterTest();
  });

  afterAll(async () => {
    restoreRealEnvironment();
    try {
      if (mongoose.connection.readyState === 1) {
        const db = assertTestDatabase();
        await assertSafeForDestructiveOperation("drop test database");
        await db.dropDatabase();
      }
    } finally {
      await disconnectDB();
    }
  });
}

/** Contract name for `setupTestDatabase()` (see the note above about linting). */
export const useTestDatabase = setupTestDatabase;
