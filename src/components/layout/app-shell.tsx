import type * as React from "react";
import { cookies } from "next/headers";
import { AnnouncementBanner } from "@/components/layout/announcement-banner";
import { AppShellFrame } from "@/components/layout/app-shell-frame";
import { toClientViewer, type ClientViewer } from "@/components/layout/client-viewer";
import { EmailVerificationBanner } from "@/components/layout/email-verification-banner";
import { MembershipBanner } from "@/components/layout/membership-banner";
import { AREA_NAV, navPathsOf, userMenuLinks, type AppArea } from "@/components/layout/nav";
import { lockedNavPaths } from "@/components/layout/nav-locks";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import { isPaymentsConfigured } from "@/lib/env";

/** Cookie written by the shadcn sidebar when it is toggled. */
const SIDEBAR_COOKIE = "sidebar_state";

/**
 * Freelancer, client and admin shell (server half). The area layout has
 * already called requireRole(); this renders the sidebar, top bar, banners
 * and provides `useViewer()` to client components. Member-only links (nav
 * and user menu) are locked for viewers without membership access, and the
 * membership banner explains what is missing or due (§18).
 */
export async function AppShell({ area, viewer, children }: { area: AppArea; viewer: ClientViewer; children: React.ReactNode }) {
  const sidebarState = (await cookies()).get(SIDEBAR_COOKIE)?.value;
  const clientViewer = toClientViewer(viewer);
  const menuPaths = userMenuLinks(clientViewer).map((link) => String(link.href));
  const lockedPaths = lockedNavPaths(clientViewer, [...navPathsOf(AREA_NAV[area]), ...menuPaths]);
  const checkoutOpen = isPaymentsConfigured();
  return (
    <ViewerProvider viewer={clientViewer}>
      <AppShellFrame
        area={area}
        viewer={clientViewer}
        lockedPaths={lockedPaths}
        checkoutOpen={checkoutOpen}
        defaultSidebarOpen={sidebarState !== "false"}
        banners={
          <>
            <EmailVerificationBanner viewer={clientViewer} />
            {area === "admin" ? null : <MembershipBanner viewer={clientViewer} checkoutOpen={checkoutOpen} />}
            <AnnouncementBanner viewer={clientViewer} />
          </>
        }
      >
        {children}
      </AppShellFrame>
    </ViewerProvider>
  );
}
