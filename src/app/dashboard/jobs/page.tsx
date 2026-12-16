import type { Metadata } from "next";
import Link from "next/link";
import { BookmarkIcon, BriefcaseBusinessIcon, SearchXIcon, SparklesIcon } from "lucide-react";
import { toRoute } from "@/components/layout/nav";
import { FilterSheet } from "@/components/marketplace/filter-sheet";
import { FindWorkTabs } from "@/components/marketplace/find-work-tabs";
import { JobFilters } from "@/components/marketplace/job-filters";
import { JobResults } from "@/components/marketplace/job-results";
import { SAMPLE_NO_MATCHES, SAMPLE_NO_REAL_JOBS } from "@/components/marketplace/sample-copy";
import { hrefWithParams } from "@/components/marketplace/search-href";
import { SortSelect } from "@/components/marketplace/sort-select";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { SearchInput } from "@/components/shared/search-input";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { pluralize } from "@/lib/format";
import { searchParamEnum } from "@/lib/validation/common";
import {
  countJobFilters,
  JOB_SORT_LABELS,
  JOB_SORTS,
  parseFindWorkTab,
  parseJobSearchParams,
  SEARCH_QUERY_MAX_LENGTH,
} from "@/lib/validation/marketplace";
import { requireRole } from "@/server/auth/viewer";
import { getMarketplaceFilterOptions } from "@/server/services/marketplace/filter-options";
import { listRecommendedJobs, searchJobs } from "@/server/services/marketplace/jobs";
import { getSavedJobIds } from "@/server/services/marketplace/saved-jobs";
import { hasListedSampleJobs } from "@/server/services/public/sample-disclosure";

export const metadata: Metadata = {
  title: "Find work",
  robots: { index: false, follow: false },
};

/** Find work (§24 `/dashboard/jobs`): best matches for the freelancer's profile and the most recent jobs, with filters. */
export default async function FindWorkPage({ searchParams }: PageProps<"/dashboard/jobs">) {
  const viewer = await requireRole("FREELANCER");
  const params = await searchParams;
  const tab = parseFindWorkTab(params);
  const parsed = parseJobSearchParams(params);
  // "Most recent" means newest first unless another order is chosen.
  const explicitSort = searchParamEnum(params.sort, JOB_SORTS);
  const sort = explicitSort && (explicitSort !== "relevance" || parsed.q) ? explicitSort : "newest";
  const query = { ...parsed, sort };

  const [results, options, sampleJobsListed] = await Promise.all([
    tab === "best" ? listRecommendedJobs(viewer, query, query) : searchJobs(viewer, query),
    getMarketplaceFilterOptions(),
    hasListedSampleJobs(),
  ]);
  const savedIds = await getSavedJobIds(
    viewer,
    results.items.map((job) => job.id),
  );
  const basis = "basis" in results ? results.basis : null;
  const activeFilters = countJobFilters(query);
  const searching = Boolean(query.q) || activeFilters > 0;
  const filters = <JobFilters categories={options.categories} skills={options.skills} />;
  const sortOptions = JOB_SORTS.filter((option) => option !== "relevance" || query.q).map((option) => ({
    value: option,
    label: JOB_SORT_LABELS[option],
  }));
  const clearHref = hrefWithParams("/dashboard/jobs", {}, { tab: tab === "best" ? null : tab });
  // Best matches come from the viewer's own realm only (§17), and so does Save. While sample jobs are
  // listed, a real freelancer's empty matches say that no real job matches (or, for a profile without
  // skills, that none is open) yet and point to Most recent, where the samples are.
  const samplesListed = sampleJobsListed && !viewer.isDemo;
  const samplesInRecent = tab === "best" && samplesListed;
  const noMatches = samplesInRecent
    ? basis === "recent"
      ? SAMPLE_NO_REAL_JOBS
      : SAMPLE_NO_MATCHES
    : {
        title: "No matching jobs right now",
        body: "No open jobs match your skills and category at the moment. Add more skills to your profile or look at the most recent jobs.",
      };

  const empty = searching ? (
    <EmptyState
      icon={SearchXIcon}
      title="No jobs match these filters"
      description="Try different keywords, fewer skills or a wider budget."
      action={
        <Button asChild variant="outline">
          <Link href={clearHref}>Clear filters</Link>
        </Button>
      }
    />
  ) : tab === "best" && (basis === "profile" || samplesInRecent) ? (
    <EmptyState
      icon={SparklesIcon}
      title={noMatches.title}
      description={noMatches.body}
      action={
        <>
          <Button asChild variant="outline">
            <Link href={toRoute("/dashboard/profile")}>Update your skills</Link>
          </Button>
          <Button asChild>
            <Link href={toRoute("/dashboard/jobs?tab=recent")}>See the most recent jobs</Link>
          </Button>
        </>
      }
    />
  ) : (
    <EmptyState
      icon={BriefcaseBusinessIcon}
      title="No open jobs right now"
      description="New jobs appear here as clients post them. A complete profile helps clients find and invite you meanwhile."
      action={
        <Button asChild variant="outline">
          <Link href={toRoute("/dashboard/profile")}>Update your profile</Link>
        </Button>
      }
    />
  );

  return (
    <>
      <PageHeader
        title="Find work"
        description={`Jobs that match your profile, and everything new on FORGE. Save ${samplesListed ? "real jobs" : "jobs"} to come back to them later.`}
        actions={
          <Button asChild variant="outline">
            <Link href={toRoute("/dashboard/saved-jobs")}>
              <BookmarkIcon data-icon="inline-start" aria-hidden />
              Saved jobs
            </Link>
          </Button>
        }
      />
      <div className="space-y-4">
        <FindWorkTabs current={tab} params={params} />
        {tab === "best" && basis === "recent" ? (
          <Alert variant="info">
            <SparklesIcon aria-hidden />
            <AlertTitle>Add skills to get better matches</AlertTitle>
            <AlertDescription>
              <p>
                Your profile has no skills or primary category yet, so these are the newest jobs.{" "}
                <Link href={toRoute("/dashboard/profile")} className="font-medium text-foreground underline underline-offset-4">
                  Add skills to your profile
                </Link>
              </p>
            </AlertDescription>
          </Alert>
        ) : null}
        <div className="grid gap-6 xl:grid-cols-[16rem_minmax(0,1fr)]">
          <aside aria-label="Job filters" className="hidden xl:block">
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
                <FilterSheet activeCount={activeFilters} hideFrom="xl">
                  {filters}
                </FilterSheet>
                {tab === "recent" ? (
                  <SortSelect options={sortOptions} defaultValue="newest" className="flex-1 sm:flex-none" />
                ) : null}
              </div>
            </div>
            <p className="type-caption text-muted-foreground" aria-live="polite">
              {tab === "best" && basis === "profile"
                ? `${pluralize(results.total, "job")} matching your skills`
                : pluralize(results.total, "job")}
              {query.q ? ` for “${query.q}”` : ""}
              {activeFilters > 0 ? ` with ${pluralize(activeFilters, "filter")}` : ""}
            </p>
            <JobResults results={results} savedIds={savedIds} viewer={viewer} empty={empty} path="/dashboard/jobs" params={params} />
          </div>
        </div>
      </div>
    </>
  );
}
