"use client";

import Link from "next/link";
import { RotateCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fontVariables } from "@/components/brand/fonts";
import { PATHS, toRoute } from "@/components/layout/nav";
import { errorDigest } from "@/components/layout/route-error";
import { StatusPage } from "@/components/layout/status-page";
import "./globals.css";

/** Replaces the root layout when it fails, so it renders its own document. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const reference = errorDigest(error);
  return (
    <html lang="en-IN" className={fontVariables}>
      <body className="flex min-h-svh flex-col">
        <title>Something went wrong · FORGE</title>
        <StatusPage
          code="Error"
          title="FORGE is having trouble right now"
          description="The page could not be displayed. Your data is safe. Try again in a moment; if the problem continues, contact support and quote the reference below."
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
      </body>
    </html>
  );
}
