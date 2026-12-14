import type { Metadata, Route } from "next";
import Link from "next/link";
import { BanknoteIcon, CircleAlertIcon, WalletIcon, WebhookIcon } from "lucide-react";
import { DATA_REALM_FILTER, enumOptions, hasFilters } from "@/components/admin/filters";
import { adminHref, plainParams } from "@/components/admin/href";
import { PaymentConfigurationPanel } from "@/components/admin/payment-configuration";
import { SegmentedLinks } from "@/components/admin/segmented-links";
import { TransactionDrawer } from "@/components/admin/transaction-drawer";
import { WithdrawalActions } from "@/components/admin/withdrawal-actions";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { DemoBadge } from "@/components/shared/demo-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar } from "@/components/shared/filter-bar";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import {
  PAYMENT_ENVIRONMENTS,
  PAYMENT_ENVIRONMENT_LABELS,
  PAYMENT_PROVIDERS,
  PAYMENT_PROVIDER_LABELS,
  TRANSACTION_KINDS,
  TRANSACTION_KIND_LABELS,
  TRANSACTION_STATUSES,
  TRANSACTION_STATUS_LABELS,
  WEBHOOK_EVENT_STATUSES,
  WEBHOOK_EVENT_STATUS_LABELS,
  WITHDRAWAL_METHOD_LABELS,
  WITHDRAWAL_STATUSES,
  WITHDRAWAL_STATUS_LABELS,
} from "@/lib/domain/enums";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { parsePageParams } from "@/lib/pagination";
import { searchParamEnum } from "@/lib/validation/common";
import { can } from "@/server/auth/rbac";
import { requireRole, type Viewer } from "@/server/auth/viewer";
import { NotFoundError } from "@/server/errors";
import {
  getAdminTransaction,
  getPaymentConfiguration,
  listAdminTransactions,
  listAdminWithdrawals,
  listWebhookEvents,
  parseAdminTransactionFilters,
  parseAdminWithdrawalFilters,
  parseWebhookStatusFilter,
  type AdminTransactionDetailDTO,
  type AdminTransactionListItemDTO,
  type AdminWithdrawalListItemDTO,
  type WebhookEventListItemDTO,
} from "@/server/services/admin/payments";
import type { AdminUserRefDTO } from "@/server/services/admin/shared";

export const metadata: Metadata = { title: "Payments" };

const VIEWS = ["transactions", "withdrawals", "webhooks"] as const;
type PaymentsView = (typeof VIEWS)[number];

type Query = Record<string, string | string[] | undefined>;

function UserLink({ user }: { user: AdminUserRefDTO | null }) {
  if (!user) return <span className="text-muted-foreground">—</span>;
  return (
    <Link href={`/admin/users/${user.id}` as Route} className="hover:underline">
      {user.fullName}
    </Link>
  );
}

