import { PageSkeleton, StatsSkeleton, TableSkeleton } from "@/components/shared/loading-skeleton";

export default function AdminOverviewLoading() {
  return (
    <PageSkeleton>
      <div className="space-y-6">
        <StatsSkeleton count={8} />
        <StatsSkeleton count={2} className="xl:grid-cols-2" />
        <TableSkeleton rows={5} columns={3} />
      </div>
    </PageSkeleton>
  );
}
