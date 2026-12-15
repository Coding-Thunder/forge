import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { InboxIcon } from "lucide-react";
import { ApplicantList } from "@/components/jobs/applicant-list";
import { CompareTable } from "@/components/jobs/compare-table";
import { InvitePanel } from "@/components/jobs/invite-panel";
import { JobStatusActions } from "@/components/jobs/job-status-actions";
import { LinkTabs } from "@/components/jobs/link-tabs";
import { ProposalDrawer } from "@/components/jobs/proposal-drawer";
import { AttachmentList } from "@/components/proposals/attachment-list";
import { toRoute } from "@/components/layout/nav";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar } from "@/components/shared/filter-bar";
import { KeyValueList } from "@/components/shared/key-value-list";
import { MoneyRange } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { RichTextDisplay } from "@/components/shared/rich-text-display";
import { Section } from "@/components/shared/section";
import { StatCard, StatGrid } from "@/components/shared/stat-card";
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ENGAGEMENT_TYPE_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  JOB_DURATION_LABELS,
  JOB_VISIBILITY_LABELS,
} from "@/lib/domain/enums";
import { formatDate, formatNumber, pluralize } from "@/lib/format";
import { parsePageParams } from "@/lib/pagination";
import { APPLICANT_SORT_LABELS, APPLICANT_SORTS, COMPARE_MAX, COMPARE_MIN, type ApplicantSort } from "@/lib/validation/jobs";
import {
  APPLICANT_STATUS_FILTER_LABELS,
  APPLICANT_STATUS_FILTERS,
  isApplicantStatusFilter,
  type ApplicantStatusFilter,
} from "@/lib/validation/proposals";
import { requireRole } from "@/server/auth/viewer";
import { getClientJobDetail, getOpenJobAllowance, searchInviteCandidates } from "@/server/services/jobs/read";
import { getApplicantsForCompare, getProposalReview, listApplicants } from "@/server/services/proposals/read";

export const metadata: Metadata = { title: "Job" };

const TABS = ["overview", "applicants", "invite"] as const;
const SAMPLE_DRAFT_NOTE = "Sample accounts can save drafts but can't publish them.";
type JobPageTab = (typeof TABS)[number];

type Query = Record<string, string | string[] | undefined>;

