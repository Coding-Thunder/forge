import Link from "next/link";
import type { ReactNode } from "react";
import { SearchXIcon } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { Button } from "@/components/ui/button";
import type { Role } from "@/lib/domain/enums";
import type { Paginated } from "@/lib/pagination";
import type { JobCardDTO } from "@/server/services/marketplace/types";
import { JobCard } from "./job-card";
import { SaveJobButton } from "./save-job-button";
import { hrefWithParams, type SearchParamsInput } from "./search-href";

export interface JobResultsProps {
  results: Paginated<JobCardDTO>;
  /** Ids of jobs the viewer saved (freelancers). */
  savedIds: ReadonlySet<string>;
  viewer: { role: Role | null; isDemo: boolean };
  /** Shown when nothing matches at all. */
  empty: ReactNode;
  /** For the "back to the last page" link when the page is past the end. */
  path: string;
  params: SearchParamsInput;
  label?: string;
}

/**
 * A page of job cards with pagination. Freelancers get a save button on open
 * jobs of their own data realm (§17). Server component.
 */
export function JobResults({ results, savedIds, viewer, empty, path, params, label = "Jobs" }: JobResultsProps) {
  if (results.items.length === 0) {
    if (results.total === 0) return <>{empty}</>;
    return (
      <EmptyState
        icon={SearchXIcon}
        title="This page is empty"
        description="The results have fewer pages than that. Go back to the last page of results."
        action={
          <Button asChild variant="outline">
            <Link href={hrefWithParams(path, params, { page: String(results.totalPages) })}>Go to the last page</Link>
          </Button>
        }
      />
    );
  }
  const canSave = (job: JobCardDTO) => viewer.role === "FREELANCER" && job.status === "OPEN" && job.isDemo === viewer.isDemo;
  return (
    <div className="space-y-4">
      <ul aria-label={label} className="grid grid-cols-1 gap-3">
        {results.items.map((job) => (
          <li key={job.id}>
            <JobCard
              job={job}
              action={canSave(job) ? <SaveJobButton jobId={job.id} jobTitle={job.title} saved={savedIds.has(job.id)} /> : undefined}
            />
          </li>
        ))}
      </ul>
      <Pagination page={results.page} totalPages={results.totalPages} total={results.total} pageSize={results.pageSize} itemLabel="jobs" />
    </div>
  );
}
