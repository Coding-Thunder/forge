import { PageSkeleton, TableSkeleton } from "@/components/shared/loading-skeleton";

export default function AdminDisputesLoading() {
  return (
    <PageSkeleton>
      <TableSkeleton rows={8} columns={6} />
    </PageSkeleton>
  );
}
