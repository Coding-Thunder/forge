import type { ReactNode } from "react";
import { MessageSquareQuoteIcon } from "lucide-react";
import { SAMPLE_REVIEW } from "@/components/marketplace/sample-copy";
import { ReportButton } from "@/components/reports/report-button";
import { RichTextDisplay } from "@/components/shared/rich-text-display";
import { SampleBadge } from "@/components/shared/sample-badge";
import { Section } from "@/components/shared/section";
import { formatDate } from "@/lib/format";
import type { ContractWorkspaceDTO, ReviewViewDTO } from "@/server/services/contracts/types";
import { ReviewForm } from "./review-form";
import { StarRating } from "./star-rating";

function ReviewCard({ review, reportable }: { review: ReviewViewDTO; reportable: boolean }) {
  return (
    <article className="space-y-2 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <StarRating rating={review.rating} size="md" />
          <span className="type-caption text-muted-foreground">{formatDate(review.createdAt)}</span>
          {review.isDemo ? <SampleBadge label={SAMPLE_REVIEW} /> : null}
        </div>
        {reportable ? <ReportButton targetType="REVIEW" targetId={review.id} variant="icon" /> : null}
      </div>
      {review.comment ? (
        <RichTextDisplay text={review.comment} className="text-sm" />
      ) : (
        <p className="text-sm text-muted-foreground">No comment.</p>
      )}
      <p className="type-caption text-muted-foreground">By {review.reviewerName}</p>
    </article>
  );
}

/**
 * Reviews on a completed contract: the viewer's own (or the form while the
 * review period is open) and the other party's.
 */
export function ReviewPanel({ workspace }: { workspace: ContractWorkspaceDTO }) {
  const { contract, reviews, can, viewerParty } = workspace;
  if (contract.status !== "COMPLETED") return null;
  const other = viewerParty === "CLIENT" ? workspace.freelancer : workspace.client;
  const windowEnds = reviews.windowEndsAt ? formatDate(reviews.windowEndsAt) : null;

  let mine: ReactNode;
  if (reviews.mine) {
    mine = <ReviewCard review={reviews.mine} reportable={false} />;
  } else if (can.review) {
    mine = (
      <div className="rounded-lg border bg-card p-4">
        <ReviewForm contractId={contract.id} otherPartyName={other.fullName} reviewing={viewerParty === "CLIENT" ? "FREELANCER" : "CLIENT"} />
      </div>
    );
  } else {
    mine = (
      <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
        {reviews.open
          ? "Your review for this contract is no longer shown."
          : windowEnds
            ? `The review period ended on ${windowEnds}.`
            : "Reviews are closed for this contract."}
      </p>
    );
  }

  return (
    <Section
      title="Reviews"
      description={
        reviews.open && windowEnds
          ? `Each of you can review the other once, until ${windowEnds}.`
          : "Each party can review the other once after the contract is completed."
      }
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <h3 className="type-label text-muted-foreground">Your review of {other.fullName}</h3>
          {mine}
        </div>
        <div className="space-y-2">
          <h3 className="type-label text-muted-foreground">{other.fullName}&apos;s review of you</h3>
          {reviews.theirs ? (
            <ReviewCard review={reviews.theirs} reportable />
          ) : (
            <div className="flex items-start gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              <MessageSquareQuoteIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>
                {other.fullName} has not left a review
                {reviews.open && windowEnds ? ` yet. They can until ${windowEnds}.` : "."}
              </span>
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}
