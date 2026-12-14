import { StarIcon } from "lucide-react";
import { pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ratingSummaryLabel, ratingValueLabel } from "./labels";

export interface RatingSummaryProps {
  ratingAvg: number;
  ratingCount: number;
  /** `compact`: "4.8 (23)". `full`: "4.8 · 23 reviews". */
  variant?: "compact" | "full";
  className?: string;
}

/** Average rating with its review count; "No reviews yet" when there are none. Server-safe. */
export function RatingSummary({ ratingAvg, ratingCount, variant = "compact", className }: RatingSummaryProps) {
  if (ratingCount <= 0) {
    return <span className={cn("text-muted-foreground", className)}>No reviews yet</span>;
  }
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap", className)}>
      <StarIcon aria-hidden className="size-3.5 fill-primary text-primary" />
      <span className="sr-only">{ratingSummaryLabel(ratingAvg, ratingCount)}</span>
      <span aria-hidden className="font-medium text-foreground tabular-nums">
        {ratingValueLabel(ratingAvg)}
      </span>
      <span aria-hidden className="text-muted-foreground">
        {variant === "compact" ? `(${ratingCount})` : `· ${pluralize(ratingCount, "review")}`}
      </span>
    </span>
  );
}

export interface StarRatingProps {
  /** Whole stars, 1–5. */
  rating: number;
  className?: string;
}

/** Five stars with `rating` filled, for a single review. Server-safe. */
export function StarRating({ rating, className }: StarRatingProps) {
  const filled = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span role="img" aria-label={`${filled} out of 5 stars`} className={cn("inline-flex items-center gap-0.5", className)}>
      {Array.from({ length: 5 }, (_, index) => (
        <StarIcon
          key={index}
          aria-hidden
          className={cn("size-3.5", index < filled ? "fill-primary text-primary" : "fill-muted text-muted-foreground/40")}
        />
      ))}
    </span>
  );
}
