import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SearchXIcon, UsersRoundIcon } from "lucide-react";
import { toRoute } from "@/components/layout/nav";
import { FilterSheet } from "@/components/marketplace/filter-sheet";
import { FreelancerCard } from "@/components/marketplace/freelancer-card";
import { FreelancerFilters } from "@/components/marketplace/freelancer-filters";
import { hrefWithParams } from "@/components/marketplace/search-href";
import { SortSelect } from "@/components/marketplace/sort-select";
import { Container } from "@/components/shared/container";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { SearchInput } from "@/components/shared/search-input";
import { Button } from "@/components/ui/button";
import { pluralize } from "@/lib/format";
import {
  countFreelancerFilters,
  FREELANCER_SORT_LABELS,
  FREELANCER_SORTS,
  parseFreelancerSearchParams,
  SEARCH_QUERY_MAX_LENGTH,
} from "@/lib/validation/marketplace";
import { requireViewer } from "@/server/auth/viewer";
import { getMarketplaceFilterOptions } from "@/server/services/marketplace/filter-options";
import { listFreelancerCountries, searchFreelancers } from "@/server/services/marketplace/freelancers";
import { getSampleDisclosure } from "@/server/services/public/sample-disclosure";

export const metadata: Metadata = {
  title: "Freelancers",
  description: "Browse FORGE freelancers by skill, hourly rate, experience level and availability.",
  robots: { index: false, follow: false },
};

/**
 * The page's description, and its form while samples are on show (§17). That
 * form also says real profiles rank first in every sort (`genuineFirst`), so
 * an unrated real profile listed above rated samples under "Highest rated" is
 * what members expect.
 */
const DESCRIPTION =
  "Members offering their skills on FORGE. Search by keyword, filter by skill, rate and availability, and open a profile to see their work and reviews.";
const SAMPLE_DESCRIPTION =
  "Freelancers on FORGE. Sample profiles are marked “Sample” and can't be messaged or hired. Real profiles come first, whichever way you sort. Search by keyword, filter by skill, rate and availability, and open a profile to see their work and reviews.";

/** Member freelancer directory (§24 `/freelancers`). */
export default async function FreelancersPage({ searchParams }: PageProps<"/freelancers">) {
  const viewer = await requireViewer();
  const params = await searchParams;
  const query = parseFreelancerSearchParams(params);
  const [results, options, countries, sampleDisclosure] = await Promise.all([
    searchFreelancers(viewer, query),
    getMarketplaceFilterOptions(),
    listFreelancerCountries(),
    getSampleDisclosure(),
  ]);
  const activeFilters = countFreelancerFilters(query);
  const searching = Boolean(query.q) || activeFilters > 0;
  const sortOptions = FREELANCER_SORTS.map((sort) => ({ value: sort, label: FREELANCER_SORT_LABELS[sort] }));
  const filters = <FreelancerFilters categories={options.categories} skills={options.skills} countries={countries} />;

  let content: ReactNode;
  if (results.items.length > 0) {
    content = (
      <div className="space-y-4">
        <ul aria-label="Freelancers" className="grid gap-3 md:grid-cols-2">
          {results.items.map((freelancer) => (
            <li key={freelancer.id} className="flex">
              <FreelancerCard freelancer={freelancer} className="w-full" />
            </li>
          ))}
        </ul>
        <Pagination
          page={results.page}
          totalPages={results.totalPages}
          total={results.total}
          pageSize={results.pageSize}
          itemLabel="freelancers"
        />
      </div>
    );
  } else if (results.total > 0) {
    content = (
      <EmptyState
        icon={SearchXIcon}
        title="This page is empty"
        description="The results have fewer pages than that. Go back to the last page of results."
        action={
          <Button asChild variant="outline">
            <Link href={hrefWithParams("/freelancers", params, { page: String(results.totalPages) })}>Go to the last page</Link>
          </Button>
        }
      />
    );
  } else if (searching) {
    content = (
      <EmptyState
        icon={SearchXIcon}
        title="No freelancers match your search"
        description="Try different keywords, fewer skills or a wider rate range."
        action={
          <Button asChild variant="outline">
            <Link href="/freelancers">Clear filters</Link>
          </Button>
        }
      />
    );
  } else {
    content = (
      <EmptyState
        icon={UsersRoundIcon}
        title="No freelancers listed yet"
        description={
          viewer.role === "FREELANCER"
            ? "Profiles appear here once they have a headline and an hourly rate. Complete yours so clients can find you."
            : "Freelancer profiles appear here as members complete them. Post a job to start receiving proposals meanwhile."
        }
        action={
          viewer.role === "FREELANCER" ? (
            <Button asChild variant="outline">
              <Link href={toRoute("/dashboard/profile")}>Complete your profile</Link>
            </Button>
          ) : viewer.role === "CLIENT" ? (
            <Button asChild>
              <Link href={toRoute("/client/jobs/create")}>Post a job</Link>
            </Button>
          ) : null
        }
      />
    );
  }

  return (
    <Container className="py-6 md:py-8">
      <PageHeader title="Freelancers" description={sampleDisclosure ? SAMPLE_DESCRIPTION : DESCRIPTION} />
      <div className="grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <aside aria-label="Freelancer filters" className="hidden lg:block">
          <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-lg border bg-card p-4 shadow-2xs">{filters}</div>
        </aside>
        <div className="min-w-0 space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <SearchInput
              placeholder="Search by skill or specialty"
              label="Search freelancers"
              maxLength={SEARCH_QUERY_MAX_LENGTH}
              className="sm:max-w-sm"
            />
            <div className="flex items-center gap-2 sm:ml-auto">
              <FilterSheet activeCount={activeFilters}>{filters}</FilterSheet>
              <SortSelect options={sortOptions} defaultValue="best_match" className="flex-1 sm:flex-none" />
            </div>
          </div>
          <p className="type-caption text-muted-foreground" aria-live="polite">
            {pluralize(results.total, "freelancer")}
            {query.q ? ` for “${query.q}”` : ""}
            {activeFilters > 0 ? ` with ${pluralize(activeFilters, "filter")}` : ""}
          </p>
          {content}
        </div>
      </div>
    </Container>
  );
}
