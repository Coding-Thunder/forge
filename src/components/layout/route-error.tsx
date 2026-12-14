"use client";

import Link from "next/link";
import { RotateCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/shared/error-state";
import { PATHS, toRoute } from "@/components/layout/nav";

export interface RouteErrorProps {
  error: unknown;
  retry: () => void;
}

/** Digest of a server error (matches the server log entry), when present. */
export function errorDigest(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "digest" in error) {
    const { digest } = error as { digest?: unknown };
    return typeof digest === "string" ? digest : undefined;
  }
  return undefined;
}

/**
 * Error boundary content for a route segment inside a shell: a friendly
 * message, a retry, and the error reference for support. Area `error.tsx`
 * files render this so the sidebar and top bar stay usable.
 */
export function RouteError({ error, retry }: RouteErrorProps) {
  const reference = errorDigest(error);
  return (
    <ErrorState
      title="This page could not be loaded"
      description="Something went wrong on our side. Try again; if it keeps happening, contact support and quote the reference below."
      reference={reference}
      action={
        <>
          <Button type="button" onClick={retry}>
            <RotateCwIcon data-icon="inline-start" aria-hidden />
            Try again
          </Button>
          <Button asChild variant="outline">
            <Link href={toRoute(PATHS.home)}>Go to the home page</Link>
          </Button>
        </>
      }
      className="my-8"
    />
  );
}
