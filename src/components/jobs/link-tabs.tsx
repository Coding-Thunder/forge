import type { Route } from "next";
import Link from "next/link";
import { cn } from "@/lib/utils";

export interface LinkTab {
  key: string;
  label: string;
  href: Route;
  count?: number;
}

/**
 * URL-driven tabs (each tab is a link, so the server renders the selected
 * list and the browser history works). Scrolls inside itself on narrow screens;
 * `relative` keeps the screen-reader-only count labels (absolutely positioned)
 * inside that scroll area, so they cannot make the page wider than the screen.
 */
export function LinkTabs({ tabs, active, label, className }: { tabs: LinkTab[]; active: string; label: string; className?: string }) {
  return (
    <nav aria-label={label} className={cn("relative overflow-x-auto border-b", className)}>
      <ul className="flex min-w-max gap-1">
        {tabs.map((tab) => {
          const selected = tab.key === active;
          return (
            <li key={tab.key}>
              <Link
                href={tab.href}
                scroll={false}
                aria-current={selected ? "page" : undefined}
                className={cn(
                  "-mb-px inline-flex h-10 items-center gap-1.5 border-b-2 px-3 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  selected ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
                {typeof tab.count === "number" ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-xs tabular-nums",
                      selected ? "bg-primary-soft text-primary-strong" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {tab.count}
                    <span className="sr-only"> items</span>
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
