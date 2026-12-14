import { CardsSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function SavedJobsLoading() {
  return (
    <PageSkeleton>
      <CardsSkeleton count={4} />
    </PageSkeleton>
  );
}
