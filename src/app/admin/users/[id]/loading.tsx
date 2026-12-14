import { DetailSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function AdminUserLoading() {
  return (
    <PageSkeleton>
      <DetailSkeleton />
    </PageSkeleton>
  );
}
