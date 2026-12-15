import type { Metadata, Route } from "next";
import Link from "next/link";
import { BriefcaseBusinessIcon } from "lucide-react";
import { DATA_REALM_FILTER, enumOptions, hasFilters } from "@/components/admin/filters";
import { JobModerationActions } from "@/components/admin/job-moderation-actions";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { DemoBadge } from "@/components/shared/demo-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar } from "@/components/shared/filter-bar";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { JOB_STATUSES, JOB_STATUS_LABELS, MODERATION_STATUSES, MODERATION_STATUS_LABELS } from "@/lib/domain/enums";
import { formatDate, formatNumber, pluralize } from "@/lib/format";
import { parsePageParams } from "@/lib/pagination";
import { requireRole } from "@/server/auth/viewer";
import { listAdminJobs, parseAdminJobFilters, type AdminJobListItemDTO } from "@/server/services/admin/jobs";
import { listCategories } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: "Jobs" };

const FILTER_PARAMS = ["q", "status", "moderation", "category", "client", "data"] as const;

const COLUMNS: DataTableColumn<AdminJobListItemDTO>[] = [
  {
    id: "title",
    header: "Job",
    mobile: "title",
    className: "min-w-64",
    cell: (job) => (
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          {job.status !== "DRAFT" && job.moderationStatus !== "REMOVED" ? (
            <Link href={`/jobs/${job.slug}` as Route} className="font-medium text-foreground hover:underline">
              {job.title}
            </Link>
          ) : (
            <span className="font-medium text-foreground">{job.title}</span>
          )}
        </div>
        {/* The badges sit beside the category, so they never drop under a long title. */}
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="line-clamp-2 min-w-0">{job.categoryName ?? "No category"}</span>
          {job.visibility === "INVITE_ONLY" ? <ToneBadge tone="neutral">Invite only</ToneBadge> : null}
          {job.isDemo ? <DemoBadge /> : null}
        </p>
        {job.moderationReason && job.moderationStatus !== "OK" ? (
          <p className="text-xs text-muted-foreground">Moderation note: {job.moderationReason}</p>
        ) : null}
      </div>
    ),
  },
  {
    id: "client",
    header: "Client",
    cell: (job) =>
      job.client ? (
        <Link href={`/admin/users/${job.client.id}` as Route} className="hover:underline">
          {job.client.fullName}
        </Link>
      ) : (
        <span className="text-muted-foreground">Deleted account</span>
      ),
  },
  { id: "status", header: "Status", cell: (job) => <StatusBadge kind="job" status={job.status} /> },
  { id: "moderation", header: "Moderation", cell: (job) => <StatusBadge kind="moderation" status={job.moderationStatus} /> },
  {
    id: "proposals",
    header: "Proposals",
    align: "right",
    cell: (job) => (
      <span className="tabular-nums">
        {pluralize(job.proposalCount, "proposal")}
        <span className="text-muted-foreground">
          {" · "}
          <span className="whitespace-nowrap">{`${formatNumber(job.hiredCount)} of ${formatNumber(job.freelancersNeeded)} hired`}</span>
        </span>
      </span>
    ),
  },
  { id: "published", header: "Published", cell: (job) => (job.publishedAt ? formatDate(job.publishedAt) : <span className="text-muted-foreground">Not yet</span>) },
];

export default async function AdminJobsPage({ searchParams }: PageProps<"/admin/jobs">) {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const query = await searchParams;
  const filters = parseAdminJobFilters(query);
  const [page, categories] = await Promise.all([
    listAdminJobs(viewer, filters, parsePageParams(query, { pageSize: 25 })),
    listCategories({ includeInactive: true }),
  ]);
  const filtered = hasFilters(query, FILTER_PARAMS);

  return (
    <>
      <PageHeader
        title="Jobs"
        description="Every job posted on FORGE. Flag a job to keep an eye on it, or remove it to take it out of search. The client is told when a job is removed; sample clients are not."
      />
      <div className="space-y-4">
        <FilterBar
          search={{ placeholder: "Job title", label: "Search jobs" }}
          filters={[
            { type: "select", param: "status", label: "Status", allLabel: "All statuses", options: enumOptions(JOB_STATUSES, JOB_STATUS_LABELS) },
            {
              type: "select",
              param: "moderation",
              label: "Moderation",
              allLabel: "Any moderation",
              options: enumOptions(MODERATION_STATUSES, MODERATION_STATUS_LABELS),
            },
            {
              type: "select",
              param: "category",
              label: "Category",
              allLabel: "All categories",
              options: categories.map((category) => ({ value: category.id, label: category.name })),
            },
            DATA_REALM_FILTER,
          ]}
        />
        {filters.clientId ? (
          <p className="text-sm text-muted-foreground">
            Showing one client&apos;s jobs.{" "}
            <Link href="/admin/jobs" className="font-medium text-primary-strong hover:underline">
              Show every job
            </Link>
          </p>
        ) : null}
        <DataTable
          columns={COLUMNS}
          rows={page.items}
          getRowKey={(job) => job.id}
          caption="Jobs"
          mobile="cards"
          rowActions={(job) => <JobModerationActions job={job} />}
          empty={
            <EmptyState
              icon={BriefcaseBusinessIcon}
              title={filtered ? "No jobs match these filters" : "No jobs yet"}
              description={filtered ? "Clear the filters to see every job." : "Jobs appear here as soon as clients create them."}
              action={
                filtered ? (
                  <Link href="/admin/jobs" className={buttonVariants({ variant: "outline", size: "sm" })}>
                    Clear filters
                  </Link>
                ) : null
              }
            />
          }
        />
        <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="jobs" />
      </div>
    </>
  );
}
