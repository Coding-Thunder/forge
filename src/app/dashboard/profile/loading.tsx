import { FormSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function FreelancerProfileLoading() {
  return (
    <PageSkeleton>
      <FormSkeleton fields={6} />
    </PageSkeleton>
  );
}
