import { CardsSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function AdminReportsLoading() {
  return (
    <PageSkeleton>
      <CardsSkeleton count={6} className="sm:grid-cols-1 lg:grid-cols-1" />
    </PageSkeleton>
  );
}
