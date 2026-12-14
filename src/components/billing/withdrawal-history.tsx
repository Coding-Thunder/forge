import { BanknoteIcon } from "lucide-react";
import { CancelWithdrawalButton } from "@/components/billing/cancel-withdrawal-button";
import { SimulatedBadge } from "@/components/billing/earnings-summary";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/empty-state";
import { Money } from "@/components/shared/money";
import { StatusBadge } from "@/components/shared/status-badge";
import { WITHDRAWAL_METHOD_LABELS } from "@/lib/domain/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import type { WithdrawalDTO } from "@/server/services/billing/types";

function outcome(row: WithdrawalDTO): string | null {
  if (row.status === "PAID") {
    const when = row.processedAt ? `Paid on ${formatDate(row.processedAt)}` : "Paid";
    return row.reference ? `${when}, reference ${row.reference}` : when;
  }
  if (row.status === "REJECTED") return row.rejectionReason ? `Rejected: ${row.rejectionReason}` : "Rejected";
  if (row.status === "APPROVED") return "Approved, waiting for the payout";
  if (row.status === "REQUESTED") return "Waiting for review";
  return null;
}

/** The freelancer's withdrawal requests, newest first; open requests can be cancelled. */
export function WithdrawalHistory({ withdrawals, readOnly }: { withdrawals: WithdrawalDTO[]; readOnly: boolean }) {
  const columns: DataTableColumn<WithdrawalDTO>[] = [
    {
      id: "date",
      header: "Requested",
      mobile: "title",
      cell: (row) => <time dateTime={row.createdAt}>{formatDateTime(row.createdAt)}</time>,
    },
    {
      id: "amount",
      header: "Amount",
      align: "right",
      cell: (row) => (
        <span className="inline-flex items-center gap-1.5">
          <Money amount={row.amount} />
          {row.isDemo ? <SimulatedBadge /> : null}
        </span>
      ),
    },
    {
      id: "to",
      header: "Paid to",
      className: "max-w-[16rem]",
      cell: (row) => (
        <div className="flex min-w-0 flex-col">
          <span className="break-words">{row.payoutDetailsMasked}</span>
          <span className="type-caption text-muted-foreground">{WITHDRAWAL_METHOD_LABELS[row.method]}</span>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      className: "max-w-[18rem]",
      cell: (row) => {
        const note = outcome(row);
        return (
          <div className="flex flex-col items-start gap-1">
            <StatusBadge kind="withdrawal" status={row.status} />
            {note ? <span className="type-caption break-words text-muted-foreground">{note}</span> : null}
          </div>
        );
      },
    },
  ];
  return (
    <DataTable
      columns={columns}
      rows={withdrawals}
      getRowKey={(row) => row.id}
      caption="Withdrawal requests"
      mobile="cards"
      rowActions={(row) =>
        row.status === "REQUESTED" && !readOnly && !row.isDemo ? <CancelWithdrawalButton withdrawalId={row.id} amount={row.amount} /> : null
      }
      empty={
        <EmptyState
          icon={BanknoteIcon}
          size="compact"
          title="No withdrawal requests yet"
          description="When you have money collected through FORGE, request a payout with the form above."
        />
      }
    />
  );
}
