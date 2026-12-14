import { FormSkeleton, LoadingRegion } from "@/components/shared/loading-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

export default function OnboardingLoading() {
  return (
    <LoadingRegion label="Loading account setup" className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <Skeleton className="h-7 w-full" />
      <div className="rounded-xl border bg-card p-4 sm:p-6">
        <FormSkeleton region={false} fields={4} />
      </div>
    </LoadingRegion>
  );
}
