import { Container } from "@/components/shared/container";
import { DetailSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function AboutLoading() {
  return (
    <Container size="lg" className="py-8 md:py-12">
      <PageSkeleton>
        <DetailSkeleton />
      </PageSkeleton>
    </Container>
  );
}
