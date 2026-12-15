import { StarIcon } from "lucide-react";
import { ratingValueLabel } from "@/components/marketplace/labels";
import { pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";

/** "★ 4.8 (12 reviews)", or "No reviews yet". */
export function RatingSummary({ ratingAvg, ratingCount, className }: { ratingAvg: number; ratingCount: number; className?: string }) {
  if (ratingCount <= 0) return <span className={cn("text-muted-foreground", className)}>No reviews yet</span>;
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap", className)}>
      <StarIcon aria-hidden className="size-3.5 fill-current text-warning" />
      <span className="tabular-nums">{ratingValueLabel(ratingAvg)}</span>
      <span className="text-muted-foreground">
        ({pluralize(ratingCount, "review")})
      </span>
    </span>
  );
}
