import type * as React from "react";
import type { LucideIcon } from "lucide-react";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  title: string;
  description?: React.ReactNode;
  icon?: LucideIcon;
  /** The next step: a button or link ("Post a job", "Browse jobs"). */
  action?: React.ReactNode;
  /** Extra actions or notes below the main action. */
  children?: React.ReactNode;
  /** `bordered` draws a dashed outline (lists and sections); `plain` sits on the surface it is in. */
  variant?: "bordered" | "plain";
  size?: "default" | "compact";
  className?: string;
}

/** Shown when a list or section has nothing to show yet. Always offer a next step. */
export function EmptyState({
  title,
  description,
  icon: Icon,
  action,
  children,
  variant = "bordered",
  size = "default",
  className,
}: EmptyStateProps) {
  return (
    <Empty
      className={cn(
        "rounded-lg",
        variant === "bordered" ? "border border-dashed bg-card/60" : "border-0",
        size === "compact" ? "gap-3 p-5" : "gap-4 px-6 py-10",
        className,
      )}
    >
      <EmptyHeader>
        {Icon ? (
          <EmptyMedia variant="icon" className="size-9 rounded-lg border bg-card text-muted-foreground shadow-2xs">
            <Icon aria-hidden />
          </EmptyMedia>
        ) : null}
        <EmptyTitle className="type-title-4">{title}</EmptyTitle>
        {description ? <EmptyDescription className="text-pretty">{description}</EmptyDescription> : null}
      </EmptyHeader>
      {action || children ? (
        <EmptyContent>
          {action ? <div className="flex flex-wrap items-center justify-center gap-2">{action}</div> : null}
          {children}
        </EmptyContent>
      ) : null}
    </Empty>
  );
}
