/**
 * Deterministic per-test-file counter for factory values (1, 2, 3, ...).
 * Every test file runs in its own process, so values are stable for a file
 * and unique within it, which keeps unique indexes happy.
 */

let counter = 0;

export function nextFactoryId(): number {
  counter += 1;
  return counter;
}

/** The item at position `n` (1-based), cycling through the list. */
export function pick<T>(items: readonly T[], n: number): T {
  const item = items[(n - 1) % items.length];
  if (item === undefined) throw new Error("tests/factories: pick() needs a non-empty list");
  return item;
}

/** `n` as a 6-character base-36 slug suffix ("00000a"). */
export function slugSuffix(n: number): string {
  return n.toString(36).padStart(6, "0");
}

export const DAY_MS = 24 * 60 * 60 * 1000;

export function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * DAY_MS);
}
