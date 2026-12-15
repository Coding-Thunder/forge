import { MessageSquareQuoteIcon } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { SampleBadge } from "@/components/shared/sample-badge";
import { UserAvatar } from "@/components/shared/user-avatar";
import { formatMonthYear } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PublicReviewDTO } from "@/server/services/marketplace/types";
import { StarRating } from "./rating-summary";
import { SAMPLE_REVIEW } from "./sample-copy";

export interface ReviewListProps {
  reviews: PublicReviewDTO[];
  /** Shown when there are no reviews. */
  emptyTitle?: string;
  emptyDescription?: string;
  className?: string;
}

/**
 * Reviews from clients. A review written in a sample contract carries the
 * "Sample review" label and is never presented as a testimonial (§17).
 * Server-safe.
 */
export function ReviewList({
  reviews,
  emptyTitle = "No reviews yet",
  emptyDescription = "Reviews appear here after clients complete contracts with this freelancer.",
  className,
}: ReviewListProps) {
  if (reviews.length === 0) {
    return <EmptyState icon={MessageSquareQuoteIcon} title={emptyTitle} description={emptyDescription} size="compact" className={className} />;
  }
  return (
    <ul className={cn("divide-y rounded-lg border bg-card", className)}>
      {reviews.map((review) => (
        <li key={review.id} className="space-y-2 p-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <StarRating rating={review.rating} />
            <span className="type-caption text-muted-foreground">{formatMonthYear(review.createdAt)}</span>
            {review.isDemo ? <SampleBadge label={SAMPLE_REVIEW} /> : null}
          </div>
          {review.contract ? <p className="text-sm font-medium break-words text-foreground">{review.contract.title}</p> : null}
          {review.comment ? (
            <p className="text-sm break-words whitespace-pre-line text-pretty text-muted-foreground">{review.comment}</p>
          ) : null}
          <div className="flex items-center gap-2 pt-1">
            <UserAvatar name={review.reviewer.fullName} src={review.reviewer.avatarUrl} seed={review.reviewer.id} size="sm" />
            <span className="text-sm text-foreground">{review.reviewer.fullName}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
