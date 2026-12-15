import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/brand/logo";
import { Container } from "@/components/shared/container";
import type { ClientViewer } from "@/components/layout/client-viewer";
import { MobileNav } from "@/components/layout/mobile-nav";
import { PATHS, PUBLIC_NAV, dashboardHrefFor, dashboardLabelFor, resolveNavLinks, toRoute, userMenuLinks } from "@/components/layout/nav";
import { lockedNavPaths } from "@/components/layout/nav-locks";
import { PublicNavLinks } from "@/components/layout/public-nav-links";
import { UserMenu } from "@/components/layout/user-menu";
import { isPaymentsConfigured } from "@/lib/env";

/**
 * Marketing and marketplace header: logo, main links, and sign-in or account
 * controls. Marketplace links are member-only (§18): they show a lock for
 * visitors and viewers without membership.
 */
export function PublicHeader({ viewer }: { viewer: ClientViewer | null }) {
  const checkoutOpen = isPaymentsConfigured();
  const links = resolveNavLinks(
    PUBLIC_NAV.header,
    lockedNavPaths(viewer, PUBLIC_NAV.header.map((link) => String(link.href))),
    viewer !== null,
  );
  return (
    <header className="sticky top-0 z-40 border-b bg-background" data-print-hidden>
      <Container className="flex h-16 items-center gap-4 lg:gap-8">
        <Link href={toRoute(PATHS.home)} className="shrink-0 rounded-md" aria-label="FORGE home">
          <Logo size={26} decorative />
        </Link>
        <PublicNavLinks links={links} className="hidden md:block" />
        <div className="ml-auto flex items-center gap-2">
          {viewer ? (
            <>
              <Button asChild variant="outline" className="hidden sm:inline-flex">
                <Link href={dashboardHrefFor(viewer)}>{dashboardLabelFor(viewer, { checkoutOpen })}</Link>
              </Button>
              <UserMenu
                viewer={viewer}
                showDashboardLink
                lockedPaths={lockedNavPaths(
                  viewer,
                  userMenuLinks(viewer).map((link) => String(link.href)),
                )}
              />
            </>
          ) : (
            <>
              <Button asChild variant="ghost" className="hidden sm:inline-flex">
                <Link href={PUBLIC_NAV.login}>Sign in</Link>
              </Button>
              <Button asChild className="hidden sm:inline-flex">
                <Link href={PUBLIC_NAV.register}>Create account</Link>
              </Button>
            </>
          )}
          <MobileNav viewer={viewer} links={links} checkoutOpen={checkoutOpen} className="md:hidden" />
        </div>
      </Container>
    </header>
  );
}
