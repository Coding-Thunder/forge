import Link from "next/link";
import { toRoute } from "@/components/layout/nav";
import { Money } from "@/components/shared/money";
import { RelativeTime } from "@/components/shared/relative-time";
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { JOB_STATUS_LABELS } from "@/lib/domain/enums";
import { pluralize } from "@/lib/format";
import type { FreelancerProposalListItemDTO } from "@/server/services/proposals/types";
import { WithdrawProposalButton } from "./withdraw-proposal-button";

/** One of the freelancer's proposals on /dashboard/applications. */
export function ProposalCard({ proposal, readOnly }: { proposal: FreelancerProposalListItemDTO; readOnly: boolean }) {
  const href = toRoute(`/dashboard/applications/${proposal.id}`);
  const underReview = proposal.status === "SUBMITTED" || proposal.status === "SHORTLISTED";
  const jobNotOpen = proposal.job.status !== "OPEN";

  return (
    <article className="flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-2xs sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-1.5">
        <h3 className="font-medium text-foreground">
          <Link href={href} className="line-clamp-2 hover:underline">
            {proposal.job.title}
          </Link>
        </h3>
        <p className="text-sm text-muted-foreground">{proposal.clientName}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <StatusBadge kind="proposal" status={proposal.status} />
          {jobNotOpen && underReview ? <ToneBadge tone="neutral">Job {JOB_STATUS_LABELS[proposal.job.status].toLowerCase()}</ToneBadge> : null}
          <span>
            <Money amount={proposal.bidAmount} per={proposal.bidType === "HOURLY" ? "hour" : undefined} />
          </span>
          <span className="text-muted-foreground">{pluralize(proposal.deliveryDays, "day")}</span>
          <span className="text-muted-foreground">
            Sent <RelativeTime date={proposal.submittedAt} />
          </span>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {proposal.contractId ? (
          <Button asChild size="sm">
            <Link href={toRoute(`/dashboard/projects/${proposal.contractId}`)}>View contract</Link>
          </Button>
        ) : null}
        {proposal.status === "SUBMITTED" && !readOnly ? (
          <Button asChild size="sm" variant="outline">
            <Link href={toRoute(`/dashboard/applications/${proposal.id}?edit=1`)}>Edit</Link>
          </Button>
        ) : null}
        {underReview && !readOnly ? <WithdrawProposalButton proposalId={proposal.id} jobTitle={proposal.job.title} size="sm" variant="ghost" /> : null}
        <Button asChild size="sm" variant="ghost">
          <Link href={href}>
            Details
            <span className="sr-only"> for {proposal.job.title}</span>
          </Link>
        </Button>
      </div>
    </article>
  );
}
