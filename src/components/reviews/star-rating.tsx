import { StarIcon } from "lucide-react";
import { RATING_MAX } from "@/lib/validation/reviews";
import { cn } from "@/lib/utils";

/** A read-only star rating with a text alternative ("Rated 4 out of 5"). */
export function StarRating({ rating, size = "sm", className }: { rating: number; size?: "sm" | "md"; className?: string }) {
  const filled = Math.round(rating);
  return (
    <span role="img" aria-label={`Rated ${rating} out of ${RATING_MAX}`} className={cn("inline-flex items-center gap-0.5", className)}>
      {Array.from({ length: RATING_MAX }, (_, index) => (
        <StarIcon
          key={index}
          aria-hidden
          className={cn(
            size === "sm" ? "size-3.5" : "size-4.5",
            index < filled ? "fill-primary text-primary" : "fill-transparent text-muted-foreground/40",
          )}
        />
      ))}
    </span>
  );
}
