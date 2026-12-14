import type { Metadata, Route } from "next";
import Link from "next/link";
import { FileTextIcon } from "lucide-react";
import { DATA_REALM_FILTER, enumOptions, hasFilters } from "@/components/admin/filters";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { DemoBadge } from "@/components/shared/demo-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar } from "@/components/shared/filter-bar";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { BUDGET_TYPES, BUDGET_TYPE_LABELS, PROPOSAL_STATUSES, PROPOSAL_STATUS_LABELS } from "@/lib/domain/enums";
import { formatDate, pluralize } from "@/lib/format";
import { parsePageParams } from "@/lib/pagination";
import { requireRole } from "@/server/auth/viewer";
import type { AdminUserRefDTO } from "@/server/services/admin/shared";
import { listAdminProposals, parseAdminProposalFilters, type AdminProposalListItemDTO } from "@/server/services/admin/oversight";

export const metadata: Metadata = { title: "Applications" };

const FILTER_PARAMS = ["status", "bid", "job", "user", "data"] as const;

function UserLink({ user }: { user: AdminUserRefDTO | null }) {
  if (!user) return <span className="text-muted-foreground">Deleted account</span>;
  return (
    <Link href={`/admin/users/${user.id}` as Route} className="hover:underline">
      {user.fullName}
    </Link>
  );
}

const COLUMNS: DataTableColumn<AdminProposalListItemDTO>[] = [
  {
    id: "job",
    header: "Job",
    mobile: "title",
    className: "min-w-56",
    cell: (proposal) => (
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {proposal.job.slug && !proposal.isDemo ? (
          <Link href={`/jobs/${proposal.job.slug}` as Route} className="font-medium text-foreground hover:underline">
            {proposal.job.title}
          </Link>
        ) : (
          <span className="font-medium text-foreground">{proposal.job.title}</span>
        )}
        {proposal.isDemo ? <DemoBadge /> : null}
        {proposal.invited ? <ToneBadge tone="accent">Invited</ToneBadge> : null}
      </div>
    ),
  },
  { id: "freelancer", header: "Freelancer", cell: (proposal) => <UserLink user={proposal.freelancer} /> },
  { id: "client", header: "Client", cell: (proposal) => <UserLink user={proposal.client} /> },
  {
    id: "bid",
    header: "Bid",
    align: "right",
    cell: (proposal) => (
      <div>
        <Money amount={proposal.bidAmount} per={proposal.bidType === "HOURLY" ? "hour" : undefined} />
        <p className="type-caption text-muted-foreground">{pluralize(proposal.deliveryDays, "day")}</p>
      </div>
    ),
  },
  {
    id: "status",
    header: "Status",
    cell: (proposal) => (
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusBadge kind="proposal" status={proposal.status} />
        {proposal.contractId ? <ToneBadge tone="success">Contract created</ToneBadge> : null}
      </div>
    ),
  },
  { id: "sent", header: "Sent", cell: (proposal) => formatDate(proposal.createdAt) },
];

export default async function AdminApplicationsPage({ searchParams }: PageProps<"/admin/applications">) {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const query = await searchParams;
  const filters = parseAdminProposalFilters(query);
  const page = await listAdminProposals(viewer, filters, parsePageParams(query, { pageSize: 25 }));
  const filtered = hasFilters(query, FILTER_PARAMS);

  return (
    <>
      <PageHeader title="Applications" description="Proposals freelancers have sent, read-only. Cover letters stay between the two parties." />
      <div className="space-y-4">
        <FilterBar
          filters={[
            {
              type: "select",
              param: "status",
              label: "Status",
              allLabel: "All statuses",
              options: enumOptions(PROPOSAL_STATUSES, PROPOSAL_STATUS_LABELS),
            },
            { type: "select", param: "bid", label: "Bid type", allLabel: "Fixed and hourly", options: enumOptions(BUDGET_TYPES, BUDGET_TYPE_LABELS) },
            DATA_REALM_FILTER,
          ]}
        />
        {filters.jobId || filters.userId ? (
          <p className="text-sm text-muted-foreground">
            {filters.jobId ? "Showing proposals for one job." : "Showing proposals sent or received by one user."}{" "}
            <Link href="/admin/applications" className="font-medium text-primary-strong hover:underline">
              Show every proposal
            </Link>
          </p>
        ) : null}
        <DataTable
          columns={COLUMNS}
          rows={page.items}
          getRowKey={(proposal) => proposal.id}
          caption="Proposals"
          mobile="cards"
          empty={
            <EmptyState
              icon={FileTextIcon}
              title={filtered ? "No proposals match these filters" : "No proposals yet"}
              description={filtered ? "Clear the filters to see every proposal." : "Proposals appear here once freelancers apply to jobs."}
              action={
                filtered ? (
                  <Link href="/admin/applications" className={buttonVariants({ variant: "outline", size: "sm" })}>
                    Clear filters
                  </Link>
                ) : null
              }
            />
          }
        />
        <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="proposals" />
      </div>
    </>
  );
}
