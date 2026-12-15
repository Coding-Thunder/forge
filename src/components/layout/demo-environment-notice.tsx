"use client";

import { useState } from "react";
import Link from "next/link";
import { InfoIcon, XIcon } from "lucide-react";
import { DEMO_NOTICE_COOKIE } from "@/components/layout/demo-notice-cookie";
import { PATHS, toRoute } from "@/components/layout/nav";
import { SAMPLE_CONTENT_ANCHOR, SAMPLE_SITE_NOTICE } from "@/components/marketplace/sample-copy";
import type { SampleShare } from "@/server/services/public/sample-disclosure";

function hideForThisVisit(): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  // No Max-Age or Expires: a session cookie, so the notice returns on the next visit (§17).
  document.cookie = `${DEMO_NOTICE_COOKIE}=hidden; Path=/; SameSite=Lax${secure}`;
}

/**
 * The sample notice (§17): one compact line on every page while the sample
 * disclosures are on, saying whether most or some profiles and jobs are
 * samples (`share`), dismissible for the rest of the browser session.
 * `preview` (style guide) keeps the dismiss button inert.
 */
export function DemoEnvironmentNotice({ share, preview = false }: { share: SampleShare; preview?: boolean }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div role="region" aria-label="About this marketplace" className="border-b border-info/20 bg-info-soft text-info" data-print-hidden>
      <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-1.5 type-caption sm:px-6 lg:px-8">
        <InfoIcon className="hidden size-3.5 shrink-0 sm:block" aria-hidden />
        <p className="min-w-0 flex-1 text-center">
          {SAMPLE_SITE_NOTICE[share]}{" "}
          <Link href={toRoute(`${PATHS.about}#${SAMPLE_CONTENT_ANCHOR}`)} className="font-medium underline underline-offset-2 hover:text-foreground">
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
