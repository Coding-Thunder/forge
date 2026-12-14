import { formatDate } from "@/lib/format";
import type { WeeklyCountDTO } from "./types";

/**
 * Week buckets for the dashboard charts. Weeks run Monday 00:00 to Sunday
 * 23:59 in India. Asia/Kolkata has a fixed UTC+05:30 offset with no daylight
 * saving, so every week is exactly seven days long and the offset is applied
 * directly (as src/lib/format.ts does).
 */

export const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const WEEK_MS = 7 * DAY_MS;
export const DASHBOARD_WEEKS = 8;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Monday 00:00 in India of the week that contains `at`, as a UTC instant. */
export function kolkataWeekStart(at: Date): Date {
  const shifted = new Date(at.getTime() + IST_OFFSET_MS);
  const daysSinceMonday = (shifted.getUTCDay() + 6) % 7;
  const midnight = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
  return new Date(midnight - daysSinceMonday * DAY_MS - IST_OFFSET_MS);
}

export interface WeekWindow {
  /** Start of the oldest week. */
  start: Date;
  /** End of the current week (exclusive). */
  end: Date;
  /** Start of each week, oldest first. */
  starts: Date[];
}

/** The `weeks` most recent weeks in India, the one containing `now` last. */
export function kolkataWeekWindow(now: Date, weeks: number = DASHBOARD_WEEKS): WeekWindow {
  const current = kolkataWeekStart(now).getTime();
  const starts = Array.from({ length: weeks }, (_, index) => new Date(current - (weeks - 1 - index) * WEEK_MS));
  return { start: starts[0] ?? new Date(current), end: new Date(current + WEEK_MS), starts };
}

/** Index of the week (0 = oldest) that contains `at`, or -1 outside the window. */
export function weekIndexOf(at: Date, window: WeekWindow): number {
  const time = at.getTime();
  if (time < window.start.getTime() || time >= window.end.getTime()) return -1;
  return Math.floor((time - window.start.getTime()) / WEEK_MS);
}

/** "7 Dec": the day and month in India. */
export function shortDayMonth(at: Date): string {
  const shifted = new Date(at.getTime() + IST_OFFSET_MS);
  return `${shifted.getUTCDate()} ${MONTHS[shifted.getUTCMonth()]}`;
}

/** One entry per week of the window (zero when a week has no count), oldest first. */
export function toWeeklyCounts(window: WeekWindow, countsByIndex: ReadonlyMap<number, number>): WeeklyCountDTO[] {
  return window.starts.map((start, index) => {
    const lastDay = new Date(start.getTime() + WEEK_MS - DAY_MS);
    return {
      weekStart: start.toISOString(),
      label: shortDayMonth(start),
      rangeLabel: `${shortDayMonth(start)} to ${formatDate(lastDay)}`,
      count: countsByIndex.get(index) ?? 0,
    };
  });
}
