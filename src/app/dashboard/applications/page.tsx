import type { Metadata } from "next";
import Link from "next/link";
import { FileTextIcon } from "lucide-react";
import { LinkTabs } from "@/components/jobs/link-tabs";
import { ProposalCard } from "@/components/proposals/proposal-card";
import { toRoute } from "@/components/layout/nav";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { Button } from "@/components/ui/button";
import { parsePageParams } from "@/lib/pagination";
import {
  FREELANCER_PROPOSAL_TAB_LABELS,
  FREELANCER_PROPOSAL_TABS,
  isFreelancerProposalTab,
  type FreelancerProposalTab,
} from "@/lib/validation/proposals";
import { requireRole } from "@/server/auth/viewer";
import { listFreelancerProposals } from "@/server/services/proposals/read";

export const metadata: Metadata = { title: "My proposals" };

const EMPTY_COPY: Record<FreelancerProposalTab, string> = {
  all: "When you apply to jobs, your proposals and their progress appear here.",
  SUBMITTED: "Proposals the client has not acted on yet appear here.",
  SHORTLISTED: "When a client shortlists one of your proposals, it appears here.",
  ACCEPTED: "Proposals that led to a contract offer appear here.",
  REJECTED: "Proposals a client did not select appear here.",
  WITHDRAWN: "Proposals you withdraw appear here. You can apply again while the job is open.",
};

export default async function FreelancerApplicationsPage({ searchParams }: PageProps<"/dashboard/applications">) {
  const viewer = await requireRole("FREELANCER");
  const query = await searchParams;
  const tab: FreelancerProposalTab = isFreelancerProposalTab(query.status) ? query.status : "all";
  const { page, counts } = await listFreelancerProposals(viewer, tab, parsePageParams(query));
  const readOnly = Boolean(viewer.supportView);

  return (
    <>
      <PageHeader
        title="My proposals"
        description="Track every proposal you have sent, edit one before the client acts on it, or withdraw it."
        actions={
          <Button asChild variant="outline">
            <Link href={toRoute("/dashboard/jobs")}>Find jobs</Link>
          </Button>
        }
      />
      <div className="space-y-4">
        <LinkTabs
          label="Proposal status"
          active={tab}
          tabs={FREELANCER_PROPOSAL_TABS.map((key) => ({
            key,
            label: FREELANCER_PROPOSAL_TAB_LABELS[key],
            count: counts[key],
            href: toRoute(key === "all" ? "/dashboard/applications" : `/dashboard/applications?status=${key}`),
          }))}
        />
        {page.items.length === 0 ? (
          <EmptyState
            icon={FileTextIcon}
            title={tab === "all" ? "No proposals yet" : `No ${FREELANCER_PROPOSAL_TAB_LABELS[tab].toLowerCase()} proposals`}
            description={EMPTY_COPY[tab]}
            action={
              <Button asChild>
                <Link href={toRoute("/dashboard/jobs")}>Find jobs</Link>
              </Button>
            }
          />
        ) : (
          <ul className="space-y-3">
            {page.items.map((proposal) => (
              <li key={proposal.id}>
                <ProposalCard proposal={proposal} readOnly={readOnly} />
              </li>
            ))}
          </ul>
        )}
        <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="proposals" />
      </div>
    </>
  );
}
