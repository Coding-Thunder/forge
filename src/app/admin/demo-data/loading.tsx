import { FormSkeleton, PageSkeleton, StatsSkeleton, TableSkeleton } from "@/components/shared/loading-skeleton";

export default function AdminDemoDataLoading() {
  return (
    <PageSkeleton>
      <div className="space-y-6">
        <StatsSkeleton />
        <FormSkeleton fields={3} />
        <TableSkeleton rows={8} columns={2} />
      </div>
    </PageSkeleton>
  );
}
