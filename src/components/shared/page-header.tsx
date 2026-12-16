import { Fragment } from "react";
import type * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { cn } from "@/lib/utils";

export interface BreadcrumbEntry {
  label: string;
  /** Omit for the current page (the last entry). */
  href?: Route;
}

export interface PageHeaderProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Buttons or links aligned to the right on wide screens. */
  actions?: React.ReactNode;
  breadcrumbs?: BreadcrumbEntry[];
  /** Small row under the description: status badges and dates (admin pages may add a DemoBadge, §17). */
  meta?: React.ReactNode;
  /** Short label above the title, e.g. the area or the entity type. */
  eyebrow?: React.ReactNode;
  /** "marketing" sets the title a step larger, above the marketing-size section headings (`Section size="marketing"`). */
  size?: "default" | "marketing";
  className?: string;
}

/** Title block at the top of every page. Renders the page's only `<h1>`. */
export function PageHeader({ title, description, actions, breadcrumbs, meta, eyebrow, size = "default", className }: PageHeaderProps) {
  return (
    <header data-slot="page-header" className={cn("flex flex-col gap-3 pb-6", className)}>
      {breadcrumbs && breadcrumbs.length > 0 ? (
        <Breadcrumb>
          <BreadcrumbList>
            {breadcrumbs.map((crumb, index) => {
              const isLast = index === breadcrumbs.length - 1;
              return (
                <Fragment key={`${crumb.label}-${index}`}>
                  <BreadcrumbItem>
                    {crumb.href && !isLast ? (
                      <BreadcrumbLink asChild>
                        <Link href={crumb.href}>{crumb.label}</Link>
                      </BreadcrumbLink>
                    ) : (
                      <BreadcrumbPage>{crumb.label}</BreadcrumbPage>
                    )}
                  </BreadcrumbItem>
                  {isLast ? null : <BreadcrumbSeparator />}
                </Fragment>
              );
            })}
          </BreadcrumbList>
        </Breadcrumb>
      ) : null}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          {eyebrow ? <div className="type-overline text-muted-foreground">{eyebrow}</div> : null}
          <h1 className={cn(size === "marketing" ? "type-title-1" : "type-title-2", "break-words text-foreground")}>{title}</h1>
          {description ? <div className="max-w-2xl text-pretty text-muted-foreground">{description}</div> : null}
          {meta ? <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1">{meta}</div> : null}
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}
