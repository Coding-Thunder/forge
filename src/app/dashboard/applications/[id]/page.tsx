import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLinkIcon, FileSignatureIcon } from "lucide-react";
import { MessageButton } from "@/components/messages/message-button";
import { AttachmentList } from "@/components/proposals/attachment-list";
import { EditProposalDialog } from "@/components/proposals/edit-proposal-dialog";
import { PortfolioRefList } from "@/components/proposals/portfolio-ref-list";
import { ProposalTimeline } from "@/components/proposals/proposal-timeline";
import { RatingSummary } from "@/components/proposals/rating-summary";
import { WithdrawProposalButton } from "@/components/proposals/withdraw-proposal-button";
import { toRoute } from "@/components/layout/nav";
import { KeyValueList } from "@/components/shared/key-value-list";
import { Money, MoneyRange } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { RichTextDisplay } from "@/components/shared/rich-text-display";
import { Section } from "@/components/shared/section";
import { StatusBadge } from "@/components/shared/status-badge";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { JOB_STATUS_LABELS } from "@/lib/domain/enums";
import { rupeesInputFromMinor } from "@/lib/forms";
import { formatDate, formatMonthYear, formatNumber, pluralize } from "@/lib/format";
import { requireRole } from "@/server/auth/viewer";
import { getFreelancerProposal, listPortfolioOptions } from "@/server/services/proposals/read";

export const metadata: Metadata = { title: "Proposal" };

export default async function FreelancerProposalPage({ params, searchParams }: PageProps<"/dashboard/applications/[id]">) {
  const viewer = await requireRole("FREELANCER");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const proposal = await getFreelancerProposal(viewer, id);
  if (!proposal) notFound();

  const readOnly = Boolean(viewer.supportView);
  const portfolio = proposal.canEdit && !readOnly ? await listPortfolioOptions(viewer) : [];
  const underReview = proposal.status === "SUBMITTED" || proposal.status === "SHORTLISTED";
  const jobClosed = proposal.job.status !== "OPEN";
  const client = proposal.client;

  return (
    <>
      <PageHeader
        title={proposal.job.title}
        breadcrumbs={[{ label: "My proposals", href: toRoute("/dashboard/applications") }, { label: proposal.job.title }]}
        meta={
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <StatusBadge kind="proposal" status={proposal.status} />
            <span>Sent {formatDate(proposal.submittedAt)}</span>
          </div>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {proposal.job.listed ? (
              <Button asChild variant="ghost">
                <Link href={toRoute(`/jobs/${proposal.job.slug}`)}>
                  <ExternalLinkIcon data-icon="inline-start" aria-hidden />
                  View job
                </Link>
              </Button>
            ) : null}
            {readOnly ? null : (
              <MessageButton
                userId={client.id}
                context={{ type: "PROPOSAL", jobId: proposal.job.id, proposalId: proposal.id }}
                label="Message client"
                variant="outline"
              />
            )}
            {proposal.canWithdraw && !readOnly ? <WithdrawProposalButton proposalId={proposal.id} jobTitle={proposal.job.title} /> : null}
            {proposal.canEdit && !readOnly ? (
              <EditProposalDialog
                jobTitle={proposal.job.title}
                jobId={proposal.job.id}
                proposalId={proposal.id}
                defaultOpen={query.edit === "1"}
                closeHref={toRoute(`/dashboard/applications/${proposal.id}`)}
                budget={{ type: proposal.job.budgetType, min: proposal.job.budgetMin, max: proposal.job.budgetMax }}
                defaults={{
                  coverLetter: proposal.coverLetter,
                  bidAmount: rupeesInputFromMinor(proposal.bidAmount),
                  deliveryDays: String(proposal.deliveryDays),
                  portfolioRefs: proposal.portfolio.filter((item) => item.available).map((item) => item.id),
                  attachmentIds: proposal.attachments.map((file) => file.file),
                }}
                attachments={proposal.attachments}
                portfolio={portfolio}
              />
            ) : null}
            {proposal.contractId ? (
              <Button asChild>
                <Link href={toRoute(`/dashboard/projects/${proposal.contractId}`)}>
                  <FileSignatureIcon data-icon="inline-start" aria-hidden />
                  View contract
                </Link>
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="space-y-6">
        {underReview && jobClosed ? (
          <Alert>
            <AlertDescription>
              This job is {JOB_STATUS_LABELS[proposal.job.status].toLowerCase()}, so the client may not be reviewing proposals right now.
            </AlertDescription>
          </Alert>
        ) : null}
        {proposal.status === "WITHDRAWN" && proposal.job.status === "OPEN" && proposal.job.listed ? (
          <Alert>
            <AlertDescription>
              You withdrew this proposal. The job is still open, so you can{" "}
              <Link href={toRoute(`/jobs/${proposal.job.slug}/apply`)} className="font-medium text-foreground underline underline-offset-4">
                apply again
              </Link>
              .
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-6">
            <Section variant="card" title="Your proposal">
              <KeyValueList
                layout="grid"
                columns={2}
                items={[
                  { label: proposal.bidType === "HOURLY" ? "Hourly rate" : "Bid", value: <Money amount={proposal.bidAmount} per={proposal.bidType === "HOURLY" ? "hour" : undefined} /> },
                  { label: "Delivery", value: pluralize(proposal.deliveryDays, "day") },
                  {
                    label: "Client's budget",
                    value: <MoneyRange min={proposal.job.budgetMin} max={proposal.job.budgetMax} per={proposal.job.budgetType === "HOURLY" ? "hour" : undefined} />,
                  },
                  { label: "Job status", value: JOB_STATUS_LABELS[proposal.job.status] },
                ]}
              />
              <div className="mt-6 space-y-2">
                <h3 className="type-label">Cover letter</h3>
                <RichTextDisplay text={proposal.coverLetter} className="text-sm" />
              </div>
              {proposal.portfolio.length > 0 ? (
                <div className="mt-6 space-y-2">
                  <h3 className="type-label">Portfolio projects</h3>
                  <PortfolioRefList items={proposal.portfolio} />
                </div>
              ) : null}
              {proposal.attachments.length > 0 ? (
                <div className="mt-6 space-y-2">
                  <h3 className="type-label">Attachments</h3>
                  <AttachmentList files={proposal.attachments} />
                </div>
              ) : null}
            </Section>
          </div>

          <div className="space-y-6">
            <Section variant="card" title="Status">
              <ProposalTimeline history={proposal.history} perspective="freelancer" />
            </Section>
            <Section variant="card" title="Client">
              <div className="flex items-start gap-3">
                <UserAvatar name={client.displayName} src={client.avatarUrl} seed={client.id} shape="square" size="lg" />
                <div className="min-w-0 space-y-1 text-sm">
                  <p className="font-medium text-foreground">{client.displayName}</p>
                  {client.country ? <p className="text-muted-foreground">{client.country}</p> : null}
                  <RatingSummary ratingAvg={client.ratingAvg} ratingCount={client.ratingCount} />
                </div>
              </div>
              <KeyValueList
                className="mt-4"
                items={[
                  { label: "Jobs posted", value: formatNumber(client.jobsPosted) },
                  { label: "Hires", value: formatNumber(client.hires) },
                  { label: "Member since", value: formatMonthYear(client.memberSince) },
                ]}
              />
            </Section>
          </div>
        </div>
      </div>
    </>
  );
}
