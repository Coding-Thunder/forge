import "server-only";
import { connectDB } from "@/server/db/connect";
import { RateLimitedError } from "@/server/errors";
import { RateLimitBucketModel } from "@/server/models/rate-limit-bucket";

/**
 * Fixed-window rate limiting backed by MongoDB (shared by every server
 * instance). Each window is one document whose key includes the window
 * start, so a request costs a single atomic `$inc` upsert: concurrent
 * requests can never all pass a stale read. Buckets expire through a TTL
 * index shortly after their window ends.
 *
 * Keys are free-form; use "<scope>:<name>:<subject>", for example
 * "action:proposals.submit:user:<id>" or "auth.sign_in:ip:203.0.113.7".
 */

export interface RateLimitRule {
  limit: number;
  windowSec: number;
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  remaining: number;
  retryAfterSec: number;
}

const EXPIRY_GRACE_MS = 60_000;

function validateRule(rule: RateLimitRule): void {
  if (!Number.isInteger(rule.limit) || rule.limit < 1) throw new Error("Rate limit `limit` must be a positive integer");
  if (!Number.isInteger(rule.windowSec) || rule.windowSec < 1) {
    throw new Error("Rate limit `windowSec` must be a positive integer");
  }
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

async function incrementBucket(bucketKey: string, windowStart: Date, expiresAt: Date): Promise<number> {
  const update = {
    $inc: { count: 1 },
    $setOnInsert: { windowStart, expiresAt },
  };
  const options = { upsert: true, returnDocument: "after" as const };
  try {
    const doc = await RateLimitBucketModel.findOneAndUpdate({ key: bucketKey }, update, options).lean();
    return doc?.count ?? 1;
  } catch (error) {
    // Two first requests in a window can race on the upsert; the loser retries
    // and increments the document the winner created.
    if (!isDuplicateKeyError(error)) throw error;
    const doc = await RateLimitBucketModel.findOneAndUpdate({ key: bucketKey }, update, options).lean();
    return doc?.count ?? 1;
  }
}

/** Records one hit against `key` and reports whether it stays within the rule. */
export async function consumeRateLimit(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
  validateRule(rule);
  await connectDB();
  const windowMs = rule.windowSec * 1000;
  const nowMs = Date.now();
  const windowStartMs = Math.floor(nowMs / windowMs) * windowMs;
  const windowEndMs = windowStartMs + windowMs;
  const count = await incrementBucket(
    `${key}|${rule.windowSec}|${windowStartMs}`,
    new Date(windowStartMs),
    new Date(windowEndMs + EXPIRY_GRACE_MS),
  );
  const retryAfterSec = Math.max(1, Math.ceil((windowEndMs - nowMs) / 1000));
  return {
    allowed: count <= rule.limit,
    count,
    remaining: Math.max(0, rule.limit - count),
    retryAfterSec,
  };
}

/** Throws RateLimitedError (with `retryAfterSec`) once `key` exceeds the rule. */
export async function assertRateLimit(key: string, rule: RateLimitRule): Promise<void> {
  const result = await consumeRateLimit(key, rule);
  if (!result.allowed) throw new RateLimitedError(result.retryAfterSec);
}
