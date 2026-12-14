import { useId } from "react";
import type * as React from "react";
import { Container, type ContainerSize } from "@/components/shared/container";
import { cn } from "@/lib/utils";

export interface MarketingSectionProps extends Omit<React.ComponentProps<"section">, "title"> {
  /** Short label above the heading. */
  eyebrow?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Links aligned with the heading on wide screens ("See all categories"). */
  actions?: React.ReactNode;
  /** `muted` sets the band on a tinted background to separate it from its neighbours. */
  tone?: "default" | "muted";
  containerSize?: ContainerSize;
}

/** A full-width band of a marketing page with its own `<h2>`. */
export function MarketingSection({
  eyebrow,
  title,
  description,
  actions,
  tone = "default",
  containerSize = "xl",
  className,
  children,
  ...props
}: MarketingSectionProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className={cn("py-12 md:py-16", tone === "muted" && "border-y bg-muted/40", className)}
      {...props}
    >
      <Container size={containerSize}>
        <div className="mb-7 flex flex-col gap-4 md:mb-9 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl space-y-2">
            {eyebrow ? <p className="type-overline text-primary-strong">{eyebrow}</p> : null}
            <h2 id={headingId} className="type-title-1 text-foreground">
              {title}
            </h2>
            {description ? <div className="type-lead">{description}</div> : null}
          </div>
          {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
        {children}
      </Container>
    </section>
  );
}
