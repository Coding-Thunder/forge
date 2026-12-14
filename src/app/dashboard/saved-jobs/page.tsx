import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { BookmarkIcon, SearchXIcon } from "lucide-react";
import { toRoute } from "@/components/layout/nav";
import { JobCard } from "@/components/marketplace/job-card";
import { SaveJobButton } from "@/components/marketplace/save-job-button";
import { hrefWithParams } from "@/components/marketplace/search-href";
import { UnsaveJobButton } from "@/components/marketplace/unsave-job-button";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { parsePageParams } from "@/lib/pagination";
import { requireRole } from "@/server/auth/viewer";
import { listSavedJobs } from "@/server/services/marketplace/saved-jobs";
import type { SavedJobDTO } from "@/server/services/marketplace/types";

export const metadata: Metadata = {
  title: "Saved jobs",
  robots: { index: false, follow: false },
};

function UnavailableSavedJob({ item }: { item: SavedJobDTO }) {
  const job = item.job;
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-dashed bg-card/60 p-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-medium break-words text-foreground">{job ? job.title : "This job is no longer available"}</span>
          {job ? <StatusBadge kind="job" status={job.status} /> : null}
        </p>
        <p className="text-sm text-muted-foreground">
          {job
            ? "The client has paused or hidden this job, so it can't be opened right now."
            : "The client deleted it or it was removed from FORGE."}{" "}
          Saved {formatDate(item.savedAt)}.
        </p>
      </div>
      <UnsaveJobButton jobId={item.jobId} jobTitle={job?.title} className="self-start sm:self-center" />
    </div>
  );
}

/** Saved jobs (§24 `/dashboard/saved-jobs`): newest first, each with the job's current status. */
export default async function SavedJobsPage({ searchParams }: PageProps<"/dashboard/saved-jobs">) {
  const viewer = await requireRole("FREELANCER");
  const params = await searchParams;
  const saved = await listSavedJobs(viewer, parsePageParams(params));

  let content: ReactNode;
  if (saved.items.length > 0) {
    content = (
      <div className="space-y-4">
        <ul aria-label="Saved jobs" className="grid grid-cols-1 gap-3">
          {saved.items.map((item) => (
            <li key={item.id}>
              {item.job && item.viewable ? (
                <JobCard
                  job={item.job}
                  action={
                    item.job.isDemo === viewer.isDemo ? (
                      <SaveJobButton jobId={item.job.id} jobTitle={item.job.title} saved />
                    ) : (
                      <UnsaveJobButton jobId={item.jobId} jobTitle={item.job.title} />
                    )
                  }
                />
              ) : (
                <UnavailableSavedJob item={item} />
              )}
            </li>
          ))}
        </ul>
        <Pagination page={saved.page} totalPages={saved.totalPages} total={saved.total} pageSize={saved.pageSize} itemLabel="saved jobs" />
      </div>
    );
  } else if (saved.total > 0) {
    content = (
      <EmptyState
        icon={SearchXIcon}
        title="This page is empty"
        description="You have fewer saved jobs than that. Go back to the last page."
        action={
          <Button asChild variant="outline">
            <Link href={hrefWithParams("/dashboard/saved-jobs", params, { page: String(saved.totalPages) })}>Go to the last page</Link>
          </Button>
        }
      />
    );
  } else {
    content = (
      <EmptyState
        icon={BookmarkIcon}
        title="No saved jobs yet"
        description="Save jobs while you browse to compare them and apply later. They stay here until you remove them."
        action={
          <Button asChild>
            <Link href={toRoute("/dashboard/jobs")}>Find work</Link>
          </Button>
        }
      />
    );
  }

  return (
    <>
      <PageHeader
        title="Saved jobs"
        description="Jobs you saved to come back to. Closed jobs stay here with their current status until you remove them."
      />
      {content}
    </>
  );
}
