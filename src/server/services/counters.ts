import "server-only";
import type { ClientSession } from "mongoose";
import { connectDB } from "@/server/db/connect";
import type { LeanDocument } from "@/server/db/pagination";
import { CounterModel, type CounterAttrs } from "@/server/models/counter";

/**
 * Named sequences (docs/ARCHITECTURE.md §8 counters),
 * for example invoice numbers per year: `nextSequence("invoice-2026")`.
 */

const MAX_NAME_LENGTH = 100;

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

/**
 * Atomically increment the sequence `name` and return the new value (the
 * first call returns 1). Concurrent callers always get distinct values.
 *
 * Inside a transaction pass its `session`: the increment then commits or rolls
 * back with the document that uses the number, so committed numbers have no
 * gaps.
 */
export async function nextSequence(name: string, session?: ClientSession | null): Promise<number> {
  const key = name.trim();
  if (!key || key.length > MAX_NAME_LENGTH) {
    throw new RangeError(`Sequence names must be 1 to ${MAX_NAME_LENGTH} characters.`);
  }
  await connectDB();
  const increment = () =>
    CounterModel.findOneAndUpdate(
      { _id: key },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: false, session: session ?? null },
    ).lean<LeanDocument<CounterAttrs>>();

  let counter: LeanDocument<CounterAttrs> | null;
  try {
    counter = await increment();
  } catch (error) {
    // Two first-ever increments raced to insert the counter; the loser retries as an update.
    if (!isDuplicateKeyError(error)) throw error;
    counter = await increment();
  }
  if (!counter) throw new Error(`Sequence "${key}" could not be incremented.`);
  return counter.seq;
}
