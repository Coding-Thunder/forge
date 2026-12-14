import "server-only";
import { MongoServerError, type Db } from "mongodb";

/**
 * Indexes on Better Auth's own collections (docs/DATABASE.md §6), created by
 * `pnpm db:init` so a database has them before the first sign-in, whatever
 * the runtime database user is allowed to do.
 *
 * Better Auth 1.7's MongoDB adapter also creates its field indexes by itself
 * when it starts (fire-and-forget; a user without `createIndex` only gets a
 * log line). Every entry but one uses exactly the name it gives the index
 * (`<collection>_<field>_<uidx|idx>`), so both always mean the same index;
 * tests/integration/auth/better-auth-indexes.test.ts fails when the installed
 * Better Auth creates a different set. `accounts_providerId_accountId_idx` is
 * FORGE's addition (named by the same rule) for Better Auth's account lookups
 * by provider and account id.
 *
 * `users` is not listed: its email index belongs to the user model and
 * `db:init` syncs it with the other model indexes.
 */

export interface AuthIndexSpec {
  collection: string;
  name: string;
  key: Record<string, 1>;
  unique: boolean;
}

export const AUTH_INDEXES: readonly AuthIndexSpec[] = [
  { collection: "sessions", name: "sessions_token_uidx", key: { token: 1 }, unique: true },
  { collection: "sessions", name: "sessions_userId_idx", key: { userId: 1 }, unique: false },
  { collection: "accounts", name: "accounts_userId_idx", key: { userId: 1 }, unique: false },
  { collection: "accounts", name: "accounts_providerId_accountId_idx", key: { providerId: 1, accountId: 1 }, unique: false },
  { collection: "verifications", name: "verifications_identifier_idx", key: { identifier: 1 }, unique: false },
  { collection: "rateLimits", name: "rateLimits_key_uidx", key: { key: 1 }, unique: true },
];

export interface AuthIndexReport {
  /** "<collection>.<name>" created by this run. */
  created: string[];
  /** "<collection>.<name>" that already existed (under that name or, when it says so, another). */
  present: string[];
}

export class AuthIndexConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthIndexConflictError";
  }
}

interface ExistingIndex {
  name?: string;
  key?: Record<string, unknown>;
  unique?: boolean;
  partialFilterExpression?: unknown;
}

/** MongoDB "ns does not exist": a collection nobody has written to yet. */
const NAMESPACE_NOT_FOUND = 26;
const DUPLICATE_KEY = 11000;

function sameKey(existing: ExistingIndex, spec: Pick<AuthIndexSpec, "key">): boolean {
  return JSON.stringify(existing.key ?? {}) === JSON.stringify(spec.key);
}

function isEquivalent(existing: ExistingIndex, spec: AuthIndexSpec): boolean {
  return sameKey(existing, spec) && (existing.unique === true) === spec.unique && existing.partialFilterExpression === undefined;
}

async function listIndexes(db: Db, collection: string): Promise<ExistingIndex[]> {
  try {
    return (await db.collection(collection).listIndexes().toArray()) as ExistingIndex[];
  } catch (error) {
    if (error instanceof MongoServerError && error.code === NAMESPACE_NOT_FOUND) return [];
    throw error;
  }
}

/**
 * Creates the missing indexes in `specs` (default: Better Auth's). Never drops
 * or changes an index: an equivalent index under another name counts as
 * present, and an index that blocks one of these (same name or same key with
 * a different definition) stops the run with a message saying what to fix.
 */
export async function ensureAuthIndexes(db: Db, specs: readonly AuthIndexSpec[] = AUTH_INDEXES): Promise<AuthIndexReport> {
  const report: AuthIndexReport = { created: [], present: [] };
  for (const spec of specs) {
    const label = `${spec.collection}.${spec.name}`;
    const existing = await listIndexes(db, spec.collection);

    const byName = existing.find((index) => index.name === spec.name);
    if (byName) {
      if (!isEquivalent(byName, spec)) {
        throw new AuthIndexConflictError(
          `The index ${label} exists with a different definition. Compare it with src/server/auth/indexes.ts, drop or rename it yourself, then run db:init again.`,
        );
      }
      report.present.push(label);
      continue;
    }

    const sameKeyIndexes = existing.filter((index) => sameKey(index, spec));
    const equivalent = sameKeyIndexes.find((index) => isEquivalent(index, spec));
    if (equivalent) {
      report.present.push(`${label} (as ${equivalent.name ?? "an unnamed index"})`);
      continue;
    }
    if (sameKeyIndexes.length > 0) {
      throw new AuthIndexConflictError(
        `The index ${sameKeyIndexes.map((index) => index.name ?? "(unnamed)").join(", ")} on ${spec.collection} has the key of ${spec.name} with different options. Drop it yourself, then run db:init again.`,
      );
    }

    try {
      await db.collection(spec.collection).createIndex(spec.key, { name: spec.name, unique: spec.unique });
    } catch (error) {
      if (error instanceof MongoServerError && error.code === DUPLICATE_KEY) {
        throw new AuthIndexConflictError(
          `Cannot create the unique index ${label}: the collection holds duplicate values. Remove the duplicates, then run db:init again.`,
        );
      }
      throw error;
    }
    report.created.push(label);
  }
  return report;
}
