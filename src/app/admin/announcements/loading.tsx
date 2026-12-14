import { PageSkeleton, TableSkeleton } from "@/components/shared/loading-skeleton";

export default function AdminAnnouncementsLoading() {
  return (
    <PageSkeleton>
      <TableSkeleton rows={6} columns={5} />
    </PageSkeleton>
  );
}
