import Link from "next/link";
import type { Route } from "next";
import { ErrorState } from "@/components/shared/error-state";
import { Button } from "@/components/ui/button";

/** Shown in place of a page section whose data could not be loaded. */
export function SectionUnavailable({ retryHref, title, className }: { retryHref: Route; title?: string; className?: string }) {
  return (
    <ErrorState
      kind="unavailable"
      title={title}
      className={className}
      action={
        <Button asChild variant="outline" size="sm">
          <Link href={retryHref}>Try again</Link>
        </Button>
      }
    />
  );
}
