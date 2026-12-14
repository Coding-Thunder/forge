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
 * - `getAuthMongoClient()` returns a separate native driver client used only
 *   by Better Auth's adapter (through `getAuth()`, src/server/auth/auth.ts).
 *
 * Both are cached on globalThis so hot reload in development does not leak
 * connection pools.
 *
 * Production-data safety (docs/ARCHITECTURE.md §27): every process except a
 * real production server (development, test, scripts, local production-build
 * testing) connects only to a loopback database (checked on the configured URI
 * before any connection is opened) and refuses a database whose `forgeMeta`
 * environment marker is "production". Both rules apply to Mongoose and to
 * Better Auth's client independently: the auth client reads the marker through
 * itself before it is handed out, so a Better Auth call is refused even when
 * nothing in the request called `connectDB()` first. The marker is read
 * directly here (not through `@/server/db/safety`, which imports this module).
 */

interface ConnectionCache {
  mongoose: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  authClient: MongoClient | null;
  /** The auth client once its checks passed (shared by concurrent callers). */
  authClientPromise: Promise<MongoClient> | null;
  transactionsSupported: boolean | null;
}

const globalForMongo = globalThis as unknown as { __forgeMongo?: ConnectionCache };
const cache: ConnectionCache = (globalForMongo.__forgeMongo ??= {
  mongoose: null,
  promise: null,
  authClient: null,
  authClientPromise: null,
  transactionsSupported: null,
});

const PRODUCTION_DATABASE_REFUSAL =
  "This database is marked as production. Development, test and local production-build processes must not connect to it; use the local development database (pnpm db:dev).";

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

/** The `forgeMeta` environment marker of a database ("development", "production" or none). */
async function readEnvironmentMarker(db: Db): Promise<string | undefined> {
  const marker = await db.collection<{ _id: string; environment?: string }>("forgeMeta").findOne({ _id: "environment" });
  return marker?.environment;
}

async function refuseProductionDatabaseOutsideProduction(): Promise<void> {
  if (isRealProductionProcess()) return;
  const db = mongoose.connection.db;
  if (!db) return;
  let environment: string | undefined;
  try {
    environment = await readEnvironmentMarker(db);
  } catch (error) {
    await mongoose.disconnect();
    throw new DatabaseUnavailableError(error);
  }
  if (environment === "production") {
    await mongoose.disconnect();
    throw new ProductionSafetyError(PRODUCTION_DATABASE_REFUSAL);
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

/** Database handle of a client (the configured MONGODB_DB_NAME, else the database in the URI). */
export function authDatabaseOf(client: MongoClient): Db {
  const name = env().MONGODB_DB_NAME;
  return name ? client.db(name) : client.db();
}

/** Close a refused auth client and forget it, so a later call starts over. */
async function discardAuthClient(client: MongoClient): Promise<void> {
  if (cache.authClient === client) {
    cache.authClient = null;
    cache.authClientPromise = null;
  }
  await client.close().catch(() => undefined);
}

async function checkAuthClient(client: MongoClient): Promise<MongoClient> {
  if (isRealProductionProcess()) return client;
  let environment: string | undefined;
  try {
    environment = await readEnvironmentMarker(authDatabaseOf(client));
  } catch (error) {
    await discardAuthClient(client);
    throw new DatabaseUnavailableError(error);
  }
  if (environment === "production") {
    await discardAuthClient(client);
    throw new ProductionSafetyError(PRODUCTION_DATABASE_REFUSAL);
  }
  return client;
}

/**
 * Native driver client for Better Auth, the only way to obtain it. Applies the
 * same rules as `connectDB()` itself, independently of the Mongoose
 * connection: the loopback rule before the client is created, then (outside a
 * real production server) the production-marker check, read through this
 * client. Checked once per client; concurrent callers share the check.
 */
export async function getAuthMongoClient(): Promise<MongoClient> {
  if (!cache.authClientPromise) {
    assertDatabaseAllowedForThisProcess();
    const client = new MongoClient(env().MONGODB_URI, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 8_000,
    });
    cache.authClient = client;
    cache.authClientPromise = checkAuthClient(client);
  }
  return cache.authClientPromise;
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
  const authClient = cache.authClient;
  cache.authClient = null;
  cache.authClientPromise = null;
  if (authClient) await authClient.close();
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  cache.mongoose = null;
  cache.promise = null;
  cache.transactionsSupported = null;
}
