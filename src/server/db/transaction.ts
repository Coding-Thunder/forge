import "server-only";
import mongoose, { type ClientSession } from "mongoose";
import { connectDB, supportsTransactions } from "@/server/db/connect";
import { logger } from "@/server/logger";

/**
 * Run `fn` inside a MongoDB transaction when the deployment supports it.
 *
 * - On a replica set / sharded cluster `fn` receives a ClientSession; pass it
 *   to every read and write (`{ session }`) so they commit atomically.
 * - On a standalone server `fn` receives `null` and runs without a
 *   transaction. Code passed here must therefore be idempotent and order its
 *   writes so a failure part-way leaves a consistent, retryable state
 *   (conditional updates such as `findOneAndUpdate({ _id, status: "X" }, ...)`,
 *   unique indexes, compensating updates).
 * - The driver may retry `fn` on transient errors: never send email, call
 *   payment APIs or do other external side effects inside `fn`. Do those after
 *   it resolves.
 */
export async function withTransaction<T>(fn: (session: ClientSession | null) => Promise<T>): Promise<T> {
  await connectDB();
  if (!(await supportsTransactions())) {
    logger.warn("db.transactions_unavailable", { note: "running without a transaction" });
    return fn(null);
  }
  const session = await mongoose.startSession();
  try {
    let result: T | undefined;
    let completed = false;
    await session.withTransaction(async () => {
      result = await fn(session);
      completed = true;
    });
    if (!completed) throw new Error("Transaction did not complete");
    return result as T;
  } finally {
    await session.endSession();
  }
}
