import { DetailSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function AdminDisputeLoading() {
  return (
    <PageSkeleton>
      <DetailSkeleton />
    </PageSkeleton>
  );
}
