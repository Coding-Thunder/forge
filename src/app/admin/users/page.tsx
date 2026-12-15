import type { Metadata, Route } from "next";
import Link from "next/link";
import { UsersRoundIcon } from "lucide-react";
import { DATA_REALM_FILTER, enumOptions, hasFilters } from "@/components/admin/filters";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { DemoBadge } from "@/components/shared/demo-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar } from "@/components/shared/filter-bar";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { RelativeTime } from "@/components/shared/relative-time";
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { ACCOUNT_STATUSES, ACCOUNT_STATUS_LABELS, ROLES, ROLE_LABELS, SUBSCRIPTION_PLAN_LABELS } from "@/lib/domain/enums";
import { formatDate } from "@/lib/format";
import { parsePageParams } from "@/lib/pagination";
import { USER_MEMBERSHIP_FILTERS, USER_MEMBERSHIP_FILTER_LABELS } from "@/lib/validation/admin";
import { requireRole } from "@/server/auth/viewer";
import { listAdminUsers, parseAdminUserFilters, type AdminUserListItemDTO } from "@/server/services/admin/users";

export const metadata: Metadata = { title: "Users" };

const FILTER_PARAMS = ["q", "role", "status", "data", "membership"] as const;

function membershipCell(user: AdminUserListItemDTO) {
  const { membership } = user;
  if (membership.status === "STAFF") return <span className="text-muted-foreground">Staff</span>;
  return (
    <div className="space-y-0.5">
      <StatusBadge kind="membership" status={membership.status} />
      {membership.status === "ACTIVE" && membership.plan ? (
        <p className="type-caption text-muted-foreground">
          {SUBSCRIPTION_PLAN_LABELS[membership.plan]}
          {membership.source === "COMPLIMENTARY" ? " · complimentary" : ""}
          {membership.periodEnd ? (
            <>
              {" · until "}
              <span className="whitespace-nowrap">{formatDate(membership.periodEnd)}</span>
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

const COLUMNS: DataTableColumn<AdminUserListItemDTO>[] = [
  {
    id: "name",
    header: "User",
    mobile: "title",
    className: "min-w-56",
    cell: (user) => (
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/admin/users/${user.id}` as Route} className="font-medium text-foreground hover:underline">
            {user.fullName}
          </Link>
          {user.isDemo ? <DemoBadge /> : null}
          {user.deleted ? <ToneBadge tone="neutral">Deleted</ToneBadge> : null}
        </div>
        <p className="truncate text-xs text-muted-foreground">
          {user.email}
          {user.username ? ` · @${user.username}` : ""}
        </p>
      </div>
    ),
  },
  {
    id: "role",
    header: "Role",
    cell: (user) => (user.role ? ROLE_LABELS[user.role] : <span className="text-muted-foreground">Not chosen</span>),
  },
  {
    id: "status",
    header: "Status",
    cell: (user) => (
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusBadge kind="account" status={user.status} />
        {user.onboardingComplete ? null : <ToneBadge tone="warning">Onboarding</ToneBadge>}
        {user.emailVerified ? null : <ToneBadge tone="neutral">Email unverified</ToneBadge>}
      </div>
    ),
  },
  { id: "membership", header: "Membership", cell: membershipCell },
  { id: "joined", header: "Joined", cell: (user) => <span className="whitespace-nowrap">{formatDate(user.createdAt)}</span> },
  {
    id: "active",
    header: "Last active",
    cell: (user) => (user.lastActiveAt ? <RelativeTime date={user.lastActiveAt} /> : <span className="text-muted-foreground">Never</span>),
  },
];

export default async function AdminUsersPage({ searchParams }: PageProps<"/admin/users">) {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const query = await searchParams;
  const filters = parseAdminUserFilters(query);
  const page = await listAdminUsers(viewer, filters, parsePageParams(query, { pageSize: 25 }));
  const filtered = hasFilters(query, FILTER_PARAMS);

  return (
    <>
      <PageHeader title="Users" description="Every account on FORGE. Open a user to change their status, role or membership." />
      <div className="space-y-4">
        <FilterBar
          search={{ placeholder: "Name, email or username", label: "Search users" }}
          filters={[
            {
              type: "select",
              param: "role",
              label: "Role",
              allLabel: "All roles",
              options: [...enumOptions(ROLES, ROLE_LABELS), { value: "NONE", label: "No role yet" }],
            },
            { type: "select", param: "status", label: "Status", allLabel: "All statuses", options: enumOptions(ACCOUNT_STATUSES, ACCOUNT_STATUS_LABELS) },
            {
              type: "select",
              param: "membership",
              label: "Membership",
              allLabel: "Any membership",
              options: enumOptions(USER_MEMBERSHIP_FILTERS, USER_MEMBERSHIP_FILTER_LABELS),
            },
            DATA_REALM_FILTER,
          ]}
        />
        <DataTable
          columns={COLUMNS}
          rows={page.items}
          getRowKey={(user) => user.id}
          caption="Users"
          mobile="cards"
          empty={
            <EmptyState
              icon={UsersRoundIcon}
              title={filtered ? "No users match these filters" : "No users yet"}
              description={
                filtered
                  ? "Try a shorter search or clear the filters. Sample accounts only appear when you choose sample records."
                  : "Accounts appear here as people sign up."
              }
              action={
                filtered ? (
                  <Link href="/admin/users" className={buttonVariants({ variant: "outline", size: "sm" })}>
                    Clear filters
                  </Link>
                ) : null
              }
            />
          }
        />
        <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="users" />
      </div>
    </>
  );
}
