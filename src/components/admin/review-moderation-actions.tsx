"use client";

import { RotateCcwIcon, Trash2Icon } from "lucide-react";
import { ReasonDialog } from "@/components/admin/reason-dialog";
import { Button } from "@/components/ui/button";
import { LIMITS } from "@/lib/domain/limits";
import { ADMIN_REASON_MIN, moderateReviewSchema } from "@/lib/validation/admin";
import { moderateReviewAction } from "@/server/actions/admin/reviews";

/**
 * Remove or restore a review with a reason (F8). Removal hides it everywhere
 * and recalculates the rating. Sample reviews (§17) are moderated the same
 * way; their reviewers are never told.
 */
export function ReviewModerationActions({ review }: { review: { id: string; removed: boolean; isDemo: boolean } }) {
  const max = LIMITS.job.moderationReasonMax;
  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      {review.removed ? (
        <ReasonDialog
          trigger={
            <Button variant="ghost" size="sm">
              <RotateCcwIcon data-icon="inline-start" aria-hidden />
              Restore review
            </Button>
          }
          title="Restore this review?"
          description={`The review appears on the profile and the contract again and the rating is recalculated${review.isDemo ? "." : ", and the reviewer is told."}`}
          confirmLabel="Restore review"
          minLength={ADMIN_REASON_MIN}
          maxLength={max}
          schema={moderateReviewSchema}
          buildInput={(reason) => ({ reviewId: review.id, action: "RESTORE" as const, reason })}
          action={moderateReviewAction}
        />
      ) : (
        <ReasonDialog
          trigger={
            <Button variant="ghost" size="sm" className="text-destructive">
              <Trash2Icon data-icon="inline-start" aria-hidden />
              Remove review
            </Button>
          }
          title="Remove this review?"
          description={
            review.isDemo
              ? "This is a sample review. It disappears from the profile and the contract, and the rating is recalculated. You can restore it later."
              : "The review disappears from the profile and the contract, the rating is recalculated, and the reviewer gets a notification with the reason. You can restore it later."
          }
          confirmLabel="Remove review"
          destructive
          reasonHint={review.isDemo ? undefined : "The reviewer sees this reason."}
          minLength={ADMIN_REASON_MIN}
          maxLength={max}
          schema={moderateReviewSchema}
          buildInput={(reason) => ({ reviewId: review.id, action: "REMOVE" as const, reason })}
          action={moderateReviewAction}
        />
      )}
    </div>
  );
}
