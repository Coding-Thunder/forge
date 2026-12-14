import { Container } from "@/components/shared/container";
import { CardsSkeleton, LoadingRegion } from "@/components/shared/loading-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

/** The home page while it loads (the other public pages have their own loading states). */
export default function HomeLoading() {
  return (
    <LoadingRegion label="Loading the home page">
      <div className="bg-inverse" aria-hidden>
        <Container className="space-y-5 py-14 md:py-20">
          <Skeleton className="h-3 w-32 bg-inverse-foreground/10" />
          <Skeleton className="h-11 w-full max-w-md bg-inverse-foreground/10" />
          <Skeleton className="h-5 w-full max-w-xl bg-inverse-foreground/10" />
          <div className="flex gap-2">
            <Skeleton className="h-10 w-44 bg-inverse-foreground/10" />
            <Skeleton className="h-10 w-32 bg-inverse-foreground/10" />
          </div>
        </Container>
      </div>
      <Container className="py-12 md:py-16">
        <CardsSkeleton region={false} count={8} className="lg:grid-cols-4" />
      </Container>
    </LoadingRegion>
  );
}
