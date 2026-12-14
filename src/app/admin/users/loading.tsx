import { PageSkeleton, TableSkeleton } from "@/components/shared/loading-skeleton";

export default function AdminUsersLoading() {
  return (
    <PageSkeleton>
      <TableSkeleton rows={10} columns={6} />
    </PageSkeleton>
  );
}
