import Link from "next/link";
import { pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PublicCategoryDTO } from "@/server/services/public/types";
import { CategoryIcon } from "./category-icon";

/** "12 open jobs", "No open jobs right now", or null when no count is shown. */
export function openJobsLabel(count: number | null): string | null {
  if (count === null) return null;
  return count > 0 ? pluralize(count, "open job") : "No open jobs right now";
}

export interface CategoryTileProps {
  category: PublicCategoryDTO;
  /** Show the category description under the name. */
  showDescription?: boolean;
  className?: string;
}

/** A category linking to its jobs (`/jobs?category=<slug>`; the marketplace asks visitors to sign in). */
export function CategoryTile({ category, showDescription = false, className }: CategoryTileProps) {
  const count = openJobsLabel(category.openJobCount);
  return (
    <Link
      href={{ pathname: "/jobs", query: { category: category.slug } }}
      className={cn(
        "group flex h-full items-center gap-3 rounded-lg border bg-card p-4 shadow-2xs transition-colors outline-none hover:border-foreground/25 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
        className,
      )}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-strong">
        <CategoryIcon name={category.icon} className="size-5" />
      </span>
      <span className="min-w-0 space-y-1">
        <span className="block font-medium text-foreground group-hover:underline group-hover:underline-offset-2">
          {category.name}
        </span>
        {showDescription && category.description ? (
          <span className="line-clamp-2 block type-caption text-muted-foreground">{category.description}</span>
        ) : null}
        {count ? <span className="block type-caption text-muted-foreground">{count}</span> : null}
      </span>
    </Link>
  );
}

/** A responsive grid of category tiles (1 column on phones, up to 4 on wide screens). */
export function CategoryGrid({
  categories,
  showDescription = false,
  className,
}: {
  categories: PublicCategoryDTO[];
  showDescription?: boolean;
  className?: string;
}) {
  return (
    <ul className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-4", className)}>
      {categories.map((category) => (
        <li key={category.id}>
          <CategoryTile category={category} showDescription={showDescription} />
        </li>
      ))}
    </ul>
  );
}
