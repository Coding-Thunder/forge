import { ExternalLinkIcon, FolderOpenIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PortfolioRefDTO } from "@/server/services/proposals/types";

/** Portfolio projects the freelancer attached to a proposal. */
export function PortfolioRefList({ items, className }: { items: PortfolioRefDTO[]; className?: string }) {
  if (items.length === 0) return null;
  return (
    <ul className={cn("grid gap-2 sm:grid-cols-2", className)}>
      {items.map((item) => (
        <li key={item.id} className="flex min-w-0 items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm">
          <FolderOpenIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">
            {item.title}
            {item.available ? null : <span className="text-muted-foreground"> (removed from the portfolio)</span>}
          </span>
          {item.available && item.link ? (
            <a
              href={item.link}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex shrink-0 items-center gap-1 text-primary hover:underline"
            >
              Open
              <ExternalLinkIcon aria-hidden className="size-3.5" />
              <span className="sr-only">{item.title} (opens in a new tab)</span>
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
