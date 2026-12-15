import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { toClientViewer } from "@/components/layout/client-viewer";
import { PATHS, dashboardHrefFor, dashboardLabelFor, toRoute } from "@/components/layout/nav";
import { PolicyLinks } from "@/components/layout/policy-links";
import { SignOutButton } from "@/components/layout/session-actions";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import { Button } from "@/components/ui/button";
import { isPaymentsConfigured } from "@/lib/env";
import { requireViewer } from "@/server/auth/viewer";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * Membership pages (§18): any signed-in account, onboarding may be
 * unfinished and no membership is needed. A minimal header and a centred
 * frame, like the setup wizard.
 */
export default async function MembershipLayout({ children }: LayoutProps<"/membership">) {
  const viewer = toClientViewer(await requireViewer({ allowIncompleteOnboarding: true, membership: "exempt" }));
  const home = dashboardHrefFor(viewer);
  const showHome = home !== toRoute(PATHS.membership);
  return (
    <ViewerProvider viewer={viewer}>
      <header className="border-b bg-background" data-print-hidden>
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4 sm:px-6">
          <Link href={toRoute(PATHS.home)} className="rounded-md" aria-label="FORGE home">
            <Logo size={22} decorative />
          </Link>
          <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-3">
            <span className="hidden truncate type-caption text-muted-foreground md:block">
              Signed in as <span className="font-medium text-foreground">{viewer.email}</span>
            </span>
            {showHome ? (
              <Button asChild size="sm" variant="ghost">
                <Link href={home}>{dashboardLabelFor(viewer, { checkoutOpen: isPaymentsConfigured() })}</Link>
              </Button>
            ) : null}
            {viewer.supportView ? null : <SignOutButton />}
          </div>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="flex-1 px-4 py-8 outline-none sm:px-6 sm:py-12">
        <div className="mx-auto w-full max-w-5xl">{children}</div>
      </main>
      <footer className="px-4 pb-8 sm:px-6" data-print-hidden>
        <PolicyLinks />
      </footer>
    </ViewerProvider>
  );
}
