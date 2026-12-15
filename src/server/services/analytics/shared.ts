import "server-only";
import type { Role } from "@/lib/domain/enums";
import { env, isRealProductionEnv, type ServerEnv } from "@/lib/env";
import {
  ANALYTICS_SCOPES,
  GROWTH_INTERVALS,
  type AnalyticsScope,
  type GrowthInterval,
} from "@/lib/validation/admin";
import { searchParamEnum, type SearchParamValue } from "@/lib/validation/common";
import { can } from "@/server/auth/rbac";
import type { Viewer } from "@/server/auth/viewer";
import { invalidateCache, memoizeWithTtl } from "@/server/cache";
import { ForbiddenError } from "@/server/errors";

/**
 * Shared pieces of the admin analytics (F8).
 *
 * Every function takes a scope (§17): "production" (shown as "Genuine") reads
 * only genuine records (`isDemo: false`, references checked by ./genuine.ts),
 * "demo" (shown as "Sample data") only the labelled sample records, and never
 * any money. The two are never mixed; only the marketplace inventory shows
 * both realms, side by side and never summed. Every number comes from a
 * MongoDB aggregation or count; nothing is estimated. Time buckets are
 * calendar days, Monday-start weeks and months in Asia/Kolkata. Heavy
 * aggregations are cached for 60 seconds per scope.
 */

export type { AnalyticsScope, GrowthInterval };

export const ANALYTICS_TTL_MS = 60_000;
export const ANALYTICS_TIMEZONE = "Asia/Kolkata";
export const STAFF_ROLES: readonly Role[] = ["ADMIN", "SUPER_ADMIN"];

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Bucket counts shown for each interval (including the current, partial one). */
export const BUCKET_COUNTS: Record<GrowthInterval, number> = { day: 30, week: 12, month: 12 };

export function assertAnalyticsAccess(viewer: Pick<Viewer, "role">): void {
  if (!can(viewer.role, "admin.analytics.read")) throw new ForbiddenError();
}

export function parseAnalyticsScope(value: SearchParamValue): AnalyticsScope {
  return searchParamEnum(value, ANALYTICS_SCOPES) ?? "production";
}

export function parseGrowthInterval(value: SearchParamValue, fallback: GrowthInterval = "month"): GrowthInterval {
  return searchParamEnum(value, GROWTH_INTERVALS) ?? fallback;
}

/** `{ isDemo }` for the scope: production never includes demo records and demo never includes real ones. */
export function scopeMatch(scope: AnalyticsScope): { isDemo: boolean } {
  return { isDemo: scope === "demo" };
}

/**
 * Memoizes an aggregation for 60 seconds under "analytics:<name>:<scope>[:<part>...]".
 * "both" is the marketplace inventory, which keeps the two realms side by side.
 */
export function cachedAnalytics<T>(
  name: string,
  scope: AnalyticsScope | "both",
  load: () => Promise<T>,
  ...parts: string[]
): Promise<T> {
  const key = ["analytics", name, scope, ...parts].join(":");
  return memoizeWithTtl(key, ANALYTICS_TTL_MS, load);
}

export function invalidateAnalyticsCache(): void {
  invalidateCache("analytics:*");
}

/**
 * Whether the console shows TEST-mode (Razorpay test keys) figures next to
 * LIVE ones (§21): always outside a real production deployment; in one, only
 * while `testRows` (TEST records behind the figures) exist, so a stray test
 * payment stays visible and explained. They are labelled "Test mode" and never
 * added to LIVE.
 */
export function isTestModeVisible(testRows: number, e: ServerEnv = env()): boolean {
  return !isRealProductionEnv(e) || testRows > 0;
}

export interface TimeBucket {
  /** India calendar date the bucket starts on, "YYYY-MM-DD". */
  key: string;
  /** First instant of the bucket (UTC). */
  start: Date;
  /** "14 Dec 2026", "Week of 8 Dec 2026", "Dec 2026". */
  label: string;
  /** Axis label: "14 Dec", "8 Dec", "Dec ’26" (the apostrophe marks the year, so a month never reads as a day). */
  short: string;
}

interface IstDay {
  year: number;
  month: number;
  day: number;
  weekday: number;
}

function istDay(date: Date): IstDay {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
  };
}

function istMidnight(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month, day) - IST_OFFSET_MS);
}

/** India calendar date of an instant, "YYYY-MM-DD" (matches `$dateTrunc` bucket starts). */
export function bucketKey(date: Date): string {
  const { year, month, day } = istDay(date);
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function describe(start: Date, interval: GrowthInterval): Pick<TimeBucket, "label" | "short"> {
  const { year, month, day } = istDay(start);
  if (interval === "month") return { label: `${MONTHS[month]} ${year}`, short: `${MONTHS[month]} ’${String(year).slice(2)}` };
  const dayMonth = `${day} ${MONTHS[month]}`;
  if (interval === "week") return { label: `Week of ${dayMonth} ${year}`, short: dayMonth };
  return { label: `${dayMonth} ${year}`, short: dayMonth };
}

/** The last N buckets of `interval` up to and including the one containing `now`, oldest first. */
export function timeBuckets(interval: GrowthInterval, now: Date = new Date()): TimeBucket[] {
  const today = istDay(now);
  const count = BUCKET_COUNTS[interval];
  const starts: Date[] = [];
  for (let index = count - 1; index >= 0; index -= 1) {
    if (interval === "month") {
      starts.push(istMidnight(today.year, today.month - index, 1));
    } else if (interval === "week") {
      const sinceMonday = (today.weekday + 6) % 7;
      starts.push(istMidnight(today.year, today.month, today.day - sinceMonday - index * 7));
    } else {
      starts.push(new Date(istMidnight(today.year, today.month, today.day).getTime() - index * DAY_MS));
    }
  }
  return starts.map((start) => ({ key: bucketKey(start), start, ...describe(start, interval) }));
}

/** `$dateTrunc` of a date field to the bucket start in India time. */
export function dateTruncExpression(fieldExpression: string | Record<string, unknown>, interval: GrowthInterval) {
  return {
    $dateTrunc: {
      date: fieldExpression,
      unit: interval,
      timezone: ANALYTICS_TIMEZONE,
      ...(interval === "week" ? { startOfWeek: "monday" } : {}),
    },
  };
}

export interface RateDTO {
  numerator: number;
  denominator: number;
  /** numerator / denominator, or null when the denominator is 0. */
  rate: number | null;
}

export function rate(numerator: number, denominator: number): RateDTO {
  return { numerator, denominator, rate: denominator > 0 ? numerator / denominator : null };
}
