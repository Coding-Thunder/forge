import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import { GET as authGet } from "@/app/api/auth/[...all]/route";
import { getAuth } from "@/server/auth/auth";
import { AUTH_INDEXES } from "@/server/auth/indexes";
import { setupTestDatabase } from "../../helpers/db";
import { createPasswordUser } from "./helpers";

/**
 * Drift check for src/server/auth/indexes.ts: the installed Better Auth
 * creates its own indexes on a fresh database (field indexes when its adapter
 * starts). `db:init` must create exactly those, under the same names, so the
 * two never build a second index on the same key. FORGE's one addition
 * (accounts by provider and account id) is the only index Better Auth does not
 * build itself.
 */

setupTestDatabase();

const FORGE_ADDITIONS = new Set(["accounts_providerId_accountId_idx"]);
const COLLECTIONS = ["sessions", "accounts", "verifications", "rateLimits"] as const;

interface IndexShape {
  collection: string;
  name: string;
  key: Record<string, number>;
  unique: boolean;
}

async function authCollectionIndexes(): Promise<IndexShape[]> {
  const db = mongoose.connection.db;
  if (!db) throw new Error("not connected");
  const result: IndexShape[] = [];
  for (const collection of COLLECTIONS) {
    const indexes = await db
      .collection(collection)
      .listIndexes()
      .toArray()
      .catch(() => []);
    for (const index of indexes) {
      if (index.name === "_id_") continue;
      result.push({ collection, name: String(index.name), key: index.key as Record<string, number>, unique: index.unique === true });
    }
  }
  return result.sort((a, b) => a.name.localeCompare(b.name));
}

describe("Better Auth's own indexes", () => {
  it("are exactly the ones db:init creates, under the same names", async () => {
    // Start Better Auth on this fresh database and use each collection once.
    await getAuth();
    await createPasswordUser();
    await authGet(new Request("http://localhost:3000/api/auth/get-session", { headers: { "x-forwarded-for": "203.0.113.70" } }));

    const expected: IndexShape[] = AUTH_INDEXES.filter((spec) => !FORGE_ADDITIONS.has(spec.name))
      .map((spec) => ({ collection: spec.collection, name: spec.name, key: spec.key, unique: spec.unique }))
      .sort((a, b) => a.name.localeCompare(b.name));

    // Better Auth builds them in the background: wait until the set is complete.
    let actual: IndexShape[] = [];
    for (let attempt = 0; attempt < 100; attempt += 1) {
      actual = await authCollectionIndexes();
      if (actual.length >= expected.length) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(actual).toEqual(expected);
  });
});
