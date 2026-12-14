import { Container } from "@/components/shared/container";
import { FormSkeleton, PageSkeleton } from "@/components/shared/loading-skeleton";

export default function ContactLoading() {
  return (
    <Container size="lg" className="py-8 md:py-12">
      <PageSkeleton>
        <FormSkeleton fields={4} />
      </PageSkeleton>
    </Container>
  );
}
