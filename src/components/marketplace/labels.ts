import { pluralize } from "@/lib/format";
import type { LastActiveBucket } from "@/server/services/marketplace/types";

/**
 * Small display helpers shared by the marketplace components (isomorphic,
 * no React).
 */

/** "No proposals yet", "1 proposal", "24 proposals". */
export function proposalCountLabel(count: number): string {
  return count > 0 ? pluralize(count, "proposal") : "No proposals yet";
}

/** "Pune, India", "India", or null when neither is known. */
export function locationLabel(city: string | null | undefined, country: string | null | undefined): string | null {
  const parts = [city?.trim(), country?.trim()].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(", ") : null;
}

const LAST_ACTIVE_LABELS: Record<LastActiveBucket, string> = {
  TODAY: "Active today",
  THIS_WEEK: "Active this week",
  THIS_MONTH: "Active this month",
  EARLIER: "Active more than a month ago",
};

export function lastActiveLabel(bucket: LastActiveBucket | null): string | null {
  return bucket ? LAST_ACTIVE_LABELS[bucket] : null;
}

/** "4.8", "5.0" (always one decimal, so ratings line up in a list). */
export function ratingValueLabel(ratingAvg: number): string {
  return (Math.round(ratingAvg * 10) / 10).toFixed(1);
}

/** "4.8 out of 5 from 23 reviews", or "No reviews yet". */
export function ratingSummaryLabel(ratingAvg: number, ratingCount: number): string {
  if (ratingCount <= 0) return "No reviews yet";
  return `${ratingValueLabel(ratingAvg)} out of 5 from ${pluralize(ratingCount, "review")}`;
}

/** "3 jobs completed", or null for none (nothing to show yet). */
export function jobsCompletedLabel(count: number): string | null {
  return count > 0 ? `${pluralize(count, "job")} completed` : null;
}
