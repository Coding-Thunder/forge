import { PageSkeleton, TableSkeleton } from "@/components/shared/loading-skeleton";

export default function AdminJobsLoading() {
  return (
    <PageSkeleton>
      <TableSkeleton rows={10} columns={6} />
    </PageSkeleton>
  );
}
