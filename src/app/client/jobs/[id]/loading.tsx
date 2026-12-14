import { LoadingRegion, StatsSkeleton } from "@/components/shared/loading-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

export default function ClientJobLoading() {
  return (
    <LoadingRegion label="Loading the job" className="space-y-6">
      <div className="space-y-3">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-7 w-full max-w-lg" />
        <div className="flex gap-2">
          <Skeleton className="h-5 w-16" />
          <Skeleton className="h-5 w-20" />
          <Skeleton className="h-5 w-36" />
        </div>
      </div>
      <Skeleton className="h-10 w-full max-w-md" />
      <StatsSkeleton region={false} count={4} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Skeleton className="h-72 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    </LoadingRegion>
  );
}