function single(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** The current query with some parameters changed (null removes one). */
function hrefWith(jobId: string, query: Query, updates: Record<string, string | null>): Route {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    const text = single(value);
    if (text) params.set(key, text);
  }
  for (const [key, value] of Object.entries(updates)) {
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  const search = params.toString();
  return toRoute(`/client/jobs/${jobId}${search ? `?${search}` : ""}`);
}

export default async function ClientJobPage({ params, searchParams }: PageProps<"/client/jobs/[id]">) {
  const viewer = await requireRole("CLIENT");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const job = await getClientJobDetail(viewer, id);
  if (!job) notFound();

  const requestedTab = single(query.tab);
  const tab: JobPageTab = TABS.includes(requestedTab as JobPageTab) ? (requestedTab as JobPageTab) : "overview";
  const statusParam = single(query.status);
  const status: ApplicantStatusFilter = isApplicantStatusFilter(statusParam) ? statusParam : "all";
  const sortParam = single(query.sort);
  const sort: ApplicantSort = APPLICANT_SORTS.includes(sortParam as ApplicantSort) ? (sortParam as ApplicantSort) : "newest";
  const compareIds = (single(query.compare) ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, COMPARE_MAX);
  const proposalId = single(query.proposal);
  const pageParams = parsePageParams(query);

  const [allowance, applicants, compared, review, invite] = await Promise.all([
    getOpenJobAllowance(viewer),
    tab === "applicants" ? listApplicants(viewer, job.id, { status, sort, params: pageParams }) : Promise.resolve(null),
    tab === "applicants" && compareIds.length >= COMPARE_MIN ? getApplicantsForCompare(viewer, job.id, compareIds) : Promise.resolve([]),
    proposalId ? getProposalReview(viewer, job.id, proposalId) : Promise.resolve(null),
    tab === "invite" ? searchInviteCandidates(viewer, job.id, { q: single(query.q), params: pageParams }) : Promise.resolve(null),
  ]);

  // A job that is not open says what the client can still do: sample accounts can't publish a draft (§17), a
  // filled job can't be reopened, and a job FORGE removed can't be published or reopened.
  const removed = job.moderationStatus === "REMOVED";
  const sampleDraft = viewer.isDemo && job.status === "DRAFT";
  const inviteClosedHint = removed
    ? "FORGE removed this job, so you can't invite freelancers to it."
    : `Invitations can only be sent while the job is open. ${
        job.status === "FILLED"
          ? "Every position on this job is filled."
          : sampleDraft
            ? SAMPLE_DRAFT_NOTE
            : job.status === "DRAFT"
              ? "Publish it to invite freelancers."
              : "Reopen it to invite freelancers."
      }`;
  const activeProposals = job.proposalsByStatus.SUBMITTED + job.proposalsByStatus.SHORTLISTED;
  const totalApplicants = Object.entries(job.proposalsByStatus)
    .filter(([key]) => key !== "WITHDRAWN")
    .reduce((sum, [, count]) => sum + count, 0);
  const tabHref = (key: JobPageTab) => toRoute(key === "overview" ? `/client/jobs/${job.id}` : `/client/jobs/${job.id}?tab=${key}`);

  return (
    <>
      <PageHeader
        title={job.title}
        breadcrumbs={[{ label: "My jobs", href: toRoute("/client/jobs") }, { label: job.title }]}
        meta={
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <StatusBadge kind="job" status={job.status} />
            <ToneBadge tone="neutral" hideDot>
              {JOB_VISIBILITY_LABELS[job.visibility]}
            </ToneBadge>
            <span>{job.publishedAt ? `Published ${formatDate(job.publishedAt)}` : `Draft saved ${formatDate(job.updatedAt)}`}</span>
          </div>
        }
        actions={
          <JobStatusActions
            canOpen={allowance.canOpen}
            emailVerified={viewer.emailVerified}
            job={{
              id: job.id,
              slug: job.slug,
              title: job.title,
              status: job.status,
              moderationStatus: job.moderationStatus,
              canEdit: job.canEdit,
              canDelete: job.canDelete,
            }}
          />
        }
      />

      <div className="space-y-6">
        {removed ? (
          <Alert variant="destructive">
            <AlertTitle>FORGE removed this job</AlertTitle>
            <AlertDescription>
              {job.moderationReason ?? "It broke the marketplace rules."} It is hidden from freelancers and can&apos;t be reopened.
            </AlertDescription>
          </Alert>
        ) : null}
        {(job.status === "DRAFT" || job.status === "PAUSED" || job.status === "CLOSED") && !allowance.canOpen && !sampleDraft && !removed ? (
          <Alert>
            <AlertDescription>
              You have {pluralize(allowance.openJobsCount, "open job")}, the most a member can have open at once. Close or pause another job to
              {job.status === "DRAFT" ? " publish" : " reopen"} this one.{" "}
              <Link href={toRoute("/client/payments")} className="font-medium text-foreground underline underline-offset-4">
                View your membership
              </Link>
            </AlertDescription>
          </Alert>
        ) : null}

        <LinkTabs
          label="Job sections"
          active={tab}
          tabs={[
            { key: "overview", label: "Overview", href: tabHref("overview") },
            { key: "applicants", label: "Applicants", href: tabHref("applicants"), count: totalApplicants },
            { key: "invite", label: "Invite freelancers", href: tabHref("invite"), count: job.invitationsSent },
          ]}
        />

        {tab === "overview" ? (
          <div className="space-y-6">
            <StatGrid>
              <StatCard label="Under review" value={formatNumber(activeProposals)} href={tabHref("applicants")} />
              <StatCard label="Shortlisted" value={formatNumber(job.proposalsByStatus.SHORTLISTED)} />
              <StatCard label="Hired" value={`${job.hiredCount} of ${job.freelancersNeeded}`} />
              <StatCard label="Views" value={formatNumber(job.viewCount)} />
            </StatGrid>
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
              <Section variant="card" title="Description">
                <RichTextDisplay text={job.description} className="text-sm" />
                {job.attachments.length > 0 ? (
                  <div className="mt-5 space-y-2">
                    <h3 className="type-label">Attachments</h3>
                    <AttachmentList files={job.attachments} />
                  </div>
                ) : null}
              </Section>
              <Section variant="card" title="Details">
                <KeyValueList
                  items={[
                    {
                      label: "Budget",
                      value: <MoneyRange min={job.budgetMin} max={job.budgetMax} per={job.budgetType === "HOURLY" ? "hour" : undefined} />,
                    },
                    { label: "Category", value: job.category?.name ?? "Not set" },
                    { label: "Experience", value: EXPERIENCE_LEVEL_LABELS[job.experienceLevel] },
                    { label: "Duration", value: JOB_DURATION_LABELS[job.duration] },
                    { label: "Engagement", value: ENGAGEMENT_TYPE_LABELS[job.engagement] },
                    { label: "Freelancers needed", value: formatNumber(job.freelancersNeeded) },
                    { label: "Invitations sent", value: formatNumber(job.invitationsSent) },
                  ]}
                />
                {job.skills.length > 0 ? (
                  <ul className="mt-4 flex flex-wrap gap-1.5" aria-label="Skills">
                    {job.skills.map((skill) => (
                      <li key={skill.id}>
                        <Badge variant="outline" className="font-normal">
                          {skill.name}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </Section>
            </div>
          </div>
        ) : null}

        {tab === "applicants" && applicants ? (
          <div className="space-y-4">
            {compared.length >= COMPARE_MIN ? (
              <CompareTable
                applicants={compared}
                hrefFor={(applicantId) => hrefWith(job.id, query, { proposal: applicantId })}
                exitHref={hrefWith(job.id, query, { compare: null, proposal: null })}
              />
            ) : null}
            <FilterBar
              filters={[
                {
                  type: "select",
                  param: "status",
                  label: "Proposal status",
                  allLabel: APPLICANT_STATUS_FILTER_LABELS.all,
                  options: APPLICANT_STATUS_FILTERS.filter((value) => value !== "all").map((value) => ({
                    value,
                    label: APPLICANT_STATUS_FILTER_LABELS[value],
                  })),
                },
              ]}
              sort={{
                label: "Sort applicants",
                defaultValue: "newest",
                options: APPLICANT_SORTS.map((value) => ({ value, label: APPLICANT_SORT_LABELS[value] })),
              }}
            />
            {applicants.items.length === 0 ? (
              <EmptyState
                icon={InboxIcon}
                title={status === "all" ? "No proposals yet" : `No ${APPLICANT_STATUS_FILTER_LABELS[status].toLowerCase()} proposals`}
                description={
                  status !== "all"
                    ? "Choose another status to see the rest of the applicants."
                    : removed
                      ? "FORGE removed this job, so freelancers can't apply to it."
                      : job.status === "OPEN"
                        ? "Proposals appear here as freelancers apply. Invite freelancers whose skills match to get started sooner."
                        : job.status === "FILLED"
                          ? "Every position on this job is filled."
                          : sampleDraft
                            ? SAMPLE_DRAFT_NOTE
                            : job.status === "DRAFT"
                              ? "Publish the job so freelancers can apply."
                              : "Reopen the job so freelancers can apply."
                }
                action={
                  status === "all" && job.status === "OPEN" && !removed ? (
                    <Button asChild variant="outline">
                      <Link href={tabHref("invite")}>Invite freelancers</Link>
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <ApplicantList key={compareIds.join(",")} applicants={applicants.items} compared={compared.map((item) => item.id)} />
            )}
            <Pagination
              page={applicants.page}
              totalPages={applicants.totalPages}
              total={applicants.total}
              pageSize={applicants.pageSize}
              itemLabel="applicants"
            />
          </div>
        ) : null}

        {tab === "invite" && invite ? <InvitePanel result={invite} emailVerified={viewer.emailVerified} closedHint={inviteClosedHint} /> : null}
      </div>

      {review ? <ProposalDrawer review={review} closeHref={hrefWith(job.id, query, { proposal: null })} /> : null}
    </>
  );
}
