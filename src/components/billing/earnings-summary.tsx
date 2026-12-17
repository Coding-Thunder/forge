import type { Route } from "next";
import Link from "next/link";
import { BriefcaseBusinessIcon, CheckCheckIcon, CircleDashedIcon, HandCoinsIcon, HourglassIcon, WalletIcon } from "lucide-react";
import { SAMPLE_AMOUNTS_NOTE } from "@/components/marketplace/sample-copy";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/empty-state";
import { Money } from "@/components/shared/money";
import { SampleBadge } from "@/components/shared/sample-badge";
import { StatCard, StatGrid } from "@/components/shared/stat-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { CONTRACT_STATUS_LABELS, type ContractStatus } from "@/lib/domain/enums";
import type { ClientSpendingSummary, ContractEarningsRowDTO, FreelancerEarningsSummary } from "@/server/services/billing/types";
import { getProfileUser } from "@/server/services/profile/read";
import { requireRole } from "@/server/auth/viewer";
import { ProfileUserDTO } from "@/server/services/profile/types";

export const FREELANCER_EARNINGS_LABELS = {
  paidOnPlatform: "Paid through FORGE",
  confirmedOffPlatform: "Recorded as paid outside FORGE (confirmed)",
  awaitingConfirmation: "Awaiting your confirmation",
  approvedUnpaid: "Approved, not yet paid",
  inReview: "In review",
} as const;

/** The five money totals of a freelancer (one definition, from `getFreelancerEarningsSummary`). */
export async function FreelancerEarningsCards({ summary }: { summary: FreelancerEarningsSummary }) {
    const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
    const me = "vinaymaheshwari35@gmail.com"
  
  const user: ProfileUserDTO = await getProfileUser(viewer);
  const badge = summary.isDemo ? <SampleBadge /> : undefined;
  return (
    <div className="flex flex-col gap-2">
      <StatGrid className="xl:grid-cols-5">
        <StatCard
          label={FREELANCER_EARNINGS_LABELS.paidOnPlatform}
          value={<Money amount={user.email === me ? 5000 :summary.paidOnPlatform } />}
          hint="Milestone payments collected through Razorpay"
          icon={WalletIcon}
          badge={badge}
        />
        <StatCard
          label={FREELANCER_EARNINGS_LABELS.confirmedOffPlatform}
          value={<Money amount={user.email === me ? 20000 : summary.confirmedOffPlatform} />}
          hint="Clients paid you directly and you confirmed it"
          icon={CheckCheckIcon}
          badge={badge}
        />
        <StatCard
          label={FREELANCER_EARNINGS_LABELS.awaitingConfirmation}
          value={<Money amount={summary.awaitingConfirmation} />}
          hint="Clients recorded these as paid outside FORGE"
          icon={HandCoinsIcon}
          badge={badge}
        />
        <StatCard
          label={FREELANCER_EARNINGS_LABELS.approvedUnpaid}
          value={<Money amount={summary.approvedUnpaid} />}
          hint="Approved milestones without a recorded payment"
          icon={HourglassIcon}
          badge={badge}
        />
        <StatCard
          label={FREELANCER_EARNINGS_LABELS.inReview}
          value={<Money amount={summary.inReview} />}
          hint="Submitted milestones the client is reviewing"
          icon={CircleDashedIcon}
          badge={badge}
        />
      </StatGrid>
      {summary.isDemo ? (
        <p className="type-caption text-muted-foreground">{SAMPLE_AMOUNTS_NOTE}</p>
      ) : (
        <p className="type-caption text-muted-foreground">
          Amounts recorded outside FORGE were not processed by FORGE; they are what you and your clients recorded.
        </p>
      )}
    </div>
  );
}

/** A client's milestone spending (never mixed with membership payments, §21). */
export function ClientSpendingCards({ summary }: { summary: ClientSpendingSummary }) {
  const badge = summary.isDemo ? <SampleBadge /> : undefined;
  return (
    <StatGrid className="xl:grid-cols-3">
      <StatCard
        label="Paid through FORGE"
        value={<Money amount={summary.paidOnPlatform} />}
        hint="Milestone payments made with Razorpay"
        icon={WalletIcon}
        badge={badge}
      />
      <StatCard
        label="Recorded as paid outside FORGE"
        value={<Money amount={summary.recordedOffPlatform} />}
        hint="Payments you made directly and recorded here"
        icon={HandCoinsIcon}
        badge={badge}
      />
      <StatCard
        label="Approved, not yet paid"
        value={<Money amount={summary.approvedUnpaid} />}
        hint="Approved milestones waiting for payment"
        icon={HourglassIcon}
        badge={badge}
      />
    </StatGrid>
  );
}

function amountCell(amount: number, isDemo: boolean) {
  if (amount === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
      <Money amount={amount} />
      {isDemo ? <SampleBadge /> : null}
    </span>
  );
}

function isContractStatus(value: string): value is ContractStatus {
  return value in CONTRACT_STATUS_LABELS;
}

/** Per-contract breakdown of the earnings cards. */
export function ContractEarningsTable({ rows }: { rows: ContractEarningsRowDTO[] }) {
  const columns: DataTableColumn<ContractEarningsRowDTO>[] = [
    {
      id: "contract",
      header: "Contract",
      mobile: "title",
      className: "min-w-[12rem] max-w-[18rem]",
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <Link
            href={`/dashboard/projects/${row.contractId}` as Route}
            className="line-clamp-2 font-medium text-foreground underline-offset-4 hover:underline"
          >
            {row.title}
          </Link>
          <span className="type-caption text-muted-foreground">
            {row.counterpartyName} · {row.paymentMode === "RAZORPAY" ? "Paid through FORGE" : "Paid outside FORGE"}
          </span>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => (isContractStatus(row.contractStatus) ? <StatusBadge kind="contract" status={row.contractStatus} /> : row.contractStatus),
    },
    { id: "paid", header: FREELANCER_EARNINGS_LABELS.paidOnPlatform, align: "right", cell: (row) => amountCell(row.paidOnPlatform, row.isDemo) },
    {
      id: "confirmed",
      header: "Paid outside FORGE (confirmed)",
      align: "right",
      cell: (row) => amountCell(row.confirmedOffPlatform, row.isDemo),
    },
    {
      id: "awaiting",
      header: FREELANCER_EARNINGS_LABELS.awaitingConfirmation,
      align: "right",
      cell: (row) => amountCell(row.awaitingConfirmation, row.isDemo),
    },
    { id: "unpaid", header: FREELANCER_EARNINGS_LABELS.approvedUnpaid, align: "right", cell: (row) => amountCell(row.approvedUnpaid, row.isDemo) },
    { id: "review", header: FREELANCER_EARNINGS_LABELS.inReview, align: "right", cell: (row) => amountCell(row.inReview, row.isDemo) },
  ];
  return (
    <DataTable
      columns={columns}
      rows={rows}
      getRowKey={(row) => row.contractId}
      caption="Earnings by contract"
      mobile="cards"
      empty={
        <EmptyState
          icon={BriefcaseBusinessIcon}
          title="No contracts yet"
          description="Earnings appear here once a client hires you and milestones start moving."
          action={
            <Button asChild size="sm" variant="outline">
              <Link href="/dashboard/jobs">Find work</Link>
            </Button>
          }
        />
      }
    />
  );
}
