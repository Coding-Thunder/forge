import { Skeleton } from "@/components/ui/skeleton";
import { LoadingRegion } from "@/components/shared/loading-skeleton";

/** Loading state of the notifications pages. */
export function NotificationsSkeleton() {
  return (
    <LoadingRegion label="Loading notifications" className="space-y-5">
      <div className="flex flex-col gap-4 pb-1 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-7 w-44" />
          <Skeleton className="h-4 w-full max-w-md" />
        </div>
        <Skeleton className="h-8 w-36" />
      </div>
      <Skeleton className="h-10 w-48" />
      <div className="space-y-2">
        <Skeleton className="h-3 w-16" />
        <div className="divide-y rounded-lg border bg-card">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="flex gap-3 p-4">
              <Skeleton className="size-8 shrink-0 rounded-lg" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-1/2" />
                <Skeleton className="h-3 w-5/6" />
                <Skeleton className="h-3 w-20" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </LoadingRegion>
  );
}
