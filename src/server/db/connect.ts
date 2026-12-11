import "server-only";
import mongoose from "mongoose";
import { MongoClient, type Db } from "mongodb";
import { env } from "@/lib/env";
import { DatabaseUnavailableError } from "@/server/errors";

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

export async function connectDB(): Promise<typeof mongoose> {
  if (cache.mongoose && mongoose.connection.readyState === 1) return cache.mongoose;
  if (!cache.promise) {
    const { MONGODB_URI, MONGODB_DB_NAME, NODE_ENV } = env();
    cache.promise = mongoose
      .connect(MONGODB_URI, {
        dbName: MONGODB_DB_NAME,
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 8_000,
        // Indexes are created by `pnpm db:init` in production; dev and test
        // build them automatically.
        autoIndex: NODE_ENV !== "production",
      })
      .catch((error: unknown) => {
        cache.promise = null;
        throw new DatabaseUnavailableError(error);
      });
  }
  cache.mongoose = await cache.promise;
  return cache.mongoose;
}

/** Native client for Better Auth. Lazily connects on first operation. */
export function getAuthMongoClient(): MongoClient {
  if (!cache.authClient) {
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
