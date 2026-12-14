import { FormSkeleton, LoadingRegion } from "@/components/shared/loading-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

export default function CreateJobLoading() {
  return (
    <LoadingRegion label="Loading the job form" className="mx-auto w-full max-w-3xl space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-full max-w-md" />
      </div>
      <FormSkeleton region={false} fields={8} />
    </LoadingRegion>
  );
}
