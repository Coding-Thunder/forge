import type { SubscriptionPlan } from "@/lib/domain/enums";
import { PLAN_PERIOD_MONTHS } from "./pricing";

/**
 * Membership period arithmetic (docs/ARCHITECTURE.md §18): prepaid periods of
 * 1 or 12 calendar months in Asia/Kolkata wall-clock time (UTC+05:30, no
 * daylight saving). The day of month is kept and clamped to the length of the
 * target month: 31 Jan + 1 month = 28 Feb (29 Feb in leap years), and
 * 29 Feb 2028 + 12 months = 28 Feb 2029.
 */

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** How long before the end of a period a member may buy the next one. */
export const RENEWAL_WINDOW_DAYS = 31;
export const RENEWAL_WINDOW_MS = RENEWAL_WINDOW_DAYS * DAY_MS;

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/** `from` plus `months` calendar months in Asia/Kolkata (time of day kept, day clamped). */
export function addCalendarMonthsIst(from: Date, months: number): Date {
  if (!Number.isInteger(months)) throw new RangeError("addCalendarMonthsIst: months must be a whole number");
  const local = new Date(from.getTime() + IST_OFFSET_MS);
  const monthIndex = local.getUTCMonth() + months;
  const year = local.getUTCFullYear() + Math.floor(monthIndex / 12);
  const month = ((monthIndex % 12) + 12) % 12;
  const day = Math.min(local.getUTCDate(), daysInMonth(year, month));
  const shifted = Date.UTC(
    year,
    month,
    day,
    local.getUTCHours(),
    local.getUTCMinutes(),
    local.getUTCSeconds(),
    local.getUTCMilliseconds(),
  );
  return new Date(shifted - IST_OFFSET_MS);
}

/**
 * The period a new payment buys: from max(now, the current period end) when
 * the current period is still running, otherwise from now.
 */
export function nextPaidPeriod(
  plan: SubscriptionPlan,
  now: Date,
  runningPeriodEnd: Date | null,
): { start: Date; end: Date; extendsFrom: Date } {
  const extendsFrom = runningPeriodEnd && runningPeriodEnd.getTime() > now.getTime() ? runningPeriodEnd : now;
  return { start: extendsFrom, end: addCalendarMonthsIst(extendsFrom, PLAN_PERIOD_MONTHS[plan]), extendsFrom };
}

/** When an active member may buy the next period (31 days before the end). */
export function renewalOpensAt(periodEnd: Date): Date {
  return new Date(periodEnd.getTime() - RENEWAL_WINDOW_MS);
}
