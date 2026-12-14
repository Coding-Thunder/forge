import { PageSkeleton, TableSkeleton } from "@/components/shared/loading-skeleton";

export default function AdminCategoriesLoading() {
  return (
    <PageSkeleton>
      <TableSkeleton rows={10} columns={5} />
    </PageSkeleton>
  );
}
