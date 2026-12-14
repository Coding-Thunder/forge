import { FormSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function FreelancerSettingsLoading() {
  return (
    <PageSkeleton>
      <FormSkeleton fields={5} />
    </PageSkeleton>
  );
}
