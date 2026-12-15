import type { Metadata } from "next";
import Link from "next/link";
import { BriefcaseBusinessIcon, SearchXIcon } from "lucide-react";
import { toRoute } from "@/components/layout/nav";
import { FilterSheet } from "@/components/marketplace/filter-sheet";
import { JobFilters } from "@/components/marketplace/job-filters";
import { JobResults } from "@/components/marketplace/job-results";
import { SortSelect } from "@/components/marketplace/sort-select";
import { Container } from "@/components/shared/container";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { SearchInput } from "@/components/shared/search-input";
import { Button } from "@/components/ui/button";
import { pluralize } from "@/lib/format";
import {
  countJobFilters,
  defaultJobSort,
  JOB_SORT_LABELS,
  JOB_SORTS,
  SEARCH_QUERY_MAX_LENGTH,
  parseJobSearchParams,
} from "@/lib/validation/marketplace";
import { requireViewer, type Viewer } from "@/server/auth/viewer";
import { getMarketplaceFilterOptions } from "@/server/services/marketplace/filter-options";
import { searchJobs } from "@/server/services/marketplace/jobs";
import { getSavedJobIds } from "@/server/services/marketplace/saved-jobs";
import { getSampleDisclosure } from "@/server/services/public/sample-disclosure";

export const metadata: Metadata = {
  title: "Jobs",
  description: "Search open freelance jobs on FORGE by skill, budget, experience level and project length.",
  robots: { index: false, follow: false },
};

/**
 * The page's description, and its form while samples are on show (§17). That
 * form also says real jobs rank first in every sort (`genuineFirst`), so a
 * real job listed above a sample with a larger budget under "Highest budget"
 * is what members expect. Only freelancers can save jobs, and only jobs of
 * their own realm, so the last sentence follows the viewer.
 */
const INTRO = "Open jobs from clients on FORGE.";
const SAMPLE_INTRO =
  "Open jobs on FORGE. Sample listings are marked “Sample” and can't receive proposals. Real jobs come first, whichever way you sort.";

function jobsDescription(viewer: Pick<Viewer, "role" | "isDemo">, samples: boolean): string {
  const tools =
    viewer.role === "FREELANCER"
      ? `Search by keyword, filter by skill and budget, and save ${samples && !viewer.isDemo ? "real jobs" : "jobs"} to come back to.`
      : "Search by keyword and filter by skill and budget.";
  return `${samples ? SAMPLE_INTRO : INTRO} ${tools}`;
}

/** Member job search (§24 `/jobs`): URL-driven search, filters, sorting and pagination. */
export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const viewer = await requireViewer();
  const params = await searchParams;
  const query = parseJobSearchParams(params);
  const [results, options, sampleDisclosure] = await Promise.all([
    searchJobs(viewer, query),
    getMarketplaceFilterOptions(),
    getSampleDisclosure(),
  ]);
  const savedIds = await getSavedJobIds(
    viewer,
    results.items.map((job) => job.id),
  );
  const activeFilters = countJobFilters(query);
  const searching = Boolean(query.q) || activeFilters > 0;
  const sortOptions = JOB_SORTS.filter((sort) => sort !== "relevance" || query.q).map((sort) => ({
    value: sort,
    label: JOB_SORT_LABELS[sort],
  }));
  const filters = <JobFilters categories={options.categories} skills={options.skills} />;

  const empty = searching ? (
    <EmptyState
      icon={SearchXIcon}
      title="No jobs match your search"
      description="Try different keywords, fewer skills or a wider budget."
      action={
        <Button asChild variant="outline">
          <Link href="/jobs">Clear filters</Link>
        </Button>
      }
    />
  ) : (
    <EmptyState
      icon={BriefcaseBusinessIcon}
      title="No open jobs right now"
      description={
        viewer.role === "CLIENT"
          ? "Post a job to start receiving proposals from freelancers."
          : "New jobs appear here as clients post them. A complete profile helps clients find and invite you meanwhile."
      }
      action={
        viewer.role === "CLIENT" ? (
          <Button asChild>
            <Link href={toRoute("/client/jobs/create")}>Post a job</Link>
          </Button>
        ) : viewer.role === "FREELANCER" ? (
          <Button asChild variant="outline">
            <Link href={toRoute("/dashboard/profile")}>Update your profile</Link>
          </Button>
        ) : null
      }
    />
  );

  return (
    <Container className="py-6 md:py-8">
      <PageHeader title="Jobs" description={jobsDescription(viewer, sampleDisclosure !== null)} />
      <div className="grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <aside aria-label="Job filters" className="hidden lg:block">
          {/* Grows with the page (no sticky inner scroll), so every filter stays in view. */}
          <div className="rounded-lg border bg-card p-4 shadow-2xs">{filters}</div>
        </aside>
        <div className="min-w-0 space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <SearchInput
              placeholder="Search jobs by keyword"
              label="Search jobs"
              maxLength={SEARCH_QUERY_MAX_LENGTH}
              className="sm:max-w-sm"
            />
            <div className="flex items-center gap-2 sm:ml-auto">
              <FilterSheet activeCount={activeFilters}>{filters}</FilterSheet>
              <SortSelect options={sortOptions} defaultValue={defaultJobSort(query.q)} className="flex-1 sm:flex-none" />
            </div>
          </div>
          <p className="type-caption text-muted-foreground" aria-live="polite">
            {pluralize(results.total, "job")}
            {query.q ? ` for “${query.q}”` : ""}
            {activeFilters > 0 ? ` with ${pluralize(activeFilters, "filter")}` : ""}
          </p>
          <JobResults results={results} savedIds={savedIds} viewer={viewer} empty={empty} path="/jobs" params={params} />
        </div>
      </div>
    </Container>
  );
}
