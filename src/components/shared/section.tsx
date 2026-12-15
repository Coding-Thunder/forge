import { useId } from "react";
import type * as React from "react";
import { cn } from "@/lib/utils";

export interface SectionProps extends Omit<React.ComponentProps<"section">, "title"> {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** `card` puts the content on a bordered surface; `plain` keeps it on the page. */
  variant?: "plain" | "card";
  /** Remove the inner padding of a `card` section (for full-width tables and lists). */
  flush?: boolean;
  /** `marketing` gives the heading the larger scale of long marketing pages (/about, /pricing, §23); app screens keep `default`. */
  size?: "default" | "marketing";
  contentClassName?: string;
}

/** A titled block of page content with an optional description and actions. */
export function Section({
  title,
  description,
  actions,
  variant = "plain",
  flush = false,
  size = "default",
  className,
  contentClassName,
  children,
  ...props
}: SectionProps) {
  const headingId = useId();
  const hasHeader = Boolean(title || description || actions);
  const isCard = variant === "card";

  return (
    <section
      data-slot="section"
      aria-labelledby={title ? headingId : undefined}
      className={cn(isCard ? "overflow-hidden rounded-lg border bg-card shadow-2xs" : "space-y-3", className)}
      {...props}
    >
      {hasHeader ? (
        <div
          className={cn(
            "flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between",
            isCard && "border-b px-4 py-3",
          )}
        >
          <div className="min-w-0 space-y-0.5">
            {title ? (
              <h2 id={headingId} className={cn(size === "marketing" ? "type-title-2" : "type-title-4", "text-foreground")}>
                {title}
              </h2>
            ) : null}
            {description ? <div className="type-label font-normal text-muted-foreground">{description}</div> : null}
          </div>
          {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      <div className={cn(isCard && !flush && "p-4", contentClassName)}>{children}</div>
    </section>
  );
}
