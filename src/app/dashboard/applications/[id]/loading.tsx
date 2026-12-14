import { DetailSkeleton, LoadingRegion } from "@/components/shared/loading-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

export default function FreelancerProposalLoading() {
  return (
    <LoadingRegion label="Loading the proposal" className="space-y-6">
      <div className="space-y-3">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-7 w-full max-w-lg" />
        <Skeleton className="h-5 w-48" />
      </div>
      <DetailSkeleton region={false} />
    </LoadingRegion>
  );
}
