import "server-only";
import mongoose from "mongoose";
import { MongoClient, type Db } from "mongodb";
import { env } from "@/lib/env";
import { describeDatabaseTarget } from "@/server/db/target";
import { DatabaseUnavailableError, ProductionSafetyError } from "@/server/errors";

/**
 * MongoDB connections.
 *
 * - `connectDB()` connects Mongoose (all application models). Call it at the
 *   top of every service function that touches the database; it is cheap after
 *   the first call.
 * - `getAuthDb()` / `getAuthMongoClient()` return a separate native driver
 *   client used only by Better Auth's adapter. The driver connects lazily on
 *   first use, so these are safe to call while constructing the auth instance.
 *
 * Both are cached on globalThis so hot reload in development does not leak
 * connection pools.
 *
 * Production-data safety (docs/ARCHITECTURE.md §27): every process except a
 * real production server (development, test, scripts, local production-build
 * testing) connects only to a loopback database (checked on the configured URI
 * before any connection is opened, for Mongoose and for Better Auth's client)
 * and refuses a database whose `forgeMeta` environment marker is "production".
 * The marker is read directly here (not through `@/server/db/safety`, which
 * imports this module).
 */

interface ConnectionCache {
  mongoose: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  authClient: MongoClient | null;
  transactionsSupported: boolean | null;
}

const globalForMongo = globalThis as unknown as { __forgeMongo?: ConnectionCache };
const cache: ConnectionCache = (globalForMongo.__forgeMongo ??= {
  mongoose: null,
  promise: null,
  authClient: null,
  transactionsSupported: null,
});

mongoose.set("strictQuery", true);

/** True only for a real production server (not local production-build testing). */
function isRealProductionProcess(): boolean {
  const { NODE_ENV, FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION } = env();
  return NODE_ENV === "production" && !FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION;
}

/**
 * Development, test and local production-build processes may only use a local
 * database. Runs before any connection is opened. No override: a remote
 * database is used only by a real production server.
 */
function assertDatabaseAllowedForThisProcess(): void {
  if (isRealProductionProcess()) return;
  const { MONGODB_URI, MONGODB_DB_NAME } = env();
  const target = describeDatabaseTarget(MONGODB_URI, MONGODB_DB_NAME ?? null);
  if (!target.loopbackOnly) {
    throw new ProductionSafetyError(
      "Development, test and local production-build processes only connect to a local database (127.0.0.1, localhost or ::1). Use the local development database (pnpm db:dev).",
    );
  }
}

async function refuseProductionDatabaseOutsideProduction(): Promise<void> {
  if (isRealProductionProcess()) return;
  const db = mongoose.connection.db;
  if (!db) return;
  let environment: string | undefined;
  try {
    const marker = await db
      .collection<{ _id: string; environment?: string }>("forgeMeta")
      .findOne({ _id: "environment" });
    environment = marker?.environment;
  } catch (error) {
    await mongoose.disconnect();
    throw new DatabaseUnavailableError(error);
  }
  if (environment === "production") {
    await mongoose.disconnect();
    throw new ProductionSafetyError(
      "This database is marked as production. Development, test and local production-build processes must not connect to it; use the local development database (pnpm db:dev).",
    );
  }
}

export async function connectDB(): Promise<typeof mongoose> {
  if (cache.mongoose && mongoose.connection.readyState === 1) return cache.mongoose;
  if (!cache.promise) {
    assertDatabaseAllowedForThisProcess();
    const { MONGODB_URI, MONGODB_DB_NAME, NODE_ENV } = env();
    cache.promise = (async () => {
      let connected: typeof mongoose;
      try {
        connected = await mongoose.connect(MONGODB_URI, {
          dbName: MONGODB_DB_NAME,
          maxPoolSize: 10,
          serverSelectionTimeoutMS: 8_000,
          // Indexes are created by `pnpm db:init` in production; dev and test
          // build them automatically.
          autoIndex: NODE_ENV !== "production",
        });
      } catch (error) {
        throw new DatabaseUnavailableError(error);
      }
      await refuseProductionDatabaseOutsideProduction();
      return connected;
    })().catch((error: unknown) => {
      cache.promise = null;
      throw error;
    });
  }
  cache.mongoose = await cache.promise;
  return cache.mongoose;
}

/** Native client for Better Auth. Lazily connects on first operation. */
export function getAuthMongoClient(): MongoClient {
  if (!cache.authClient) {
    assertDatabaseAllowedForThisProcess();
    cache.authClient = new MongoClient(env().MONGODB_URI, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 8_000,
    });
  }
  return cache.authClient;
}

/** Database handle for Better Auth (same database as Mongoose). */
export function getAuthDb(): Db {
  const name = env().MONGODB_DB_NAME;
  return name ? getAuthMongoClient().db(name) : getAuthMongoClient().db();
}

/**
 * Whether the connected deployment supports multi-document transactions
 * (replica set or sharded cluster). Cached after the first check.
 */
export async function supportsTransactions(): Promise<boolean> {
  if (cache.transactionsSupported !== null) return cache.transactionsSupported;
  await connectDB();
  const db = mongoose.connection.db;
  if (!db) return false;
  const hello = (await db.admin().command({ hello: 1 })) as { setName?: string; msg?: string };
  cache.transactionsSupported = Boolean(hello.setName) || hello.msg === "isdbgrid";
  return cache.transactionsSupported;
}

/** For tests and CLI scripts: close every connection this module opened. */
export async function disconnectDB(): Promise<void> {
  if (cache.authClient) {
    await cache.authClient.close();
    cache.authClient = null;
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  cache.mongoose = null;
  cache.promise = null;
  cache.transactionsSupported = null;
}
