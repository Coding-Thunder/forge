import type { Route } from "next";
import Link from "next/link";
import { cn } from "@/lib/utils";

export interface SegmentedLinkOption {
  value: string;
  label: string;
  href: Route;
}

/**
 * A small segmented control made of links (URL-driven, so the server renders
 * the chosen view): the analytics scope switch, the interval switch and the
 * payments views. On a narrow screen it scrolls sideways inside its own width
 * instead of pushing the page wider.
 */
export function SegmentedLinks({
  label,
  options,
  active,
  className,
}: {
  label: string;
  options: SegmentedLinkOption[];
  active: string;
  className?: string;
}) {
  return (
    <nav aria-label={label} className={cn("inline-flex max-w-full overflow-x-auto rounded-lg border bg-muted/50 p-0.5 sm:overflow-visible", className)}>
      {options.map((option) => {
        const selected = option.value === active;
        return (
          <Link
            key={option.value}
            href={option.href}
            scroll={false}
            aria-current={selected ? "page" : undefined}
            className={cn(
              "inline-flex h-7 shrink-0 items-center rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              selected ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </Link>
        );
      })}
    </nav>
  );
}
