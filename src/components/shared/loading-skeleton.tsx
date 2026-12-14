import type * as React from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function LoadingRegion({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className={cn("w-full", className)}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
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

export function TableSkeleton({ rows = 6, columns = 4, className }: { rows?: number; columns?: number; className?: string }) {
  return (
    <LoadingRegion label="Loading table" className={cn("overflow-hidden rounded-lg border bg-card", className)}>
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
    </LoadingRegion>
  );
}

export function CardsSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <LoadingRegion label="Loading" className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-3", className)}>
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
    </LoadingRegion>
  );
}

export function StatsSkeleton({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <LoadingRegion label="Loading figures" className={cn("grid gap-3 sm:grid-cols-2 xl:grid-cols-4", className)}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="space-y-2.5 rounded-lg border bg-card p-4">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-28" />
          <Skeleton className="h-3 w-20" />
        </div>
      ))}
    </LoadingRegion>
  );
}

export function DetailSkeleton({ className }: { className?: string }) {
  return (
    <LoadingRegion label="Loading details" className={cn("grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]", className)}>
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
    </LoadingRegion>
  );
}

export function FormSkeleton({ fields = 5, className }: { fields?: number; className?: string }) {
  return (
    <LoadingRegion label="Loading form" className={cn("max-w-2xl space-y-5 rounded-lg border bg-card p-5", className)}>
      {Array.from({ length: fields }, (_, index) => (
        <div key={index} className="space-y-2">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className={cn("w-full", index === fields - 1 ? "h-24" : "h-8")} />
        </div>
      ))}
      <Skeleton className="h-8 w-32" />
    </LoadingRegion>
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
