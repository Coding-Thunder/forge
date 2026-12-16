import type { Metadata, Route } from "next";
import Link from "next/link";
import { BadgeCheckIcon } from "lucide-react";
import { enumOptions, hasFilters } from "@/components/admin/filters";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { DemoBadge } from "@/components/shared/demo-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar } from "@/components/shared/filter-bar";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { StatCard, StatGrid } from "@/components/shared/stat-card";
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { buttonVariants } from "@/components/ui/button";
import {
  PAYMENT_ENVIRONMENTS,
  PAYMENT_ENVIRONMENT_LABELS,
  SUBSCRIPTION_ENDED_REASON_LABELS,
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_PLAN_LABELS,
  SUBSCRIPTION_STATUSES,
  SUBSCRIPTION_STATUS_LABELS,
} from "@/lib/domain/enums";
import { formatDate, formatNumber, pluralize } from "@/lib/format";
import { parsePageParams } from "@/lib/pagination";
import { SUBSCRIPTION_ENDING_WINDOWS } from "@/lib/validation/admin";
import { requireRole } from "@/server/auth/viewer";
import {
  getActiveMembersSummary,
  listAdminSubscriptions,
  parseAdminSubscriptionFilters,
  type AdminSubscriptionListItemDTO,
} from "@/server/services/admin/subscriptions";

export const metadata: Metadata = { title: "Subscriptions" };

const FILTER_PARAMS = ["status", "plan", "source", "environment", "ending"] as const;

function SourceBadge({ subscription }: { subscription: AdminSubscriptionListItemDTO }) {
  if (subscription.isDemo) return <DemoBadge label="Sample" />;
  if (subscription.source === "COMPLIMENTARY") return <ToneBadge tone="accent">Complimentary</ToneBadge>;
  return <ToneBadge tone="info">Paid</ToneBadge>;
}

const COLUMNS: DataTableColumn<AdminSubscriptionListItemDTO>[] = [
  {
    id: "member",
    header: "Member",
    mobile: "title",
    cell: (subscription) =>
      subscription.user ? (
        <div className="min-w-0">
          <Link href={`/admin/users/${subscription.user.id}` as Route} className="font-medium text-foreground hover:underline">
            {subscription.user.fullName}
          </Link>
          <p className="truncate text-xs text-muted-foreground">{subscription.user.email}</p>
        </div>
      ) : (
        <span className="text-muted-foreground">Deleted account</span>
      ),
  },
  { id: "plan", header: "Plan", cell: (subscription) => SUBSCRIPTION_PLAN_LABELS[subscription.plan] },
  { id: "source", header: "Source", cell: (subscription) => <SourceBadge subscription={subscription} /> },
  {
    id: "status",
    header: "Status",
    cell: (subscription) => {
      // The effective state (§18 expiry on read): a stored ACTIVE whose period has ended shows as expired
      // before the maintenance run sweeps it, as the summary, the users list and analytics count it.
      const lapsed = subscription.status === "ACTIVE" && !subscription.running;
      return (
        <div className="space-y-0.5">
          <StatusBadge kind="subscription" status={lapsed ? "EXPIRED" : subscription.status} />
          {lapsed ? (
            <p className="type-caption text-muted-foreground">{SUBSCRIPTION_ENDED_REASON_LABELS.EXPIRED}</p>
          ) : subscription.endedReason ? (
            <p className="type-caption text-muted-foreground">{SUBSCRIPTION_ENDED_REASON_LABELS[subscription.endedReason]}</p>
          ) : null}
        </div>
      );
    },
  },
  {
    id: "environment",
    header: "Mode",
    cell: (subscription) =>
      subscription.source === "PAYMENT" && !subscription.isDemo ? (
        <StatusBadge kind="paymentEnvironment" status={subscription.environment} />
      ) : (
        <span className="text-muted-foreground">No payment</span>
      ),
  },
  {
    id: "period",
    header: "Period ends",
    cell: (subscription) => (
      <div>
        <p>{subscription.currentPeriodEnd ? formatDate(subscription.currentPeriodEnd) : "—"}</p>
        {subscription.running && subscription.cancelAtPeriodEnd ? (
          <p className="type-caption text-muted-foreground">Will not renew</p>
        ) : null}
        {subscription.source === "PAYMENT" && subscription.periodsPaid > 0 ? (
          <p className="type-caption text-muted-foreground">{pluralize(subscription.periodsPaid, "period")} paid</p>
        ) : null}
        {subscription.grantNote ? <p className="type-caption text-muted-foreground">{subscription.grantNote}</p> : null}
      </div>
    ),
  },
];

