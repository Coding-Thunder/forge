import { LoadingRegion, TableSkeleton } from "@/components/shared/loading-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

export default function ClientJobsLoading() {
  return (
    <LoadingRegion label="Loading your jobs" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-4 w-56" />
        </div>
        <Skeleton className="h-8 w-28" />
      </div>
      <Skeleton className="h-10 w-full max-w-md" />
      <TableSkeleton region={false} rows={6} columns={6} />
    </LoadingRegion>
  );
}