async function loadTransaction(viewer: Viewer, id: string | undefined): Promise<AdminTransactionDetailDTO | null> {
  if (!id) return null;
  try {
    return await getAdminTransaction(viewer, id);
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

function transactionColumns(params: Record<string, string>): DataTableColumn<AdminTransactionListItemDTO>[] {
  return [
    {
      id: "kind",
      header: "Transaction",
      mobile: "title",
      className: "min-w-48",
      cell: (transaction) => (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Link
            href={adminHref("/admin/payments", { ...params, tx: transaction.id })}
            scroll={false}
            className="font-medium text-foreground hover:underline"
          >
            {TRANSACTION_KIND_LABELS[transaction.kind]}
          </Link>
          {transaction.isDemo ? <DemoBadge /> : null}
          {transaction.needsReview ? <ToneBadge tone="warning">Needs review</ToneBadge> : null}
        </div>
      ),
    },
    { id: "user", header: "Paid by", cell: (transaction) => <UserLink user={transaction.user} /> },
    { id: "amount", header: "Amount", align: "right", cell: (transaction) => <Money amount={transaction.amount} /> },
    { id: "status", header: "Status", cell: (transaction) => <StatusBadge kind="transaction" status={transaction.status} /> },
    {
      id: "source",
      header: "Processed by",
      cell: (transaction) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm">{PAYMENT_PROVIDER_LABELS[transaction.provider]}</span>
          <StatusBadge kind="paymentEnvironment" status={transaction.environment} />
        </div>
      ),
    },
    { id: "date", header: "Date", cell: (transaction) => formatDateTime(transaction.capturedAt ?? transaction.createdAt) },
  ];
}

const WITHDRAWAL_COLUMNS: DataTableColumn<AdminWithdrawalListItemDTO>[] = [
  {
    id: "freelancer",
    header: "Freelancer",
    mobile: "title",
    cell: (withdrawal) => (
      <div className="flex flex-wrap items-center gap-2">
        <UserLink user={withdrawal.freelancer} />
        {withdrawal.isDemo ? <DemoBadge /> : null}
      </div>
    ),
  },
  { id: "amount", header: "Amount", align: "right", cell: (withdrawal) => <Money amount={withdrawal.amount} /> },
  {
    id: "method",
    header: "Pay to",
    cell: (withdrawal) => (
      <div>
        <p>{WITHDRAWAL_METHOD_LABELS[withdrawal.method]}</p>
        <p className="type-caption font-mono text-muted-foreground">{withdrawal.payoutDetailsMasked}</p>
      </div>
    ),
  },
  {
    id: "status",
    header: "Status",
    cell: (withdrawal) => (
      <div className="space-y-0.5">
        <StatusBadge kind="withdrawal" status={withdrawal.status} />
        {withdrawal.reference ? <p className="type-caption text-muted-foreground">Ref: {withdrawal.reference}</p> : null}
        {withdrawal.rejectionReason ? <p className="type-caption text-muted-foreground">{withdrawal.rejectionReason}</p> : null}
      </div>
    ),
  },
  {
    id: "requested",
    header: "Requested",
    cell: (withdrawal) => (
      <div>
        <p>{formatDate(withdrawal.createdAt)}</p>
        {withdrawal.processedAt ? (
          <p className="type-caption text-muted-foreground">
            Processed {formatDate(withdrawal.processedAt)}
            {withdrawal.processedBy ? ` by ${withdrawal.processedBy.fullName}` : ""}
          </p>
        ) : null}
      </div>
    ),
  },
];

const WEBHOOK_COLUMNS: DataTableColumn<WebhookEventListItemDTO>[] = [
  {
    id: "event",
    header: "Event",
    mobile: "title",
    cell: (event) => (
      <div className="min-w-0">
        <p className="font-mono text-sm text-foreground">{event.event}</p>
        <p className="truncate font-mono text-xs text-muted-foreground">{event.eventId}</p>
      </div>
    ),
  },
  {
    id: "status",
    header: "Status",
    cell: (event) =>
      event.status ? <StatusBadge kind="webhookEvent" status={event.status} /> : <ToneBadge tone="warning">Not finished</ToneBadge>,
  },
  { id: "received", header: "Received", cell: (event) => formatDateTime(event.receivedAt) },
  {
    id: "duplicates",
    header: "Repeat deliveries",
    cell: (event) =>
      event.duplicateCount > 0 ? (
        <div>
          <p>{formatNumber(event.duplicateCount)}</p>
          {event.lastDuplicateAt ? (
            <p className="type-caption text-muted-foreground">Last {formatDateTime(event.lastDuplicateAt)}</p>
          ) : null}
        </div>
      ) : (
        <span className="text-muted-foreground">None</span>
      ),
  },
  {
    id: "processed",
    header: "Finished",
    cell: (event) => (event.processedAt ? formatDateTime(event.processedAt) : <span className="text-muted-foreground">—</span>),
  },
  {
    id: "error",
    header: "Error",
    className: "max-w-72",
    cell: (event) => (event.error ? <span className="text-sm break-words text-destructive">{event.error}</span> : <span className="text-muted-foreground">—</span>),
  },
];

export default async function AdminPaymentsPage({ searchParams }: PageProps<"/admin/payments">) {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const query: Query = await searchParams;
  const view: PaymentsView = searchParamEnum(query.view, VIEWS) ?? "transactions";
  const pageParams = parsePageParams(query, { pageSize: 25 });
  const [config, transaction] = await Promise.all([
    getPaymentConfiguration(viewer),
    view === "transactions" ? loadTransaction(viewer, typeof query.tx === "string" ? query.tx : undefined) : Promise.resolve(null),
  ]);
  const canManage = can(viewer.role, "admin.payments.manage");
  const params = plainParams(query);
  const withoutDrawer = Object.fromEntries(Object.entries(params).filter(([key]) => key !== "tx"));

  return (
    <>
      <PageHeader
        title="Payments"
        description="Razorpay setup, every transaction, withdrawal requests and webhook deliveries. Live, test-mode and off-platform records are always kept apart."
      />
      <div className="space-y-6">
        <PaymentConfigurationPanel config={config} />

        {config.paymentsToReview > 0 && !(view === "transactions" && query.review === "open") ? (
          <Alert variant="warning">
            <CircleAlertIcon aria-hidden />
            <AlertTitle>
              {config.paymentsToReview === 1
                ? "1 payment needs review"
                : `${formatNumber(config.paymentsToReview)} payments need review`}
            </AlertTitle>
            <AlertDescription className="flex flex-col gap-2">
              <span>
                Membership payments that arrived for a replaced or expired checkout, or after the introductory price or renewal
                window it was priced on stopped applying. The member kept the period they paid for; decide whether to refund.
              </span>
              <Link
                href={adminHref("/admin/payments", { review: "open" })}
                className={buttonVariants({ variant: "outline", size: "sm", className: "w-fit" })}
              >
                Show payments to review
              </Link>
            </AlertDescription>
          </Alert>
        ) : null}

        <SegmentedLinks
          label="Payments views"
          active={view}
          options={[
            { value: "transactions", label: "Transactions", href: adminHref("/admin/payments", { data: params.data }) },
            { value: "withdrawals", label: "Withdrawals", href: adminHref("/admin/payments", { view: "withdrawals", data: params.data }) },
            { value: "webhooks", label: "Webhook events", href: adminHref("/admin/payments", { view: "webhooks" }) },
          ]}
        />

        {view === "transactions" ? (
          <TransactionsView viewer={viewer} query={query} params={withoutDrawer} pageParams={pageParams} />
        ) : null}
        {view === "withdrawals" ? (
          <WithdrawalsView viewer={viewer} query={query} pageParams={pageParams} canManage={canManage} />
        ) : null}
        {view === "webhooks" ? <WebhooksView viewer={viewer} query={query} pageParams={pageParams} /> : null}
      </div>
      {view === "transactions" ? (
        <TransactionDrawer
          transaction={transaction}
          closeHref={adminHref("/admin/payments", withoutDrawer)}
          canRefund={canManage}
        />
      ) : null}
    </>
  );
}

async function TransactionsView({
  viewer,
  query,
  params,
  pageParams,
}: {
  viewer: Viewer;
  query: Query;
  params: Record<string, string>;
  pageParams: { page: number; pageSize: number };
}) {
  const filters = parseAdminTransactionFilters(query);
  const page = await listAdminTransactions(viewer, filters, pageParams);
  const filtered = hasFilters(query, ["kind", "status", "provider", "environment", "user", "data", "review"]);
  return (
    <section aria-label="Transactions" className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Live payments moved real money. Test-mode payments ran through Razorpay test keys and moved none. Off-platform records
        are notes the two parties made about payments FORGE never handled, so they are never counted as payment volume.
      </p>
      <FilterBar
        filters={[
          { type: "select", param: "kind", label: "Type", allLabel: "All types", options: enumOptions(TRANSACTION_KINDS, TRANSACTION_KIND_LABELS) },
          {
            type: "select",
            param: "status",
            label: "Status",
            allLabel: "All statuses",
            options: enumOptions(TRANSACTION_STATUSES, TRANSACTION_STATUS_LABELS),
          },
          {
            type: "select",
            param: "provider",
            label: "Processed by",
            allLabel: "Any processor",
            options: enumOptions(PAYMENT_PROVIDERS, PAYMENT_PROVIDER_LABELS),
          },
          {
            type: "select",
            param: "environment",
            label: "Mode",
            allLabel: "Live, test and off-platform",
            options: enumOptions(PAYMENT_ENVIRONMENTS, PAYMENT_ENVIRONMENT_LABELS),
          },
          DATA_REALM_FILTER,
        ]}
      />
      {filters.review === "open" ? (
        <p className="text-sm text-muted-foreground">
          Showing payments that need review, newest first. Open one to see why it was flagged.{" "}
          <Link href="/admin/payments" className="font-medium text-primary-strong hover:underline">
            Show every transaction
          </Link>
        </p>
      ) : null}
      {filters.userId ? (
        <p className="text-sm text-muted-foreground">
          Showing one user&apos;s transactions.{" "}
          <Link href="/admin/payments" className="font-medium text-primary-strong hover:underline">
            Show every transaction
          </Link>
        </p>
      ) : null}
      <DataTable
        columns={transactionColumns(params)}
        rows={page.items}
        getRowKey={(transaction) => transaction.id}
        caption="Transactions"
        mobile="cards"
        empty={
          <EmptyState
            icon={BanknoteIcon}
            title={filtered ? "No transactions match these filters" : "No transactions yet"}
            description={
              filtered
                ? "Clear the filters to see every transaction."
                : "Membership payments, milestone payments and payouts appear here as they happen."
            }
            action={
              filtered ? (
                <Link href="/admin/payments" className={buttonVariants({ variant: "outline", size: "sm" })}>
                  Clear filters
                </Link>
              ) : null
            }
          />
        }
      />
      <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="transactions" />
    </section>
  );
}

async function WithdrawalsView({
  viewer,
  query,
  pageParams,
  canManage,
}: {
  viewer: Viewer;
  query: Query;
  pageParams: { page: number; pageSize: number };
  canManage: boolean;
}) {
  const filters = parseAdminWithdrawalFilters(query);
  const page = await listAdminWithdrawals(viewer, filters, pageParams);
  const canViewPayoutDetails = viewer.role === "SUPER_ADMIN";
  return (
    <section aria-label="Withdrawals" className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Open requests are listed oldest first. Approve a request, pay it outside FORGE, then mark it paid with the transfer
        reference. Rejected requests return the amount to the freelancer&apos;s balance.
      </p>
      <FilterBar
        filters={[
          {
            type: "select",
            param: "wstatus",
            label: "Status",
            allLabel: "Open requests",
            options: [...enumOptions(WITHDRAWAL_STATUSES, WITHDRAWAL_STATUS_LABELS), { value: "all", label: "Every request" }],
          },
          DATA_REALM_FILTER,
        ]}
      />
      <DataTable
        columns={WITHDRAWAL_COLUMNS}
        rows={page.items}
        getRowKey={(withdrawal) => withdrawal.id}
        caption="Withdrawal requests"
        mobile="cards"
        rowActions={
          canManage
            ? (withdrawal) =>
                withdrawal.isDemo ? null : (
                  <WithdrawalActions
                    withdrawal={{
                      id: withdrawal.id,
                      status: withdrawal.status,
                      amount: withdrawal.amount,
                      freelancerName: withdrawal.freelancer?.fullName ?? "this freelancer",
                    }}
                    canViewPayoutDetails={canViewPayoutDetails}
                  />
                )
            : undefined
        }
        empty={
          <EmptyState
            icon={WalletIcon}
            title={filters.status === "open" ? "No open withdrawal requests" : "No withdrawal requests here"}
            description={
              filters.status === "open"
                ? "Requests from freelancers appear here. Choose “Every request” to see processed ones."
                : "Try another status, or show every request."
            }
          />
        }
      />
      <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="requests" />
    </section>
  );
}

async function WebhooksView({ viewer, query, pageParams }: { viewer: Viewer; query: Query; pageParams: { page: number; pageSize: number } }) {
  const status = parseWebhookStatusFilter(query);
  const page = await listWebhookEvents(viewer, status, pageParams);
  return (
    <section aria-label="Webhook events" className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Every Razorpay webhook FORGE accepted, newest first. Each event id is stored once: when Razorpay delivers the same event
        again, the delivery is recognised as a duplicate and not handled again, and it is counted under repeat deliveries on the
        event&apos;s row. An event that failed with a temporary error is handled again when Razorpay retries it.
      </p>
      <FilterBar
        filters={[
          {
            type: "select",
            param: "hstatus",
            label: "Status",
            allLabel: "All events",
            options: [...enumOptions(WEBHOOK_EVENT_STATUSES, WEBHOOK_EVENT_STATUS_LABELS), { value: "PENDING", label: "Not finished" }],
          },
        ]}
      />
      <DataTable
        columns={WEBHOOK_COLUMNS}
        rows={page.items}
        getRowKey={(event) => event.id}
        caption="Webhook events"
        mobile="cards"
        isRowHighlighted={(event) => event.status === "FAILED"}
        empty={
          <EmptyState
            icon={WebhookIcon}
            title={status ? "No webhook events with this status" : "No webhook events yet"}
            description={
              status
                ? "Choose another status to see more events."
                : "Events appear once Razorpay is set up and sends its first webhook. Check the payment configuration above."
            }
          />
        }
      />
      <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="events" />
    </section>
  );
}
