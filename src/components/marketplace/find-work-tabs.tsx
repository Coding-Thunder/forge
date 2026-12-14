import Link from "next/link";
import { cn } from "@/lib/utils";
import { FIND_WORK_TAB_LABELS, FIND_WORK_TABS, type FindWorkTab } from "@/lib/validation/marketplace";
import { hrefWithParams, type SearchParamsInput } from "./search-href";

export interface FindWorkTabsProps {
  current: FindWorkTab;
  /** Current query parameters; filters carry over between tabs, the page and sort do not. */
  params: SearchParamsInput;
  className?: string;
}

/** "Best matches" and "Most recent" on the find-work page, as links that keep the filters. Server-safe. */
export function FindWorkTabs({ current, params, className }: FindWorkTabsProps) {
  return (
    <nav aria-label="Job lists" className={cn("border-b", className)}>
      <ul className="-mb-px flex gap-4">
        {FIND_WORK_TABS.map((tab) => {
          const active = tab === current;
          return (
            <li key={tab}>
              <Link
                href={hrefWithParams("/dashboard/jobs", params, { tab: tab === "best" ? null : tab, page: null, sort: null })}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex h-9 items-center border-b-2 px-0.5 text-sm font-medium transition-colors outline-none focus-visible:text-foreground focus-visible:underline",
                  active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {FIND_WORK_TAB_LABELS[tab]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
