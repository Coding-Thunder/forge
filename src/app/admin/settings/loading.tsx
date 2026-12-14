import { FormSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function AdminSettingsLoading() {
  return (
    <PageSkeleton>
      <FormSkeleton fields={8} />
    </PageSkeleton>
  );
}
