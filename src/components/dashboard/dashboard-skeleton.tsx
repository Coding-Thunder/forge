import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Loading state of both dashboards: header, figures, chart and lists in the same layout as the page. */
export function DashboardSkeleton({ label, stats = 4, statColumns = 4 }: { label: string; stats?: number; statColumns?: 3 | 4 }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="flex w-full flex-col gap-8">
      <span className="sr-only">{label}</span>
      <div className="flex flex-col gap-3 pb-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2.5">
          <Skeleton className="h-7 w-64 max-w-full" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        <Skeleton className="h-8 w-32" />
      </div>
      <div className={cn("grid gap-3 sm:grid-cols-2", statColumns === 3 ? "xl:grid-cols-3" : "xl:grid-cols-4")}>
        {Array.from({ length: stats }, (_, index) => (
          <div key={index} className="space-y-2.5 rounded-lg border bg-card p-4">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-20" />
            <Skeleton className="h-3 w-32" />
          </div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <div className="space-y-4 rounded-lg border bg-card p-4">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-52 w-full" />
          </div>
          <div className="space-y-4 rounded-lg border bg-card p-4">
            <Skeleton className="h-5 w-36" />
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="flex items-start gap-3">
                <Skeleton className="size-7 shrink-0 rounded-full" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <div className="space-y-3 rounded-lg border bg-card p-4">
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-1.5 w-full" />
          </div>
          <div className="space-y-3 rounded-lg border bg-card p-4">
            <Skeleton className="h-5 w-32" />
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton key={index} className="h-10 w-full" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
