import { describe, expect, it } from "vitest";
import { hashText, Random } from "@/server/seed/random";

function draws(rng: Random, count: number): number[] {
  return Array.from({ length: count }, () => rng.next());
}

describe("Random", () => {
  it("repeats the same sequence for the same seed", () => {
    expect(draws(new Random(20261211), 50)).toEqual(draws(new Random(20261211), 50));
    expect(draws(new Random("20261211"), 10)).toEqual(draws(new Random(20261211), 10));
    expect(hashText("forge")).toBe(hashText("forge"));
  });

  it("gives different sequences for different seeds and forks", () => {
    expect(draws(new Random(1), 10)).not.toEqual(draws(new Random(2), 10));
    const parent = new Random(20261211);
    expect(draws(parent.fork("jobs"), 10)).not.toEqual(draws(parent.fork("people"), 10));
    // A fork depends only on the seed text and its label, not on draws made before it.
    const used = new Random(20261211);
    draws(used, 25);
    expect(draws(used.fork("jobs"), 10)).toEqual(draws(new Random(20261211).fork("jobs"), 10));
  });

  it("keeps every draw inside its bounds", () => {
    const rng = new Random("bounds");
    for (let index = 0; index < 2_000; index += 1) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      const whole = rng.int(3, 7);
      expect(Number.isInteger(whole)).toBe(true);
      expect(whole).toBeGreaterThanOrEqual(3);
      expect(whole).toBeLessThanOrEqual(7);
      const real = rng.float(1.5, 2.5);
      expect(real).toBeGreaterThanOrEqual(1.5);
      expect(real).toBeLessThan(2.5);
    }
    expect(rng.int(5, 5)).toBe(5);
    expect(rng.base36(6)).toMatch(/^[0-9a-z]{6}$/);
  });

  it("reaches both ends of an integer range", () => {
    const rng = new Random("ends");
    const seen = new Set(Array.from({ length: 500 }, () => rng.int(1, 4)));
    expect([...seen].sort()).toEqual([1, 2, 3, 4]);
  });

  it("never picks a zero weight and refuses lists it cannot pick from", () => {
    const rng = new Random("weights");
    for (let index = 0; index < 500; index += 1) {
      expect(
        rng.weighted([
          ["never", 0],
          ["often", 3],
          ["sometimes", 1],
        ]),
      ).not.toBe("never");
    }
    expect(() => rng.weighted([["never", 0]])).toThrow();
    expect(() => rng.pick([])).toThrow();
  });

  it("shuffles into a permutation and samples distinct items", () => {
    const rng = new Random("shuffle");
    const items = Array.from({ length: 30 }, (_, index) => index);
    const shuffled = rng.shuffle(items);
    expect(shuffled).not.toEqual(items);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(items);
    const sample = rng.sample(items, 12);
    expect(new Set(sample).size).toBe(12);
    expect(rng.sample(items, 100)).toHaveLength(30);
    expect(rng.sample(items, -1)).toEqual([]);
  });
});
