import { Container } from "@/components/shared/container";
import { CardsSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function PricingLoading() {
  return (
    <Container size="lg" className="py-8 md:py-12">
      <PageSkeleton>
        <CardsSkeleton count={2} className="md:grid-cols-2 lg:grid-cols-2" />
      </PageSkeleton>
    </Container>
  );
}
