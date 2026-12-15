import type * as React from "react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { PATHS, toRoute } from "@/components/layout/nav";
import { PolicyLinks } from "@/components/layout/policy-links";
import { cn } from "@/lib/utils";

export interface StatusPageProps {
  /** Short code above the title: "404", "403", "Error". */
  code: string;
  title: string;
  description: React.ReactNode;
  actions?: React.ReactNode;
  /** Extra content under the actions (support-view notice, reference). */
  children?: React.ReactNode;
  className?: string;
}

/** Full-page frame for 404, 403 and error screens, outside any shell. */
export function StatusPage({ code, title, description, actions, children, className }: StatusPageProps) {
  return (
    <div className={cn("flex flex-1 flex-col", className)}>
      <header className="px-4 py-5 sm:px-8">
        <Link href={toRoute(PATHS.home)} className="inline-flex rounded-md" aria-label="FORGE home">
          <Logo size={24} decorative />
        </Link>
      </header>
      <main id="main-content" className="flex flex-1 items-center justify-center px-4 pb-24 sm:px-8">
        <div className="w-full max-w-lg">
          <p className="type-figure text-sm font-medium text-primary-strong">{code}</p>
          <h1 className="mt-2 type-title-1 text-foreground">{title}</h1>
          <div className="mt-3 type-body-lg text-pretty text-muted-foreground">{description}</div>
          {actions ? <div className="mt-7 flex flex-wrap items-center gap-2">{actions}</div> : null}
          {children ? <div className="mt-8">{children}</div> : null}
        </div>
      </main>
      <footer className="px-4 pb-8 sm:px-8">
        <PolicyLinks />
      </footer>
    </div>
  );
}
