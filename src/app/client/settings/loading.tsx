import { FormSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function ClientSettingsLoading() {
  return (
    <PageSkeleton>
      <FormSkeleton fields={6} />
    </PageSkeleton>
  );
}
