import type { Metadata, Route } from "next";
import Link from "next/link";
import { FlagIcon, InboxIcon, StarIcon } from "lucide-react";
import { DATA_REALM_FILTER, enumOptions, hasFilters } from "@/components/admin/filters";
import { adminHref } from "@/components/admin/href";
import { JobModerationActions } from "@/components/admin/job-moderation-actions";
import { ReviewModerationActions } from "@/components/admin/review-moderation-actions";
import { MarkContactHandledButton, ReportActions } from "@/components/admin/report-actions";
import { SegmentedLinks } from "@/components/admin/segmented-links";
import { DemoBadge } from "@/components/shared/demo-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar } from "@/components/shared/filter-bar";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { RelativeTime } from "@/components/shared/relative-time";
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { buttonVariants } from "@/components/ui/button";
import {
  CONTACT_STATUSES,
  CONTACT_STATUS_LABELS,
  CONTACT_TOPIC_LABELS,
  REPORT_REASONS,
  REPORT_REASON_LABELS,
  REPORT_STATUSES,
  REPORT_STATUS_LABELS,
  REPORT_TARGET_TYPES,
  REPORT_TARGET_TYPE_LABELS,
  ROLE_LABELS,
} from "@/lib/domain/enums";
import { formatDateTime, formatNumber } from "@/lib/format";
import { parsePageParams } from "@/lib/pagination";
import { searchParamEnum } from "@/lib/validation/common";
import { REPORT_LIST_TABS } from "@/lib/validation/admin";
import { can } from "@/server/auth/rbac";
import { requireRole, type Viewer } from "@/server/auth/viewer";
import {
  countOpenReports,
  listAdminReports,
  listContactMessages,
  parseAdminReportFilters,
  parseContactStatusFilter,
  type AdminContactMessageDTO,
  type AdminReportListItemDTO,
} from "@/server/services/admin/reports";
import type { AdminUserRefDTO } from "@/server/services/admin/shared";

export const metadata: Metadata = { title: "Reports" };

type Query = Record<string, string | string[] | undefined>;

function UserLink({ user, fallback = "a deleted account" }: { user: AdminUserRefDTO | null; fallback?: string }) {
  if (!user) return <span className="text-muted-foreground">{fallback}</span>;
  return (
    <Link href={`/admin/users/${user.id}` as Route} className="font-medium text-foreground hover:underline">
      {user.fullName}
    </Link>
  );
}

function Quote({ text }: { text: string }) {
  return <blockquote className="border-l-2 pl-3 text-sm whitespace-pre-line text-muted-foreground">{text}</blockquote>;
}

function MissingTarget() {
  return <p className="text-sm text-muted-foreground">The reported item no longer exists.</p>;
}

