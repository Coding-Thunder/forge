import type { Metadata } from "next";
import Link from "next/link";
import { MailOpenIcon } from "lucide-react";
import { LinkTabs } from "@/components/jobs/link-tabs";
import { InvitationActions } from "@/components/proposals/invitation-actions";
import { toRoute } from "@/components/layout/nav";
import { EmptyState } from "@/components/shared/empty-state";
import { MoneyRange } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { RelativeTime } from "@/components/shared/relative-time";
import { RichTextDisplay } from "@/components/shared/rich-text-display";
import { StatusBadge } from "@/components/shared/status-badge";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { parsePageParams } from "@/lib/pagination";
import { INVITATION_TAB_LABELS, INVITATION_TABS, isInvitationTab, type InvitationTab } from "@/lib/validation/invitations";
import { requireRole } from "@/server/auth/viewer";
import { listFreelancerInvitations } from "@/server/services/invitations/read";
import type { FreelancerInvitationDTO } from "@/server/services/invitations/types";

export const metadata: Metadata = { title: "Invitations" };

const EMPTY_COPY: Record<InvitationTab, { title: string; description: string }> = {
  pending: {
    title: "No pending invitations",
    description: "When a client invites you to apply to a job, it appears here. A complete public profile helps clients find you.",
  },
  responded: { title: "No answered invitations", description: "Invitations you accept or decline are kept here." },
  expired: { title: "No expired invitations", description: "Invitations you don't answer within 14 days expire and move here." },
};

function InvitationNextStep({ invitation, readOnly }: { invitation: FreelancerInvitationDTO; readOnly: boolean }) {
  if (invitation.proposal && invitation.proposal.status !== "WITHDRAWN") {
    return (
      <Button asChild variant="outline">
        <Link href={toRoute(`/dashboard/applications/${invitation.proposal.id}`)}>View your proposal</Link>
      </Button>
    );
  }
  if (invitation.status === "PENDING" && !readOnly) {
    return (
      <InvitationActions
        invitationId={invitation.id}
        jobTitle={invitation.job.title}
        clientName={invitation.client.displayName}
        canAccept={invitation.job.acceptingProposals}
      />
    );
  }
  if (invitation.status === "ACCEPTED" && invitation.job.acceptingProposals) {
    return (
      <Button asChild>
        <Link href={toRoute(`/jobs/${invitation.job.slug}/apply?invitation=${invitation.id}`)}>Apply now</Link>
      </Button>
    );
  }
  return null;
}

export default async function FreelancerInvitationsPage({ searchParams }: PageProps<"/dashboard/invitations">) {
  const viewer = await requireRole("FREELANCER");
  const query = await searchParams;
  const tab: InvitationTab = isInvitationTab(query.tab) ? query.tab : "pending";
  const { page, counts } = await listFreelancerInvitations(viewer, tab, parsePageParams(query));
  const readOnly = Boolean(viewer.supportView);

  return (
    <>
      <PageHeader title="Invitations" description="Clients who would like you to apply to their jobs. Invitations last 14 days." />
      <div className="space-y-4">
        <LinkTabs
          label="Invitation status"
          active={tab}
          tabs={INVITATION_TABS.map((key) => ({
            key,
            label: INVITATION_TAB_LABELS[key],
            count: counts[key],
            href: toRoute(key === "pending" ? "/dashboard/invitations" : `/dashboard/invitations?tab=${key}`),
          }))}
        />
        {page.items.length === 0 ? (
          <EmptyState
            icon={MailOpenIcon}
            title={EMPTY_COPY[tab].title}
            description={EMPTY_COPY[tab].description}
            action={
              <Button asChild variant="outline">
                <Link href={toRoute(tab === "pending" ? "/dashboard/profile" : "/dashboard/jobs")}>
                  {tab === "pending" ? "Review your profile" : "Find jobs"}
                </Link>
              </Button>
            }
          />
        ) : (
          <ul className="space-y-3">
            {page.items.map((invitation) => (
              <li key={invitation.id}>
                <article className="space-y-3 rounded-lg border bg-card p-4 shadow-2xs">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex min-w-0 gap-3">
                      <UserAvatar
                        name={invitation.client.displayName}
                        src={invitation.client.avatarUrl}
                        seed={invitation.client.id}
                        shape="square"
                        size="lg"
                      />
                      <div className="min-w-0 space-y-1">
                        <h2 className="font-medium text-foreground">
                          {invitation.job.acceptingProposals ? (
                            <Link href={toRoute(`/jobs/${invitation.job.slug}`)} className="line-clamp-2 hover:underline">
                              {invitation.job.title}
                            </Link>
                          ) : (
                            <span className="line-clamp-2">{invitation.job.title}</span>
                          )}
                        </h2>
                        <p className="text-sm text-muted-foreground">
                          {invitation.client.displayName}
                          {invitation.client.country ? ` · ${invitation.client.country}` : ""}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                          <StatusBadge kind="invitation" status={invitation.status} />
                          <MoneyRange
                            min={invitation.job.budgetMin}
                            max={invitation.job.budgetMax}
                            per={invitation.job.budgetType === "HOURLY" ? "hour" : undefined}
                          />
                          <span className="text-muted-foreground">
                            {invitation.status === "PENDING" ? (
                              <>
                                Expires <RelativeTime date={invitation.expiresAt} />
                              </>
                            ) : invitation.respondedAt ? (
                              `Answered ${formatDate(invitation.respondedAt)}`
                            ) : (
                              `Invited ${formatDate(invitation.createdAt)}`
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0">
                      <InvitationNextStep invitation={invitation} readOnly={readOnly} />
                    </div>
                  </div>
                  {invitation.message ? (
                    <blockquote className="border-l-2 pl-3 text-sm text-muted-foreground">
                      <RichTextDisplay text={invitation.message} />
                    </blockquote>
                  ) : null}
                  {invitation.status === "PENDING" && !invitation.job.acceptingProposals ? (
                    <p className="type-caption text-muted-foreground">This job is no longer taking proposals.</p>
                  ) : null}
                </article>
              </li>
            ))}
          </ul>
        )}
        <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="invitations" />
      </div>
    </>
  );
}
