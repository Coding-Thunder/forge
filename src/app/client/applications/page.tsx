import type { Metadata } from "next";
import Link from "next/link";
import { InboxIcon } from "lucide-react";
import { ApplicantList } from "@/components/jobs/applicant-list";
import { toRoute } from "@/components/layout/nav";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterBar } from "@/components/shared/filter-bar";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { Button } from "@/components/ui/button";
import { parsePageParams } from "@/lib/pagination";
import { APPLICANT_SORT_LABELS, APPLICANT_SORTS, type ApplicantSort } from "@/lib/validation/jobs";
import {
  APPLICANT_STATUS_FILTER_LABELS,
  APPLICANT_STATUS_FILTERS,
  isApplicantStatusFilter,
  type ApplicantStatusFilter,
} from "@/lib/validation/proposals";
import { requireRole } from "@/server/auth/viewer";
import { listClientApplications, listClientJobsWithApplicants } from "@/server/services/proposals/read";

export const metadata: Metadata = { title: "Applicants" };

export default async function ClientApplicationsPage({ searchParams }: PageProps<"/client/applications">) {
  const viewer = await requireRole("CLIENT");
  const query = await searchParams;
  const statusParam = typeof query.status === "string" ? query.status : undefined;
  const status: ApplicantStatusFilter = isApplicantStatusFilter(statusParam) ? statusParam : "all";
  const sortParam = typeof query.sort === "string" ? query.sort : undefined;
  const sort: ApplicantSort = APPLICANT_SORTS.includes(sortParam as ApplicantSort) ? (sortParam as ApplicantSort) : "newest";
  const jobId = typeof query.job === "string" ? query.job : null;

  const [page, jobs] = await Promise.all([
    listClientApplications(viewer, { jobId, status, sort, params: parsePageParams(query) }),
    listClientJobsWithApplicants(viewer),
  ]);
  const jobTitles = Object.fromEntries(page.items.map((item) => [item.jobId, item.job.title]));
  const filtered = Boolean(jobId) || status !== "all";

  return (
    <>
      <PageHeader title="Applicants" description="Every proposal across your jobs. Open one to review it on its job." />
      <div className="space-y-4">
        <FilterBar
          filters={[
            {
              type: "select",
              param: "job",
              label: "Job",
              allLabel: "All jobs",
              options: jobs.map((job) => ({ value: job.id, label: job.title })),
            },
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
        {page.items.length === 0 ? (
          <EmptyState
            icon={InboxIcon}
            title={filtered ? "No applicants match these filters" : "No applicants yet"}
            description={
              filtered
                ? "Clear the filters to see every applicant."
                : "When freelancers apply to your jobs, their proposals appear here. Post a job or invite freelancers to an open one."
            }
            action={
              filtered ? undefined : (
                <Button asChild>
                  <Link href={toRoute("/client/jobs")}>Go to my jobs</Link>
                </Button>
              )
            }
          />
        ) : (
          <ApplicantList applicants={page.items} compared={[]} jobTitles={jobTitles} linkMode="job" />
        )}
        <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="applicants" />
      </div>
    </>
  );
}
