import { randomBytes } from "node:crypto";
import { EPHEMERAL_TEST_DATABASE_PREFIX } from "@/server/db/safety";

/**
 * Test-only environment fixtures (set for every test file by
 * tests/setup/test-env.ts). These values are never valid outside tests.
 */

export const TEST_APP_URL = "http://localhost:3000";
/** 48 characters, above Better Auth's 32-character minimum. */
export const TEST_BETTER_AUTH_SECRET = "forge-test-fixture-secret-not-for-production-48c";
export const TEST_CRON_SECRET = "forge-test-fixture-cron-secret-0001";
/** Every per-file test database name starts with this prefix (the guards' ephemeral test prefix). */
export const TEST_DB_PREFIX = EPHEMERAL_TEST_DATABASE_PREFIX;

/** A new, unique per-file database name: `forge_test_<12 hex>`. */
export function newTestDatabaseName(): string {
  return `${TEST_DB_PREFIX}${randomBytes(6).toString("hex")}`;
}

/** Put `dbName` into a `mongodb://host:port/?query` connection string (keeps the query). */
export function testDatabaseUri(baseUri: string, dbName: string): string {
  const match = /^(mongodb:\/\/[^/?]+)\/?[^?]*(\?.*)?$/.exec(baseUri);
  if (!match?.[1]) throw new Error("tests: unexpected MongoDB URI format from the global setup");
  return `${match[1]}/${dbName}${match[2] ?? ""}`;
}
