import { Container } from "@/components/shared/container";
import { DetailSkeleton } from "@/components/shared/loading-skeleton";

export default function FreelancerProfileLoading() {
  return (
    <Container className="py-6 md:py-8">
      <DetailSkeleton />
    </Container>
  );
}
