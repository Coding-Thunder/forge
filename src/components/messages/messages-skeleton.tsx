import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Loading state of the messages pages: header, conversation list and thread placeholders. */
export function MessagesSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="w-full">
      <span className="sr-only">Loading messages</span>
      <div className="space-y-2 pb-6">
        <Skeleton className="h-7 w-36" />
        <Skeleton className="h-4 w-full max-w-sm max-sm:hidden" />
      </div>
      <div
        className={cn(
          "grid min-h-[26rem] overflow-hidden rounded-lg border bg-card",
          "h-[calc(100svh-10.5rem)] sm:h-[calc(100svh-11.5rem)] lg:h-[calc(100svh-12.5rem)]",
          "md:grid-cols-[minmax(15rem,20rem)_minmax(0,1fr)] xl:grid-cols-[22rem_minmax(0,1fr)]",
        )}
      >
        <div className="space-y-3 p-3 md:border-r">
          <Skeleton className="h-8 w-full" />
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="flex gap-3 py-1.5">
              <Skeleton className="size-10 shrink-0 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-2/3" />
                <Skeleton className="h-3 w-full" />
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-col max-md:hidden">
          <div className="flex items-center gap-3 border-b p-3">
            <Skeleton className="size-10 rounded-full" />
            <div className="space-y-2">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-3 w-56" />
            </div>
          </div>
          <div className="flex-1 space-y-4 p-4">
            <Skeleton className="h-10 w-2/3 rounded-2xl" />
            <Skeleton className="ml-auto h-10 w-1/2 rounded-2xl" />
            <Skeleton className="h-16 w-3/5 rounded-2xl" />
          </div>
          <div className="border-t p-3">
            <Skeleton className="h-10 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}
