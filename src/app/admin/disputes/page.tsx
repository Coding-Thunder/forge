import type { Metadata, Route } from "next";
import Link from "next/link";
import { ScaleIcon } from "lucide-react";
import { DATA_REALM_FILTER, enumOptions } from "@/components/admin/filters";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { DemoBadge } from "@/components/shared/demo-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar } from "@/components/shared/filter-bar";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { RelativeTime } from "@/components/shared/relative-time";
import { StatusBadge } from "@/components/shared/status-badge";
import { DISPUTE_OUTCOME_LABELS, DISPUTE_REASON_LABELS, DISPUTE_STATUSES, DISPUTE_STATUS_LABELS } from "@/lib/domain/enums";
import { formatNumber } from "@/lib/format";
import { parsePageParams } from "@/lib/pagination";
import { requireRole } from "@/server/auth/viewer";
import { listAdminDisputes, parseAdminDisputeFilters, type AdminDisputeListItemDTO } from "@/server/services/admin/disputes";

export const metadata: Metadata = { title: "Disputes" };

const COLUMNS: DataTableColumn<AdminDisputeListItemDTO>[] = [
  {
    id: "contract",
    header: "Dispute",
    mobile: "title",
    className: "min-w-56",
    cell: (dispute) => (
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/admin/disputes/${dispute.id}` as Route} className="font-medium text-foreground hover:underline">
            {dispute.contract.title}
          </Link>
          {dispute.isDemo ? <DemoBadge /> : null}
        </div>
        <p className="text-xs text-muted-foreground">{DISPUTE_REASON_LABELS[dispute.reason]}</p>
      </div>
    ),
  },
  {
    id: "parties",
    header: "Raised by",
    cell: (dispute) => (
      <div className="text-sm">
        <p>{dispute.raisedBy?.fullName ?? "Deleted account"}</p>
        <p className="type-caption text-muted-foreground">against {dispute.against?.fullName ?? "a deleted account"}</p>
      </div>
    ),
  },
  {
    id: "status",
    header: "Status",
    cell: (dispute) => (
      <div className="space-y-0.5">
        <StatusBadge kind="dispute" status={dispute.status} />
        {dispute.outcome ? <p className="type-caption text-muted-foreground">{DISPUTE_OUTCOME_LABELS[dispute.outcome]}</p> : null}
      </div>
    ),
  },
  {
    id: "evidence",
    header: "Evidence",
    align: "right",
    cell: (dispute) => (
      <span className="tabular-nums">
        {formatNumber(dispute.evidenceCount)} files · {formatNumber(dispute.notesCount)} notes
      </span>
    ),
  },
  { id: "opened", header: "Opened", cell: (dispute) => <RelativeTime date={dispute.createdAt} /> },
];

export default async function AdminDisputesPage({ searchParams }: PageProps<"/admin/disputes">) {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const query = await searchParams;
  const filters = parseAdminDisputeFilters(query);
  const page = await listAdminDisputes(viewer, filters, parsePageParams(query, { pageSize: 25 }));

  return (
    <>
      <PageHeader
        title="Disputes"
        description="Disputes raised on contracts. Open ones are listed oldest first, so nobody waits too long. Review the evidence, keep internal notes, then decide the outcome."
      />
      <div className="space-y-4">
        <FilterBar
          filters={[
            {
              type: "select",
              param: "status",
              label: "Status",
              allLabel: "Open disputes",
              options: [...enumOptions(DISPUTE_STATUSES, DISPUTE_STATUS_LABELS), { value: "all", label: "Every dispute" }],
            },
            DATA_REALM_FILTER,
          ]}
        />
        <DataTable
          columns={COLUMNS}
          rows={page.items}
          getRowKey={(dispute) => dispute.id}
          caption="Disputes"
          mobile="cards"
          isRowHighlighted={(dispute) => dispute.status === "OPEN"}
          empty={
            <EmptyState
              icon={ScaleIcon}
              title={filters.status === "open" ? "No open disputes" : "No disputes here"}
              description={
                filters.status === "open"
                  ? "When a client or freelancer raises a dispute, it waits here for the team. Choose “Every dispute” to see resolved ones."
                  : "Try another status, or show every dispute."
              }
            />
          }
        />
        <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="disputes" />
      </div>
    </>
  );
}
