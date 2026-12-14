import { CardsSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function FindWorkLoading() {
  return (
    <PageSkeleton>
      <CardsSkeleton count={6} />
    </PageSkeleton>
  );
}
