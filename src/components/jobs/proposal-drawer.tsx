"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileSignatureIcon, UserRoundIcon } from "lucide-react";
import { MessageButton } from "@/components/messages/message-button";
import { AttachmentList } from "@/components/proposals/attachment-list";
import { PortfolioRefList } from "@/components/proposals/portfolio-ref-list";
import { ProposalTimeline } from "@/components/proposals/proposal-timeline";
import { RatingSummary } from "@/components/proposals/rating-summary";
import { toRoute } from "@/components/layout/nav";
import { useViewer } from "@/components/layout/viewer-provider";
import { KeyValueList } from "@/components/shared/key-value-list";
import { Money, MoneyRange } from "@/components/shared/money";
import { RichTextDisplay } from "@/components/shared/rich-text-display";
import { StatusBadge } from "@/components/shared/status-badge";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { formatDate, pluralize } from "@/lib/format";
import type { ProposalReviewDTO } from "@/server/services/proposals/types";
import { ClientNoteForm } from "./client-note-form";
import { ReviewActions } from "./review-actions";

export interface ProposalDrawerProps {
  review: ProposalReviewDTO;
  /** Where closing the drawer goes (the same page without `?proposal=`). */
  closeHref: Route;
}

/** One proposal in full, with the client's review actions. Opened by `?proposal=<id>`. */
export function ProposalDrawer({ review, closeHref }: ProposalDrawerProps) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const freelancer = review.freelancer;
  const underReview = review.status === "SUBMITTED" || review.status === "SHORTLISTED";
  const hireable = underReview && (review.job.status === "OPEN" || review.job.status === "PAUSED");

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) router.replace(closeHref, { scroll: false });
      }}
    >
      <SheetContent side="right" className="w-full gap-0 p-0 data-[side=right]:sm:max-w-xl">
        <SheetHeader className="border-b p-4 pr-12">
          <div className="flex items-start gap-3">
            <UserAvatar name={freelancer.fullName} src={freelancer.avatarUrl} seed={freelancer.id} size="lg" />
            <div className="min-w-0 space-y-1">
              <SheetTitle className="truncate">{freelancer.fullName}</SheetTitle>
              <SheetDescription className="line-clamp-2">
                {freelancer.headline ?? `Proposal for ${review.job.title}`}
              </SheetDescription>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <StatusBadge kind="proposal" status={review.status} />
                <RatingSummary ratingAvg={freelancer.ratingAvg} ratingCount={freelancer.ratingCount} />
                <span className="text-muted-foreground">{pluralize(freelancer.jobsCompleted, "job")} completed</span>
              </div>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 space-y-6 overflow-y-auto p-4">
          <KeyValueList
            layout="grid"
            columns={2}
            items={[
              {
                label: "Bid",
                value: <Money amount={review.bidAmount} per={review.bidType === "HOURLY" ? "hour" : undefined} />,
                hint: (
                  <>
                    Your budget: <MoneyRange min={review.job.budgetMin} max={review.job.budgetMax} per={review.job.budgetType === "HOURLY" ? "hour" : undefined} />
                  </>
                ),
              },
              { label: "Delivery", value: pluralize(review.deliveryDays, "day") },
              { label: "Sent", value: formatDate(review.submittedAt) },
              { label: "Location", value: freelancer.country ?? "Not shared" },
              {
                label: "Skill match",
                value: review.skillMatch.total > 0 ? `${review.skillMatch.matched} of ${review.skillMatch.total} job skills` : "None listed",
                hint: review.skillMatch.names.length > 0 ? review.skillMatch.names.join(", ") : undefined,
              },
              { label: "Invited by you", value: review.invited ? "Yes" : "No" },
            ]}
          />

          <section aria-labelledby="cover-letter-heading" className="space-y-2">
            <h3 id="cover-letter-heading" className="type-title-4">
              Cover letter
            </h3>
            <RichTextDisplay text={review.coverLetter} className="text-sm" />
          </section>

          {review.portfolio.length > 0 ? (
            <section aria-labelledby="portfolio-heading" className="space-y-2">
              <h3 id="portfolio-heading" className="type-title-4">
                Portfolio
              </h3>
              <PortfolioRefList items={review.portfolio} />
            </section>
          ) : null}

          {review.attachments.length > 0 ? (
            <section aria-labelledby="attachments-heading" className="space-y-2">
              <h3 id="attachments-heading" className="type-title-4">
                Attachments
              </h3>
              <AttachmentList files={review.attachments} />
            </section>
          ) : null}

          <Separator />
          {readOnly ? (
            review.clientNote ? (
              <section aria-labelledby="note-heading" className="space-y-1">
                <h3 id="note-heading" className="type-title-4">
                  Private note
                </h3>
                <RichTextDisplay text={review.clientNote} className="text-sm text-muted-foreground" />
              </section>
            ) : null
          ) : (
            <ClientNoteForm key={review.id} proposalId={review.id} note={review.clientNote} />
          )}

          <section aria-labelledby="history-heading" className="space-y-3">
            <h3 id="history-heading" className="type-title-4">
              History
            </h3>
            <ProposalTimeline history={review.history} perspective="client" />
          </section>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t p-4">
          {freelancer.profileVisible && freelancer.username ? (
            <Button asChild variant="ghost">
              <Link href={toRoute(`/freelancers/${freelancer.username}`)}>
                <UserRoundIcon data-icon="inline-start" aria-hidden />
                Profile
              </Link>
            </Button>
          ) : null}
          {readOnly ? null : (
            <MessageButton
              userId={freelancer.id}
              context={{ type: "PROPOSAL", jobId: review.jobId, proposalId: review.id }}
              label="Message"
              variant="outline"
            />
          )}
          <ReviewActions proposalId={review.id} status={review.status} freelancerName={freelancer.fullName} />
          {hireable && !readOnly ? (
            <Button asChild className="sm:ml-auto">
              <Link href={toRoute(`/client/contracts/new?proposal=${review.id}`)}>
                <FileSignatureIcon data-icon="inline-start" aria-hidden />
                Hire
              </Link>
            </Button>
          ) : null}
          {review.contractId ? (
            <Button asChild variant="outline" className="sm:ml-auto">
              <Link href={toRoute(`/client/contracts/${review.contractId}`)}>View contract</Link>
            </Button>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
