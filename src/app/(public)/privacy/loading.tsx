import { Container } from "@/components/shared/container";
import { DetailSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function PolicyLoading() {
  return (
    <Container size="md" className="py-8 md:py-12">
      <PageSkeleton>
        <DetailSkeleton />
      </PageSkeleton>
    </Container>
  );
}
