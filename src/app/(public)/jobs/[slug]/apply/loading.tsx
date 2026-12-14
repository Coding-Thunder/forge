import { Container } from "@/components/shared/container";
import { FormSkeleton } from "@/components/shared/loading-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

export default function ApplyLoading() {
  return (
    <Container size="lg" className="py-8 lg:py-10">
      <div aria-busy="true" aria-label="Loading the proposal form" className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-full max-w-md" />
        </div>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <FormSkeleton fields={5} />
          <div className="space-y-4">
            <Skeleton className="h-56 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        </div>
      </div>
    </Container>
  );
}
