import "server-only";

/** Time helpers for the demo generator: every timestamp is relative to the batch anchor. */

export const SECOND_MS = 1000;
export const MINUTE_MS = 60 * SECOND_MS;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/** The anchor moved back by a number of days (fractions allowed). */
export function daysBefore(anchor: Date, days: number): Date {
  return new Date(anchor.getTime() - days * DAY_MS);
}

export function addMs(date: Date, ms: number): Date {
  return new Date(date.getTime() + ms);
}

export function addDays(date: Date, days: number): Date {
  return addMs(date, days * DAY_MS);
}

export function minDate(...dates: Date[]): Date {
  return new Date(Math.min(...dates.map((date) => date.getTime())));
}

export function maxDate(...dates: Date[]): Date {
  return new Date(Math.max(...dates.map((date) => date.getTime())));
}

/** Days between two dates (positive when `later` is after `earlier`). */
export function daysBetween(earlier: Date, later: Date): number {
  return (later.getTime() - earlier.getTime()) / DAY_MS;
}

/** A moment in [from, to]; `skew` above 1 favours the start of the window. */
export function between(next: () => number, from: Date, to: Date, skew = 1): Date {
  const start = from.getTime();
  const span = Math.max(0, to.getTime() - start);
  return new Date(start + Math.floor(span * Math.pow(next(), skew)));
}
