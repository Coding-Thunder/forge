import { Container } from "@/components/shared/container";
import { CardsSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function FreelancersLoading() {
  return (
    <Container className="py-6 md:py-8">
      <PageSkeleton>
        <CardsSkeleton count={6} />
      </PageSkeleton>
    </Container>
  );
}
