import { Skeleton } from "@/components/ui/skeleton";
import { LoadingRegion } from "@/components/shared/loading-skeleton";

export default function MembershipStatusLoading() {
  return (
    <LoadingRegion label="Loading payment status" className="flex flex-col gap-6">
      <Skeleton className="h-7 w-44" />
      <div className="space-y-2 rounded-lg border bg-card p-4">
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-4 w-full max-w-md" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="space-y-1.5">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-5 w-28" />
          </div>
        ))}
      </div>
      <Skeleton className="h-9 w-32" />
    </LoadingRegion>
  );
}
