import { PageSkeleton, StatsSkeleton, TableSkeleton } from "@/components/shared/loading-skeleton";

export default function AdminPaymentsLoading() {
  return (
    <PageSkeleton>
      <div className="space-y-6">
        <StatsSkeleton count={2} className="xl:grid-cols-2" />
        <TableSkeleton rows={10} columns={6} />
      </div>
    </PageSkeleton>
  );
}
