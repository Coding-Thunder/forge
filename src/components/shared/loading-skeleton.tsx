import type * as React from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * The busy region of a loading state (every loading.tsx and async section
 * renders exactly one): role="status" named by `label` ("Loading your jobs"),
 * which is also read out as text, with aria-busy and polite announcements.
 * Skeleton parts placed inside one pass `region={false}` so regions never nest.
 */
export function LoadingRegion({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" aria-label={label} className={cn("w-full", className)}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** A skeleton's own busy region, or a plain wrapper inside a page's region (`region={false}`). */
function SkeletonFrame({ region, label, className, children }: { region: boolean; label: string; className?: string; children: React.ReactNode }) {
  if (region) {
    return (
      <LoadingRegion label={label} className={className}>
        {children}
      </LoadingRegion>
    );
  }
  return <div className={cn("w-full", className)}>{children}</div>;
}

interface SkeletonRegionProps {
  /** False inside another LoadingRegion (a page's loading.tsx): no region of its own. */
  region?: boolean;
}

function HeaderSkeleton() {
  return (
    <div className="space-y-2.5 pb-6">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-7 w-64 max-w-full" />
      <Skeleton className="h-4 w-96 max-w-full" />
    </div>
  );
}

export function TableSkeleton({
  rows = 6,
  columns = 4,
  className,
  region = true,
}: { rows?: number; columns?: number; className?: string } & SkeletonRegionProps) {
  return (
    <SkeletonFrame region={region} label="Loading table" className={cn("overflow-hidden rounded-lg border bg-card", className)}>
      <div className="flex items-center gap-4 border-b bg-muted/40 px-3 py-2.5">
        {Array.from({ length: columns }, (_, index) => (
          <Skeleton key={index} className={cn("h-3", index === 0 ? "w-40" : "w-20")} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="flex items-center gap-4 border-b px-3 py-3 last:border-b-0">
          {Array.from({ length: columns }, (_, column) => (
            <Skeleton key={column} className={cn("h-4", column === 0 ? "w-48 max-w-[40%]" : "w-20")} />
          ))}
        </div>
      ))}
    </SkeletonFrame>
  );
}

export function CardsSkeleton({ count = 6, className, region = true }: { count?: number; className?: string } & SkeletonRegionProps) {
  return (
    <SkeletonFrame region={region} label="Loading" className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-3", className)}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="space-y-3 rounded-lg border bg-card p-4">
          <div className="flex items-center gap-3">
            <Skeleton className="size-9 rounded-full" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-5/6" />
          <div className="flex gap-2 pt-1">
            <Skeleton className="h-5 w-16" />
            <Skeleton className="h-5 w-20" />
          </div>
        </div>
      ))}
    </SkeletonFrame>
  );
}

export function StatsSkeleton({ count = 4, className, region = true }: { count?: number; className?: string } & SkeletonRegionProps) {
  return (
    <SkeletonFrame region={region} label="Loading figures" className={cn("grid gap-3 sm:grid-cols-2 xl:grid-cols-4", className)}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="space-y-2.5 rounded-lg border bg-card p-4">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-28" />
          <Skeleton className="h-3 w-20" />
        </div>
      ))}
    </SkeletonFrame>
  );
}

export function DetailSkeleton({ className, region = true }: { className?: string } & SkeletonRegionProps) {
  return (
    <SkeletonFrame region={region} label="Loading details" className={cn("grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]", className)}>
      <div className="space-y-4 rounded-lg border bg-card p-5">
        <Skeleton className="h-5 w-1/2" />
        <div className="space-y-2">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-4/5" />
        </div>
        <div className="space-y-2 pt-2">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-3/5" />
        </div>
      </div>
      <div className="space-y-3 rounded-lg border bg-card p-5">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="space-y-1.5">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-4 w-32" />
          </div>
        ))}
      </div>
    </SkeletonFrame>
  );
}

export function FormSkeleton({ fields = 5, className, region = true }: { fields?: number; className?: string } & SkeletonRegionProps) {
  return (
    <SkeletonFrame region={region} label="Loading form" className={cn("max-w-2xl space-y-5 rounded-lg border bg-card p-5", className)}>
      {Array.from({ length: fields }, (_, index) => (
        <div key={index} className="space-y-2">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className={cn("w-full", index === fields - 1 ? "h-24" : "h-8")} />
        </div>
      ))}
      <Skeleton className="h-8 w-32" />
    </SkeletonFrame>
  );
}

export function PageSkeleton({ className, children }: { className?: string; children?: React.ReactNode }) {
  return (
    <div className={cn("w-full", className)}>
      <LoadingRegion label="Loading page">
        <HeaderSkeleton />
      </LoadingRegion>
      {children ?? <TableSkeleton />}
    </div>
  );
}

export type LoadingSkeletonVariant = "page" | "table" | "cards" | "stats" | "detail" | "form";

/**
 * Skeletons for `loading.tsx` files and async regions:
 * `<LoadingSkeleton variant="table" />`. `page` renders a header plus a table.
 */
export function LoadingSkeleton({ variant = "page", className }: { variant?: LoadingSkeletonVariant; className?: string }) {
  switch (variant) {
    case "table":
      return <TableSkeleton className={className} />;
    case "cards":
      return <CardsSkeleton className={className} />;
    case "stats":
      return <StatsSkeleton className={className} />;
    case "detail":
      return <DetailSkeleton className={className} />;
    case "form":
      return <FormSkeleton className={className} />;
    case "page":
      return <PageSkeleton className={className} />;
  }
}
