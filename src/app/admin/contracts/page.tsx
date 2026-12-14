import type { Metadata, Route } from "next";
import Link from "next/link";
import { HandshakeIcon } from "lucide-react";
import { DATA_REALM_FILTER, enumOptions, hasFilters } from "@/components/admin/filters";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { DemoBadge } from "@/components/shared/demo-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar } from "@/components/shared/filter-bar";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { StatusBadge } from "@/components/shared/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { CONTRACT_STATUSES, CONTRACT_STATUS_LABELS, CONTRACT_TYPE_LABELS, PAYMENT_MODES, PAYMENT_MODE_LABELS } from "@/lib/domain/enums";
import { formatDate } from "@/lib/format";
import { parsePageParams } from "@/lib/pagination";
import { requireRole } from "@/server/auth/viewer";
import type { AdminUserRefDTO } from "@/server/services/admin/shared";
import { listAdminContracts, parseAdminContractFilters, type AdminContractListItemDTO } from "@/server/services/admin/oversight";

export const metadata: Metadata = { title: "Contracts" };

const FILTER_PARAMS = ["q", "status", "payments", "user", "data"] as const;

function UserLink({ user }: { user: AdminUserRefDTO | null }) {
  if (!user) return <span className="text-muted-foreground">Deleted account</span>;
  return (
    <Link href={`/admin/users/${user.id}` as Route} className="hover:underline">
      {user.fullName}
    </Link>
  );
}

const COLUMNS: DataTableColumn<AdminContractListItemDTO>[] = [
  {
    id: "title",
    header: "Contract",
    mobile: "title",
    className: "min-w-56",
    cell: (contract) => (
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-foreground">{contract.title}</span>
          {contract.isDemo ? <DemoBadge /> : null}
        </div>
        <p className="text-xs text-muted-foreground">
          {CONTRACT_TYPE_LABELS[contract.type]} · {PAYMENT_MODE_LABELS[contract.paymentMode]}
        </p>
      </div>
    ),
  },
  { id: "client", header: "Client", cell: (contract) => <UserLink user={contract.client} /> },
  { id: "freelancer", header: "Freelancer", cell: (contract) => <UserLink user={contract.freelancer} /> },
  {
    id: "amount",
    header: "Amount",
    align: "right",
    cell: (contract) => <Money amount={contract.amount} per={contract.type === "HOURLY" ? "hour" : undefined} />,
  },
  {
    id: "status",
    header: "Status",
    cell: (contract) => (
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusBadge kind="contract" status={contract.status} />
        {contract.disputeId ? (
          <Link href={`/admin/disputes/${contract.disputeId}` as Route} className="text-xs font-medium text-primary-strong hover:underline">
            View dispute
          </Link>
        ) : null}
      </div>
    ),
  },
  {
    id: "dates",
    header: "Dates",
    cell: (contract) => (
      <div className="text-sm">
        <p>Started {formatDate(contract.startDate)}</p>
        {contract.completedAt ? (
          <p className="type-caption text-muted-foreground">Completed {formatDate(contract.completedAt)}</p>
        ) : contract.deadline ? (
          <p className="type-caption text-muted-foreground">Due {formatDate(contract.deadline)}</p>
        ) : null}
      </div>
    ),
  },
];

export default async function AdminContractsPage({ searchParams }: PageProps<"/admin/contracts">) {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const query = await searchParams;
  const filters = parseAdminContractFilters(query);
  const page = await listAdminContracts(viewer, filters, parsePageParams(query, { pageSize: 25 }));
  const filtered = hasFilters(query, FILTER_PARAMS);

  return (
    <>
      <PageHeader
        title="Contracts"
        description="Every contract between clients and freelancers. Disputed contracts link to their dispute, where the team decides the outcome."
      />
      <div className="space-y-4">
        <FilterBar
          search={{ placeholder: "Contract title", label: "Search contracts" }}
          filters={[
            {
              type: "select",
              param: "status",
              label: "Status",
              allLabel: "All statuses",
              options: enumOptions(CONTRACT_STATUSES, CONTRACT_STATUS_LABELS),
            },
            {
              type: "select",
              param: "payments",
              label: "Payments",
              allLabel: "All payment modes",
              options: enumOptions(PAYMENT_MODES, PAYMENT_MODE_LABELS),
            },
            DATA_REALM_FILTER,
          ]}
        />
        {filters.userId ? (
          <p className="text-sm text-muted-foreground">
            Showing one user&apos;s contracts.{" "}
            <Link href="/admin/contracts" className="font-medium text-primary-strong hover:underline">
              Show every contract
            </Link>
          </p>
        ) : null}
        <DataTable
          columns={COLUMNS}
          rows={page.items}
          getRowKey={(contract) => contract.id}
          caption="Contracts"
          mobile="cards"
          isRowHighlighted={(contract) => contract.status === "DISPUTED"}
          empty={
            <EmptyState
              icon={HandshakeIcon}
              title={filtered ? "No contracts match these filters" : "No contracts yet"}
              description={filtered ? "Clear the filters to see every contract." : "Contracts appear here once a client hires a freelancer."}
              action={
                filtered ? (
                  <Link href="/admin/contracts" className={buttonVariants({ variant: "outline", size: "sm" })}>
                    Clear filters
                  </Link>
                ) : null
              }
            />
          }
        />
        <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="contracts" />
      </div>
    </>
  );
}
