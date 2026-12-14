/**
 * Display formatting for dates and numbers (isomorphic, en-IN, Asia/Kolkata).
 *
 * Output is deterministic: it does not depend on the runtime's time zone or
 * ICU data, so the server and the browser render identical strings.
 * Asia/Kolkata has used a fixed UTC+05:30 offset with no daylight saving since
 * 1945, so the offset is applied directly.
 */

export type DateInput = string | number | Date;

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

function toDate(value: DateInput): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new RangeError("format: invalid date");
  return date;
}

interface IstParts {
  year: number;
  monthIndex: number;
  day: number;
  hours: number;
  minutes: number;
}

function istParts(value: DateInput): IstParts {
  const shifted = new Date(toDate(value).getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    monthIndex: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    hours: shifted.getUTCHours(),
    minutes: shifted.getUTCMinutes(),
  };
}

/** "11 Dec 2026" (calendar date in India). */
export function formatDate(value: DateInput): string {
  const { year, monthIndex, day } = istParts(value);
  return `${day} ${MONTHS[monthIndex]} ${year}`;
}

/** "11 Dec 2026, 3:05 pm" (India time). */
export function formatDateTime(value: DateInput): string {
  const { hours, minutes } = istParts(value);
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  const meridiem = hours < 12 ? "am" : "pm";
  return `${formatDate(value)}, ${hour12}:${String(minutes).padStart(2, "0")} ${meridiem}`;
}

/** "Dec 2026" (month and year in India). */
export function formatMonthYear(value: DateInput): string {
  const { year, monthIndex } = istParts(value);
  return `${MONTHS[monthIndex]} ${year}`;
}

/** "2026-12-11": the calendar date in India, for <input type="date"> values. */
export function toIstDateInputValue(value: DateInput): string {
  const { year, monthIndex, day } = istParts(value);
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const RELATIVE_STEPS = [
  { unit: "minute", ms: 60_000, limit: 45 },
  { unit: "hour", ms: 3_600_000, limit: 22 },
  { unit: "day", ms: 86_400_000, limit: 26 },
  { unit: "month", ms: 2_629_800_000, limit: 11 },
  { unit: "year", ms: 31_557_600_000, limit: Number.POSITIVE_INFINITY },
] as const;

/**
 * "just now", "5 minutes ago", "3 days ago", "in 2 hours". `now` defaults to
 * the current time; pass it explicitly for stable output in tests.
 */
export function formatRelative(value: DateInput, now: DateInput = Date.now()): string {
  const diffMs = toDate(value).getTime() - toDate(now).getTime();
  const absMs = Math.abs(diffMs);
  if (absMs < 45_000) return "just now";
  for (const step of RELATIVE_STEPS) {
    const amount = Math.max(1, Math.round(absMs / step.ms));
    if (amount < step.limit) {
      const label = `${amount} ${step.unit}${amount === 1 ? "" : "s"}`;
      return diffMs < 0 ? `${label} ago` : `in ${label}`;
    }
  }
  return formatDate(value);
}

const numberFormats = new Map<number, Intl.NumberFormat>();

/** Indian digit grouping: 1234567 → "12,34,567". At most `maxFractionDigits` decimals. */
export function formatNumber(value: number, maxFractionDigits = 2): string {
  if (!Number.isFinite(value)) throw new RangeError("formatNumber: value must be a finite number");
  let formatter = numberFormats.get(maxFractionDigits);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-IN", { maximumFractionDigits: maxFractionDigits });
    numberFormats.set(maxFractionDigits, formatter);
  }
  return formatter.format(value);
}

/**
 * Count plus the right word form: pluralize(1, "proposal") → "1 proposal",
 * pluralize(1200, "job") → "1,200 jobs", pluralize(2, "person", "people").
 */
export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${formatNumber(count)} ${count === 1 ? singular : plural}`;
}
