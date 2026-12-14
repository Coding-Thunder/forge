import { Container } from "@/components/shared/container";
import { CardsSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function CategoriesLoading() {
  return (
    <Container className="py-8 md:py-12">
      <PageSkeleton>
        <CardsSkeleton count={6} className="lg:grid-cols-2" />
      </PageSkeleton>
    </Container>
  );
}
