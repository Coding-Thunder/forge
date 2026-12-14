import { Container } from "@/components/shared/container";
import { CardsSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function ExploreLoading() {
  return (
    <Container className="py-6 md:py-8">
      <PageSkeleton>
        <CardsSkeleton count={8} className="lg:grid-cols-4" />
      </PageSkeleton>
    </Container>
  );
}
