import { PageSkeleton, StatsSkeleton, TableSkeleton } from "@/components/shared/loading-skeleton";

export default function AdminSubscriptionsLoading() {
  return (
    <PageSkeleton>
      <div className="space-y-6">
        <StatsSkeleton count={3} className="xl:grid-cols-3" />
        <TableSkeleton rows={10} columns={6} />
      </div>
    </PageSkeleton>
  );
}
