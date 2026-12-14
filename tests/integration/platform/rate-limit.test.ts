import { afterEach, describe, expect, it, vi } from "vitest";
import { RateLimitedError } from "@/server/errors";
import { RateLimitBucketModel } from "@/server/models/rate-limit-bucket";
import { assertRateLimit, consumeRateLimit } from "@/server/security/rate-limit";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";

setupTestDatabase();

afterEach(() => {
  vi.useRealTimers();
});

describe("consumeRateLimit", () => {
  it("counts hits in a fixed window and reports what is left", async () => {
    const rule = { limit: 3, windowSec: 60 };
    const results = [];
    for (let hit = 0; hit < 4; hit += 1) results.push(await consumeRateLimit("tests:counting:user:1", rule));
    expect(results.map((result) => [result.allowed, result.count, result.remaining])).toEqual([
      [true, 1, 2],
      [true, 2, 1],
      [true, 3, 0],
      [false, 4, 0],
    ]);
    expect(results[3]?.retryAfterSec).toBeGreaterThanOrEqual(1);
    expect(results[3]?.retryAfterSec).toBeLessThanOrEqual(60);
  });

  it("keeps keys apart and starts again in the next window", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T10:00:05Z"));
    const rule = { limit: 1, windowSec: 60 };
    expect((await consumeRateLimit("tests:window:a", rule)).allowed).toBe(true);
    expect((await consumeRateLimit("tests:window:a", rule)).allowed).toBe(false);
    expect((await consumeRateLimit("tests:window:b", rule)).allowed).toBe(true);
    vi.setSystemTime(new Date("2026-12-11T10:01:00Z"));
    expect((await consumeRateLimit("tests:window:a", rule)).allowed).toBe(true);

    const bucket = await RateLimitBucketModel.findOne({ key: { $regex: /^tests:window:a\|60\|/ } })
      .sort({ windowStart: 1 })
      .lean();
    expect(bucket?.windowStart.toISOString()).toBe("2026-12-11T10:00:00.000Z");
    // Buckets expire a minute after their window ends.
    expect(bucket?.expiresAt.toISOString()).toBe("2026-12-11T10:02:00.000Z");
  });

  it("never lets concurrent requests past the limit", async () => {
    const rule = { limit: 5, windowSec: 600 };
    const results = await Promise.all(Array.from({ length: 12 }, () => consumeRateLimit("tests:burst:ip:203.0.113.9", rule)));
    expect(results.filter((result) => result.allowed)).toHaveLength(5);
    expect(results.map((result) => result.count).sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, index) => index + 1));
  });

  it("rejects nonsensical rules", async () => {
    await expect(consumeRateLimit("tests:bad", { limit: 0, windowSec: 60 })).rejects.toThrow(/limit/);
    await expect(consumeRateLimit("tests:bad", { limit: 1, windowSec: 0.5 })).rejects.toThrow(/windowSec/);
  });
});

describe("assertRateLimit", () => {
  it("throws RateLimitedError with the time to wait", async () => {
    const rule = { limit: 1, windowSec: 120 };
    await assertRateLimit("tests:assert", rule);
    const error = await catchError(assertRateLimit("tests:assert", rule));
    expect(error).toBeInstanceOf(RateLimitedError);
    expect((error as RateLimitedError).status).toBe(429);
    expect((error as RateLimitedError).retryAfterSec).toBeGreaterThan(0);
  });
});
