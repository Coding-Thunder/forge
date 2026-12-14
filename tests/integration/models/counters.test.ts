import { describe, expect, it } from "vitest";
import { withTransaction } from "@/server/db/transaction";
import { CounterModel } from "@/server/models/counter";
import { nextSequence } from "@/server/services/counters";
import { createCounter } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";

setupTestDatabase();

describe("nextSequence", () => {
  it("starts at 1 and increments", async () => {
    expect(await nextSequence("invoice-2026")).toBe(1);
    expect(await nextSequence("invoice-2026")).toBe(2);
    expect(await nextSequence("invoice-2027")).toBe(1);
  });

  it("gives 50 concurrent callers 50 distinct, consecutive values", async () => {
    const values = await Promise.all(Array.from({ length: 50 }, () => nextSequence("invoice-race")));
    expect([...values].sort((a, b) => a - b)).toEqual(Array.from({ length: 50 }, (_, index) => index + 1));
    expect((await CounterModel.findById("invoice-race").lean())?.seq).toBe(50);
  });

  it("continues from an existing counter", async () => {
    await createCounter("invoice-2030", 41);
    expect(await nextSequence("invoice-2030")).toBe(42);
  });

  it("rolls back with the surrounding transaction", async () => {
    expect(await nextSequence("contract-number")).toBe(1);
    const failure = new Error("payment verification failed");
    const error = await catchError(
      withTransaction(async (session) => {
        expect(await nextSequence("contract-number", session)).toBe(2);
        throw failure;
      }),
    );
    expect(error).toBe(failure);
    expect(await nextSequence("contract-number")).toBe(2);
  });

  it("commits with the surrounding transaction", async () => {
    const value = await withTransaction((session) => nextSequence("receipt", session));
    expect(value).toBe(1);
    expect((await CounterModel.findById("receipt").lean())?.seq).toBe(1);
  });

  it("rejects empty and overlong names", async () => {
    expect(await catchError(nextSequence("  "))).toBeInstanceOf(RangeError);
    expect(await catchError(nextSequence("x".repeat(101)))).toBeInstanceOf(RangeError);
  });
});