/** What was reported, with a shortcut to the place where the team can act on it. */
function TargetPreview({ report, canModerate }: { report: AdminReportListItemDTO; canModerate: boolean }) {
  const target = report.target;
  switch (target.type) {
    case "USER": {
      const user = target.user;
      if (!user) return <MissingTarget />;
      return (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Link href={`/admin/users/${user.id}` as Route} className="font-medium text-foreground hover:underline">
            {user.fullName}
          </Link>
          <span className="text-muted-foreground">{user.email}</span>
          {user.role ? <ToneBadge tone="neutral" hideDot>{ROLE_LABELS[user.role]}</ToneBadge> : null}
          <StatusBadge kind="account" status={user.status} />
          <Link href={`/admin/users/${user.id}` as Route} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Open account to suspend or ban
          </Link>
        </div>
      );
    }
    case "JOB": {
      const job = target.job;
      if (!job) return <MissingTarget />;
      return (
        <div className="space-y-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{job.title}</span>
            <StatusBadge kind="job" status={job.status} />
            <StatusBadge kind="moderation" status={job.moderationStatus} />
          </div>
          <p className="text-muted-foreground">
            Posted by <UserLink user={job.client} />
            {job.status !== "DRAFT" && job.moderationStatus !== "REMOVED" ? (
              <>
                {" · "}
                <Link href={`/jobs/${job.slug}` as Route} className="hover:underline">
                  View job
                </Link>
              </>
            ) : null}
          </p>
          {canModerate ? (
            <JobModerationActions job={{ id: job.id, title: job.title, moderationStatus: job.moderationStatus, isDemo: job.isDemo }} />
          ) : null}
        </div>
      );
    }
    case "PROPOSAL": {
      const proposal = target.proposal;
      if (!proposal) return <MissingTarget />;
      return (
        <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">
            Proposal by <UserLink user={proposal.freelancer} /> on{" "}
            <Link href={adminHref("/admin/applications", { job: proposal.jobId })} className="hover:underline">
              {proposal.jobTitle}
            </Link>{" "}
            <StatusBadge kind="proposal" status={proposal.status} />
          </p>
          {proposal.excerpt ? <Quote text={proposal.excerpt} /> : null}
        </div>
      );
    }
    case "MESSAGE": {
      const message = target.message;
      if (!message) return <MissingTarget />;
      return (
        <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">
            Message from <UserLink user={message.sender} /> · {formatDateTime(message.sentAt)}
            {message.deleted ? " · deleted by the sender" : ""}
          </p>
          {message.contentHidden ? (
            <p className="text-muted-foreground">Message content is visible to super admins only.</p>
          ) : message.excerpt ? (
            <Quote text={message.excerpt} />
          ) : null}
        </div>
      );
    }
    case "REVIEW": {
      const review = target.review;
      if (!review) return <MissingTarget />;
      return (
        <div className="space-y-2 text-sm">
          <p className="flex flex-wrap items-center gap-1 text-muted-foreground">
            Review by <UserLink user={review.reviewer} /> for <UserLink user={review.reviewee} /> ·
            <StarIcon className="size-3.5" aria-hidden />
            <span>{formatNumber(review.rating)} of 5</span>
            {review.removed ? <span>· removed by the FORGE team</span> : null}
          </p>
          {review.excerpt ? <Quote text={review.excerpt} /> : null}
          {canModerate ? <ReviewModerationActions review={{ id: review.id, removed: review.removed, isDemo: review.isDemo }} /> : null}
        </div>
      );
    }
  }
}

function ReportCard({ report, canModerate }: { report: AdminReportListItemDTO; canModerate: boolean }) {
  return (
    <li className="space-y-3 rounded-lg border bg-card p-4 shadow-2xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">
              {REPORT_TARGET_TYPE_LABELS[report.targetType]} reported for {REPORT_REASON_LABELS[report.reason].toLowerCase()}
            </span>
            <StatusBadge kind="report" status={report.status} />
            {report.isDemo ? <DemoBadge /> : null}
          </div>
          <p className="text-xs text-muted-foreground">
            By <UserLink user={report.reporter} /> · <RelativeTime date={report.createdAt} />
          </p>
        </div>
        {report.status === "OPEN" && !report.isDemo ? <ReportActions reportId={report.id} /> : null}
      </div>
      {report.details ? <Quote text={report.details} /> : null}
      <div className="rounded-md border bg-muted/30 p-3">
        <TargetPreview report={report} canModerate={canModerate} />
      </div>
      {report.status !== "OPEN" ? (
        <p className="text-xs text-muted-foreground">
          {REPORT_STATUS_LABELS[report.status]}
          {report.handledBy ? ` by ${report.handledBy.fullName}` : ""}
          {report.handledAt ? `, ${formatDateTime(report.handledAt)}` : ""}
          {report.resolutionNote ? `: ${report.resolutionNote}` : ""}
        </p>
      ) : null}
    </li>
  );
}

function ContactCard({ message }: { message: AdminContactMessageDTO }) {
  return (
    <li className="space-y-3 rounded-lg border bg-card p-4 shadow-2xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{message.name}</span>
            <StatusBadge kind="contact" status={message.status} />
            <ToneBadge tone="neutral" hideDot>
              {CONTACT_TOPIC_LABELS[message.topic]}
            </ToneBadge>
          </div>
          <p className="text-xs text-muted-foreground">
            <a href={`mailto:${message.email}`} className="hover:underline">
              {message.email}
            </a>{" "}
            · <RelativeTime date={message.createdAt} />
          </p>
        </div>
        {message.status === "NEW" ? <MarkContactHandledButton messageId={message.id} /> : null}
      </div>
      <p className="text-sm whitespace-pre-line text-foreground">{message.message}</p>
      {message.status === "HANDLED" ? (
        <p className="text-xs text-muted-foreground">
          Handled{message.handledBy ? ` by ${message.handledBy.fullName}` : ""}, {formatDateTime(message.updatedAt)}
        </p>
      ) : null}
    </li>
  );
}

