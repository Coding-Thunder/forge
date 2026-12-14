import Link from "next/link";
import type { Route } from "next";
import { CircleCheckIcon, CircleIcon } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

export interface ChecklistEntry {
  key: string;
  label: string;
  done: boolean;
  /** Where to fix it, or null when it cannot be opened from here. */
  href: Route | null;
}

export interface CompletionChecklistProps {
  percent: number;
  items: ChecklistEntry[];
  title?: string;
  description?: string;
  /** `card` draws its own surface; `plain` sits inside another card. */
  variant?: "card" | "plain";
  className?: string;
}

/** Profile completion: percentage, bar and the weighted checklist (§22 `getProfileChecklist`). */
export function CompletionChecklist({
  percent,
  items,
  title = "Profile completion",
  description,
  variant = "card",
  className,
}: CompletionChecklistProps) {
  const remaining = items.filter((item) => !item.done);
  const done = items.filter((item) => item.done);
  return (
    <section
      aria-label={title}
      className={cn(variant === "card" && "rounded-lg border bg-card p-4 shadow-2xs", "space-y-3", className)}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="type-label text-foreground">{title}</h2>
        <span className="type-figure text-lg font-semibold text-foreground">{percent}%</span>
      </div>
      <Progress value={percent} aria-label={`${title}: ${percent}%`} />
      {description ? <p className="type-caption text-muted-foreground">{description}</p> : null}
      {items.length === 0 ? (
        <p className="type-caption text-muted-foreground">Choose your account type to see what to add.</p>
      ) : remaining.length === 0 ? (
        <p className="type-caption text-success">Everything on the checklist is done.</p>
      ) : null}
      <ul className="space-y-1.5">
        {[...remaining, ...done].map((item) => (
          <li key={item.key} className="flex items-start gap-2 text-sm">
            {item.done ? (
              <CircleCheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
            ) : (
              <CircleIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0">
              {item.done ? (
                <span className="text-muted-foreground">
                  {item.label}
                  <span className="sr-only"> (done)</span>
                </span>
              ) : item.href ? (
                <Link href={item.href} className="font-medium text-foreground underline-offset-4 hover:text-primary hover:underline">
                  {item.label}
                </Link>
              ) : (
                <span className="text-foreground">{item.label}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
