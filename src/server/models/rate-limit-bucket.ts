import "server-only";
import { Schema, type HydratedDocument } from "mongoose";
import { registerModel } from "./_shared";

/**
 * rateLimitBuckets: fixed-window counters for `assertRateLimit()`
 * (src/server/security/rate-limit.ts). One document per key and window; the
 * window start is part of `key`, so an atomic `$inc` upsert is all a request
 * needs. MongoDB removes expired buckets through the TTL index on `expiresAt`.
 *
 * Owner: A2 (auth and platform core).
 */

export interface RateLimitBucketAttrs {
  key: string;
  count: number;
  windowStart: Date;
  expiresAt: Date;
}

export type RateLimitBucketDocument = HydratedDocument<RateLimitBucketAttrs>;

const rateLimitBucketSchema = new Schema<RateLimitBucketAttrs>(
  {
    key: { type: String, required: true, maxlength: 600 },
    count: { type: Number, required: true, default: 0, min: 0 },
    windowStart: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  { collection: "rateLimitBuckets", versionKey: false },
);

rateLimitBucketSchema.index({ key: 1 }, { unique: true });
rateLimitBucketSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RateLimitBucketModel = registerModel<RateLimitBucketAttrs>("RateLimitBucket", rateLimitBucketSchema);