export default async function AdminSubscriptionsPage({ searchParams }: PageProps<"/admin/subscriptions">) {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const query = await searchParams;
  const filters = parseAdminSubscriptionFilters(query);
  const [page, summary] = await Promise.all([
    listAdminSubscriptions(viewer, filters, parsePageParams(query, { pageSize: 25 })),
    getActiveMembersSummary(viewer),
  ]);
  const filtered = hasFilters(query, FILTER_PARAMS);

  return (
    <>
      <PageHeader
        title="Subscriptions"
        description="Membership records for every member. Paid memberships come from verified Razorpay payments; complimentary ones were granted by a super admin and are never revenue."
      />
      <div className="space-y-6">
        {/*
          One card per column on wide screens; on two columns the total spans the row above the plans.
          A plan's headline is its live paid count only: test-mode memberships are never added to it (§17).
          The plan cards carry no icon, so "(paid live)" never truncates on a tablet-width column.
        */}
        <StatGrid className="xl:grid-cols-3">
          <StatCard
            label="Active members"
            value={formatNumber(summary.total)}
            hint="Genuine accounts whose membership gives access now"
            icon={BadgeCheckIcon}
            className="sm:col-span-2 xl:col-span-1"
          />
          {summary.plans.map((plan) => (
            <StatCard
              key={plan.plan}
              label={`${SUBSCRIPTION_PLAN_LABELS[plan.plan]} (paid live)`}
              value={formatNumber(plan.paidLive)}
              hint={
                summary.testModeVisible
                  ? `${formatNumber(plan.paidTest)} test mode · ${formatNumber(plan.complimentary)} complimentary`
                  : `${formatNumber(plan.complimentary)} complimentary`
              }
            />
          ))}
        </StatGrid>

        <div className="space-y-4">
          <FilterBar
            filters={[
              {
                type: "select",
                param: "status",
                label: "Status",
                allLabel: "All statuses",
                options: enumOptions(SUBSCRIPTION_STATUSES, SUBSCRIPTION_STATUS_LABELS),
              },
              { type: "select", param: "plan", label: "Plan", allLabel: "Both plans", options: enumOptions(SUBSCRIPTION_PLANS, SUBSCRIPTION_PLAN_LABELS) },
              {
                type: "select",
                param: "source",
                label: "Source",
                allLabel: "Paid and complimentary",
                options: [
                  { value: "PAYMENT", label: "Paid" },
                  { value: "COMPLIMENTARY", label: "Complimentary" },
                  { value: "DEMO", label: "Sample (simulated)" },
                ],
              },
              {
                type: "select",
                param: "environment",
                label: "Mode",
                allLabel: "Any mode",
                options: enumOptions(PAYMENT_ENVIRONMENTS, PAYMENT_ENVIRONMENT_LABELS),
              },
              {
                type: "select",
                param: "ending",
                label: "Ending within",
                allLabel: "Any end date",
                options: SUBSCRIPTION_ENDING_WINDOWS.map((days) => ({ value: days, label: `Ending within ${days} days` })),
              },
            ]}
          />
          <DataTable
            columns={COLUMNS}
            rows={page.items}
            getRowKey={(subscription) => subscription.id}
            caption="Membership records"
            mobile="cards"
            empty={
              <EmptyState
                icon={BadgeCheckIcon}
                title={filtered ? "No memberships match these filters" : "No memberships yet"}
                description={
                  filtered
                    ? "Clear the filters to see every membership record."
                    : "Records appear when members check out or a super admin grants complimentary months from a user's page."
                }
                action={
                  filtered ? (
                    <Link href="/admin/subscriptions" className={buttonVariants({ variant: "outline", size: "sm" })}>
                      Clear filters
                    </Link>
                  ) : null
                }
              />
            }
          />
          <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="memberships" />
        </div>
      </div>
    </>
  );
}
