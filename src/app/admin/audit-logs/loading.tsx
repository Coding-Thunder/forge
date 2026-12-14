import { PageSkeleton, TableSkeleton } from "@/components/shared/loading-skeleton";

export default function AdminAuditLogsLoading() {
  return (
    <PageSkeleton>
      <TableSkeleton rows={12} columns={4} />
    </PageSkeleton>
  );
}
