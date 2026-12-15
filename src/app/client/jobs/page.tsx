import type { Metadata } from "next";
import Link from "next/link";
import { BriefcaseBusinessIcon, PlusIcon } from "lucide-react";
import { JobStatusActions } from "@/components/jobs/job-status-actions";
import { LinkTabs } from "@/components/jobs/link-tabs";
import { toRoute } from "@/components/layout/nav";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/empty-state";
import { MoneyRange } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { RelativeTime } from "@/components/shared/relative-time";
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { parsePageParams } from "@/lib/pagination";
import { CLIENT_JOB_TAB_LABELS, CLIENT_JOB_TABS, type ClientJobTab } from "@/lib/validation/jobs";
import { requireRole } from "@/server/auth/viewer";
import { getClientJobsPage, getOpenJobAllowance, isClientJobTab } from "@/server/services/jobs/read";
import type { ClientJobListItemDTO } from "@/server/services/jobs/types";

export const metadata: Metadata = { title: "My jobs" };

const EMPTY_COPY: Record<ClientJobTab, { title: string; description: string }> = {
  open: { title: "No open jobs", description: "Post a job to start receiving proposals from freelancers." },
  drafts: { title: "No drafts", description: "Jobs you save without publishing wait here until you are ready." },
  paused: { title: "No paused jobs", description: "Pause an open job to stop new proposals for a while without closing it." },
  closed: { title: "No closed or filled jobs", description: "Jobs you close, and jobs you have hired for, are kept here." },
};

function timeColumn(tab: ClientJobTab): DataTableColumn<ClientJobListItemDTO> {
  if (tab === "open") {
    return { id: "published", header: "Published", cell: (job) => (job.publishedAt ? <RelativeTime date={job.publishedAt} /> : "Not yet") };
  }
  if (tab === "closed") {
    return { id: "closed", header: "Closed", cell: (job) => <RelativeTime date={job.closedAt ?? job.updatedAt} /> };
  }
  return { id: "updated", header: "Last edited", cell: (job) => <RelativeTime date={job.updatedAt} /> };
}

export default async function ClientJobsPage({ searchParams }: PageProps<"/client/jobs">) {
  const viewer = await requireRole("CLIENT");
  const query = await searchParams;
  const tab: ClientJobTab = isClientJobTab(query.tab) ? query.tab : "open";
  const [{ page, counts }, allowance] = await Promise.all([
    getClientJobsPage(viewer, tab, parsePageParams(query)),
    getOpenJobAllowance(viewer),
  ]);

  const columns: DataTableColumn<ClientJobListItemDTO>[] = [
    {
      id: "title",
      header: "Job",
      mobile: "title",
      className: "max-w-[22rem]",
      cell: (job) => (
        <div className="min-w-0 space-y-1">
          <Link href={toRoute(`/client/jobs/${job.id}`)} className="line-clamp-2 font-medium text-foreground hover:underline">
            {job.title}
          </Link>
          <div className="flex flex-wrap items-center gap-1.5">
            {job.visibility === "INVITE_ONLY" ? <ToneBadge tone="neutral" hideDot>Invite only</ToneBadge> : null}
            {job.moderationStatus === "REMOVED" ? <StatusBadge kind="moderation" status="REMOVED" label="Removed by FORGE" /> : null}
          </div>
        </div>
      ),
    },
    { id: "status", header: "Status", cell: (job) => <StatusBadge kind="job" status={job.status} /> },
    {
      id: "budget",
      header: "Budget",
      cell: (job) => <MoneyRange min={job.budgetMin} max={job.budgetMax} per={job.budgetType === "HOURLY" ? "hour" : undefined} />,
    },
    {
      id: "proposals",
      header: "Proposals",
      align: "right",
      cell: (job) => (
        <Link href={toRoute(`/client/jobs/${job.id}?tab=applicants`)} className="tabular-nums hover:underline">
          {job.proposalCount}
        </Link>
      ),
    },
    {
      id: "hired",
      header: "Hired",
      align: "right",
      cell: (job) => (
        <span className="tabular-nums">
          {job.hiredCount} of {job.freelancersNeeded}
        </span>
      ),
    },
    timeColumn(tab),
  ];

  return (
    <>
      <PageHeader
        title="My jobs"
        description={`${allowance.openJobsCount} of ${allowance.openJobsLimit} open jobs in use.`}
        actions={
          <Button asChild>
            <Link href={toRoute("/client/jobs/create")}>
              <PlusIcon data-icon="inline-start" aria-hidden />
              Post a job
            </Link>
          </Button>
        }
      />
      <div className="space-y-4">
        <LinkTabs
          label="Job status"
          active={tab}
          tabs={CLIENT_JOB_TABS.map((key) => ({
            key,
            label: CLIENT_JOB_TAB_LABELS[key],
            count: counts[key],
            href: toRoute(key === "open" ? "/client/jobs" : `/client/jobs?tab=${key}`),
          }))}
        />
        <DataTable
          caption={`${CLIENT_JOB_TAB_LABELS[tab]} jobs`}
          columns={columns}
          rows={page.items}
          getRowKey={(job) => job.id}
          mobile="cards"
          rowActions={(job) => (
            <JobStatusActions
              variant="menu"
              canOpen={allowance.canOpen}
              emailVerified={viewer.emailVerified}
              job={{
                id: job.id,
                slug: job.slug,
                title: job.title,
                status: job.status,
                moderationStatus: job.moderationStatus,
                canEdit: job.moderationStatus !== "REMOVED" && (viewer.isDemo ? job.status === "DRAFT" : ["DRAFT", "OPEN", "PAUSED"].includes(job.status)),
                canDelete: job.status === "DRAFT" && job.proposalCount === 0,
              }}
            />
          )}
          empty={
            // A sample account can't publish a job (§17), so its open tab points at reopening instead.
            viewer.isDemo && tab === "open" ? (
              <EmptyState
                icon={BriefcaseBusinessIcon}
                title={EMPTY_COPY.open.title}
                description="Reopen a paused or closed job to receive proposals. Sample accounts can save drafts but can't publish them."
              />
            ) : (
              <EmptyState
                icon={BriefcaseBusinessIcon}
                title={EMPTY_COPY[tab].title}
                description={EMPTY_COPY[tab].description}
                action={
                  <Button asChild variant={tab === "open" ? "default" : "outline"}>
                    <Link href={toRoute("/client/jobs/create")}>Post a job</Link>
                  </Button>
                }
              />
            )
          }
        />
        {page.totalPages > 1 ? (
          <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="jobs" />
        ) : null}
      </div>
    </>
  );
}