export default async function AdminReportsPage({ searchParams }: PageProps<"/admin/reports">) {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const query: Query = await searchParams;
  const tab = searchParamEnum(query.tab, REPORT_LIST_TABS) ?? "reports";
  const counts = await countOpenReports(viewer);

  return (
    <>
      <PageHeader
        title="Reports"
        description="Reports members filed about users, jobs, proposals, messages and reviews, and messages sent through the contact form."
      />
      <div className="space-y-4">
        <SegmentedLinks
          label="Report lists"
          active={tab}
          options={[
            { value: "reports", label: `Reports (${formatNumber(counts.reports)} open)`, href: adminHref("/admin/reports") },
            { value: "contact", label: `Contact messages (${formatNumber(counts.contactMessages)} new)`, href: adminHref("/admin/reports", { tab: "contact" }) },
          ]}
        />
        {tab === "reports" ? <ReportsList viewer={viewer} query={query} /> : <ContactList viewer={viewer} query={query} />}
      </div>
    </>
  );
}

async function ReportsList({ viewer, query }: { viewer: Viewer; query: Query }) {
  const filters = parseAdminReportFilters(query);
  const page = await listAdminReports(viewer, filters, parsePageParams(query));
  const filtered = hasFilters(query, ["status", "target", "reason", "data"]);
  const canModerate = can(viewer.role, "admin.jobs.moderate");
  return (
    <section aria-label="Reports" className="space-y-4">
      <FilterBar
        filters={[
          { type: "select", param: "status", label: "Status", allLabel: "All statuses", options: enumOptions(REPORT_STATUSES, REPORT_STATUS_LABELS) },
          {
            type: "select",
            param: "target",
            label: "Reported item",
            allLabel: "Any item",
            options: enumOptions(REPORT_TARGET_TYPES, REPORT_TARGET_TYPE_LABELS),
          },
          { type: "select", param: "reason", label: "Reason", allLabel: "Any reason", options: enumOptions(REPORT_REASONS, REPORT_REASON_LABELS) },
          DATA_REALM_FILTER,
        ]}
      />
      {page.items.length === 0 ? (
        <EmptyState
          icon={FlagIcon}
          title={filtered ? "No reports match these filters" : "No reports yet"}
          description={
            filtered
              ? "Clear the filters to see every report."
              : "When members report a user, job, proposal, message or review, it appears here for the team."
          }
          action={
            filtered ? (
              <Link href="/admin/reports" className={buttonVariants({ variant: "outline", size: "sm" })}>
                Clear filters
              </Link>
            ) : null
          }
        />
      ) : (
        <ul className="space-y-3">
          {page.items.map((report) => (
            <ReportCard key={report.id} report={report} canModerate={canModerate} />
          ))}
        </ul>
      )}
      <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="reports" />
    </section>
  );
}

async function ContactList({ viewer, query }: { viewer: Viewer; query: Query }) {
  const status = parseContactStatusFilter(query);
  const page = await listContactMessages(viewer, status, parsePageParams(query));
  return (
    <section aria-label="Contact messages" className="space-y-4">
      <FilterBar
        filters={[
          { type: "select", param: "status", label: "Status", allLabel: "All messages", options: enumOptions(CONTACT_STATUSES, CONTACT_STATUS_LABELS) },
        ]}
      />
      {page.items.length === 0 ? (
        <EmptyState
          icon={InboxIcon}
          title={status ? "No messages with this status" : "No contact messages yet"}
          description={status ? "Choose another status to see more messages." : "Messages sent through the contact page appear here."}
        />
      ) : (
        <ul className="space-y-3">
          {page.items.map((message) => (
            <ContactCard key={message.id} message={message} />
          ))}
        </ul>
      )}
      <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="messages" />
    </section>
  );
}
