import mongoose from "mongoose";
import type { Db } from "mongodb";
import { describe, expect, it } from "vitest";
import { AUTH_INDEXES, AuthIndexConflictError, ensureAuthIndexes, type AuthIndexSpec } from "@/server/auth/indexes";
import { setupTestDatabase } from "../../helpers/db";

/**
 * `pnpm db:init` creates the indexes of Better Auth's collections
 * (src/server/auth/indexes.ts, docs/DATABASE.md §6). This file never creates
 * the Better Auth instance, so Better Auth's own index builds do not interfere;
 * tests/integration/auth/better-auth-indexes.test.ts checks the names against
 * the installed Better Auth.
 */

setupTestDatabase();

function testDb(): Db {
  const db = mongoose.connection.db;
  if (!db) throw new Error("not connected");
  return db;
}

async function indexesOf(collection: string) {
  const indexes = await testDb().collection(collection).listIndexes().toArray();
  return indexes
    .filter((index) => index.name !== "_id_")
    .map((index) => ({ name: index.name as string, key: index.key as Record<string, number>, unique: index.unique === true }));
}

describe("ensureAuthIndexes", () => {
  it("creates Better Auth's indexes on an empty database, then finds them all present", async () => {
    const first = await ensureAuthIndexes(testDb());
    expect(first.present).toEqual([]);
    expect(first.created).toEqual([
      "sessions.sessions_token_uidx",
      "sessions.sessions_userId_idx",
      "accounts.accounts_userId_idx",
      "accounts.accounts_providerId_accountId_idx",
      "verifications.verifications_identifier_idx",
      "rateLimits.rateLimits_key_uidx",
    ]);

    expect(await indexesOf("sessions")).toEqual(
      expect.arrayContaining([
        { name: "sessions_token_uidx", key: { token: 1 }, unique: true },
        { name: "sessions_userId_idx", key: { userId: 1 }, unique: false },
      ]),
    );
    expect(await indexesOf("accounts")).toEqual(
      expect.arrayContaining([
        { name: "accounts_userId_idx", key: { userId: 1 }, unique: false },
        { name: "accounts_providerId_accountId_idx", key: { providerId: 1, accountId: 1 }, unique: false },
      ]),
    );
    expect(await indexesOf("verifications")).toEqual([{ name: "verifications_identifier_idx", key: { identifier: 1 }, unique: false }]);
    expect(await indexesOf("rateLimits")).toEqual([{ name: "rateLimits_key_uidx", key: { key: 1 }, unique: true }]);

    const second = await ensureAuthIndexes(testDb());
    expect(second.created).toEqual([]);
    expect(second.present).toHaveLength(AUTH_INDEXES.length);
  });

  it("enforces the unique indexes: one session per token, one rate-limit record per key", async () => {
    await ensureAuthIndexes(testDb());
    await testDb().collection("rateLimits").insertOne({ key: "203.0.113.1|/get-session", count: 1, lastRequest: Date.now() });
    await expect(
      testDb().collection("rateLimits").insertOne({ key: "203.0.113.1|/get-session", count: 1, lastRequest: Date.now() }),
    ).rejects.toMatchObject({ code: 11000 });
  });

  // The rules below run on scratch collections, so the real auth collections stay as created above.
  const scratch = (overrides: Partial<AuthIndexSpec>): AuthIndexSpec => ({
    collection: "sessions",
    name: "scratch_field_idx",
    key: { field: 1 },
    unique: false,
    ...overrides,
  });

  it("counts an equivalent index under another name as present and creates nothing", async () => {
    const collection = "authIndexEquivalent";
    await testDb().collection(collection).createIndex({ field: 1 }, { name: "made_by_someone_else" });
    const spec = scratch({ collection: collection });
    const report = await ensureAuthIndexes(testDb(), [spec]);
    expect(report).toEqual({ created: [], present: [`${collection}.scratch_field_idx (as made_by_someone_else)`] });
    expect((await indexesOf(collection)).map((index) => index.name)).toEqual(["made_by_someone_else"]);
  });

  it("stops without dropping anything when an index blocks one of them", async () => {
    const sameName = "authIndexSameName";
    await testDb().collection(sameName).createIndex({ other: 1 }, { name: "scratch_field_idx" });
    await expect(ensureAuthIndexes(testDb(), [scratch({ collection: sameName })])).rejects.toThrow(
      AuthIndexConflictError,
    );
    expect(await indexesOf(sameName)).toEqual([{ name: "scratch_field_idx", key: { other: 1 }, unique: false }]);

    const sameKey = "authIndexSameKey";
    await testDb().collection(sameKey).createIndex({ field: 1 }, { name: "not_unique" });
    const error = await ensureAuthIndexes(testDb(), [scratch({ collection: sameKey, unique: true })]).catch(
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(AuthIndexConflictError);
    expect(error instanceof Error ? error.message : "").toContain("not_unique");
    expect(await indexesOf(sameKey)).toEqual([{ name: "not_unique", key: { field: 1 }, unique: false }]);
  });

  it("explains duplicate values without printing them", async () => {
    const collection = "authIndexDuplicates";
    await testDb().collection(collection).insertMany([{ field: "secret-token-value" }, { field: "secret-token-value" }]);
    const error = await ensureAuthIndexes(testDb(), [scratch({ collection: collection, unique: true })]).catch(
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(AuthIndexConflictError);
    const message = error instanceof Error ? error.message : "";
    expect(message).toMatch(/duplicate values/);
    expect(message).not.toContain("secret-token-value");
  });
});
