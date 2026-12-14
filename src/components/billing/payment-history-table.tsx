import type { Route } from "next";
import Link from "next/link";
import { ReceiptIcon } from "lucide-react";
import { TestModeBadge } from "@/components/billing/test-mode-badge";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/empty-state";
import { Money } from "@/components/shared/money";
import { StatusBadge } from "@/components/shared/status-badge";
import { SUBSCRIPTION_PLAN_LABELS } from "@/lib/domain/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import type { InvoiceSummaryDTO, MembershipHistoryItemDTO, PaymentHistoryRowDTO } from "@/server/services/billing/types";

function invoiceLink(id: string | null, number: string | null) {
  if (!id || !number) return <span className="text-muted-foreground">No invoice</span>;
  return (
    <Link href={`/invoices/${id}` as Route} className="font-medium text-foreground underline-offset-4 hover:underline">
      {number}
    </Link>
  );
}

/** Membership payments (never mixed with milestone payments). */
export function MembershipHistoryTable({ items, emptyAction }: { items: MembershipHistoryItemDTO[]; emptyAction?: React.ReactNode }) {
  const columns: DataTableColumn<MembershipHistoryItemDTO>[] = [
    {
      id: "date",
      header: "Date",
      mobile: "title",
      cell: (row) => <time dateTime={row.createdAt}>{formatDateTime(row.createdAt)}</time>,
    },
    {
      id: "plan",
      header: "Membership",
      cell: (row) => (row.plan ? SUBSCRIPTION_PLAN_LABELS[row.plan] : "Membership"),
    },
    { id: "amount", header: "Amount", align: "right", cell: (row) => <Money amount={row.amount} /> },
    {
      id: "status",
      header: "Status",
      cell: (row) => (
        <div className="flex flex-col items-start gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge kind="transaction" status={row.status} />
            {row.environment === "TEST" ? <TestModeBadge /> : null}
          </div>
          {row.status === "FAILED" && row.failureReason ? (
            <span className="type-caption text-muted-foreground">{row.failureReason}</span>
          ) : null}
        </div>
      ),
    },
    { id: "invoice", header: "Invoice", cell: (row) => invoiceLink(row.invoiceId, row.invoiceNumber) },
  ];
  return (
    <DataTable
      columns={columns}
      rows={items}
      getRowKey={(row) => row.transactionId}
      caption="Membership payments"
      mobile="cards"
      empty={
        <EmptyState
          icon={ReceiptIcon}
          size="compact"
          title="No membership payments yet"
          description="Your payments and invoices appear here after your first checkout."
          action={emptyAction}
        />
      }
    />
  );
}

/** Milestone payments made through FORGE, with refunds. */
export function MilestonePaymentHistoryTable({ rows, emptyAction }: { rows: PaymentHistoryRowDTO[]; emptyAction?: React.ReactNode }) {
  const columns: DataTableColumn<PaymentHistoryRowDTO>[] = [
    {
      id: "date",
      header: "Date",
      mobile: "title",
      cell: (row) => <time dateTime={row.createdAt}>{formatDateTime(row.createdAt)}</time>,
    },
    { id: "description", header: "Payment", className: "max-w-[20rem]", cell: (row) => <span className="line-clamp-2">{row.description}</span> },
    { id: "amount", header: "Amount", align: "right", cell: (row) => <Money amount={row.amount} /> },
    {
      id: "status",
      header: "Status",
      cell: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge kind="transaction" status={row.status} />
          {row.environment === "TEST" ? <TestModeBadge /> : null}
        </div>
      ),
    },
    { id: "invoice", header: "Invoice", cell: (row) => invoiceLink(row.invoiceId, row.invoiceNumber) },
  ];
  return (
    <DataTable
      columns={columns}
      rows={rows}
      getRowKey={(row) => row.id}
      caption="Milestone payments made through FORGE"
      mobile="cards"
      empty={
        <EmptyState
          icon={ReceiptIcon}
          size="compact"
          title="No milestone payments through FORGE"
          description="Milestones you pay through FORGE appear here with their invoices."
          action={emptyAction}
        />
      }
    />
  );
}

/** Every invoice of the account, newest first. */
export function InvoiceList({ invoices, emptyAction }: { invoices: InvoiceSummaryDTO[]; emptyAction?: React.ReactNode }) {
  const columns: DataTableColumn<InvoiceSummaryDTO>[] = [
    { id: "number", header: "Invoice", mobile: "title", cell: (row) => invoiceLink(row.id, row.number) },
    { id: "issued", header: "Issued", cell: (row) => <time dateTime={row.issuedAt}>{formatDate(row.issuedAt)}</time> },
    { id: "description", header: "For", className: "max-w-[22rem]", cell: (row) => <span className="line-clamp-2">{row.description}</span> },
    { id: "total", header: "Total", align: "right", cell: (row) => <Money amount={row.total} /> },
    {
      id: "status",
      header: "Status",
      cell: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge kind="invoice" status={row.status} />
          {row.environment === "TEST" ? <TestModeBadge /> : null}
        </div>
      ),
    },
  ];
  return (
    <DataTable
      columns={columns}
      rows={invoices}
      getRowKey={(row) => row.id}
      caption="Invoices"
      mobile="cards"
      empty={
        <EmptyState
          icon={ReceiptIcon}
          size="compact"
          title="No invoices yet"
          description="FORGE issues an invoice for every payment it processes. They appear here and in your receipt emails."
          action={emptyAction}
        />
      }
    />
  );
}
