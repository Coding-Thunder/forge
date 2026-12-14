import type { Route } from "next";
import Link from "next/link";
import { CONTRACT_TABS, type ContractTab } from "@/lib/validation/contracts";
import type { ContractTabCounts } from "@/server/services/contracts/types";
import { cn } from "@/lib/utils";
import { CONTRACT_TAB_LABELS } from "./copy";

/**
 * Offers / Active / Completed / Cancelled and declined, as links (the server
 * renders the selected list; browser history works). Scrolls on narrow screens;
 * `relative` keeps the screen-reader-only count labels inside the scroll area,
 * so they cannot make the page wider than the screen.
 */
export function ContractTabs({
  basePath,
  active,
  counts,
  className,
}: {
  basePath: "/dashboard/projects" | "/client/contracts";
  active: ContractTab;
  counts: ContractTabCounts;
  className?: string;
}) {
  return (
    <nav aria-label="Contract status" className={cn("relative overflow-x-auto border-b", className)}>
      <ul className="flex min-w-max gap-1">
        {CONTRACT_TABS.map((tab) => {
          const selected = tab === active;
          return (
            <li key={tab}>
              <Link
                href={`${basePath}?tab=${tab}` as Route}
                scroll={false}
                aria-current={selected ? "page" : undefined}
                className={cn(
                  "-mb-px inline-flex h-10 items-center gap-1.5 border-b-2 px-3 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  selected ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {CONTRACT_TAB_LABELS[tab]}
                <span
                  className={cn(
                    "rounded-full px-1.5 text-xs tabular-nums",
                    selected ? "bg-primary-soft text-primary-strong" : "bg-muted text-muted-foreground",
                  )}
                >
                  {counts[tab]}
                  <span className="sr-only"> contracts</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
