"use client";

import Link from "next/link";
import { RotateCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PATHS, toRoute } from "@/components/layout/nav";
import { errorDigest } from "@/components/layout/route-error";
import { StatusPage } from "@/components/layout/status-page";

/** Root error boundary: a friendly message with a retry (the root layout and banners stay). */
export default function RootErrorBoundary({ error, retry }: { error: unknown; retry: () => void }) {
  const reference = errorDigest(error);
  return (
    <StatusPage
      code="Error"
      title="Something went wrong"
      description="We could not load this page. This is usually temporary: try again in a moment. If it keeps happening, contact support and quote the reference below."
      actions={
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
    >
      {reference ? (
        <p className="type-caption text-muted-foreground">
          Reference <span className="type-figure text-foreground">{reference}</span>
        </p>
      ) : null}
    </StatusPage>
  );
}
