"use client";

import { useState } from "react";
import Link from "next/link";
import { InfoIcon, XIcon } from "lucide-react";
import { DEMO_NOTICE_COOKIE } from "@/components/layout/demo-notice-cookie";
import { PATHS, toRoute } from "@/components/layout/nav";

function hideForThisVisit(): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  // No Max-Age or Expires: a session cookie, so the notice returns on the next visit (§17).
  document.cookie = `${DEMO_NOTICE_COOKIE}=hidden; Path=/; SameSite=Lax${secure}`;
}

/**
 * The simulated-marketplace notice (§17): one compact line on every page
 * while demo mode is on, dismissible for the rest of the browser session.
 * `preview` (style guide) keeps the dismiss button inert.
 */
export function DemoEnvironmentNotice({ preview = false }: { preview?: boolean }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div role="region" aria-label="About this marketplace" className="border-b border-info/20 bg-info-soft text-info" data-print-hidden>
      <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-1.5 type-caption sm:px-6 lg:px-8">
        <InfoIcon className="hidden size-3.5 shrink-0 sm:block" aria-hidden />
        <p className="min-w-0 flex-1 text-center">
          FORGE is showing a simulated marketplace: sample profiles, jobs and activity show how the platform works.{" "}
          <Link href={toRoute(`${PATHS.about}#demo-data`)} className="font-medium underline underline-offset-2 hover:text-foreground">
            Learn more
          </Link>
        </p>
        <button
          type="button"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md hover:bg-info/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
          aria-label="Hide this notice for this visit"
          disabled={preview}
          onClick={() => {
            hideForThisVisit();
            setHidden(true);
          }}
        >
          <XIcon className="size-3.5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
