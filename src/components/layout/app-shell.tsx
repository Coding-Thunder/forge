import type * as React from "react";
import { cookies } from "next/headers";
import { AnnouncementBanner } from "@/components/layout/announcement-banner";
import { AppShellFrame } from "@/components/layout/app-shell-frame";
import { toClientViewer, type ClientViewer } from "@/components/layout/client-viewer";
import { EmailVerificationBanner } from "@/components/layout/email-verification-banner";
import { AREA_NAV, navPathsOf, type AppArea } from "@/components/layout/nav";
import { lockedNavPaths } from "@/components/layout/nav-locks";
import { ViewerProvider } from "@/components/layout/viewer-provider";

/** Cookie written by the shadcn sidebar when it is toggled. */
const SIDEBAR_COOKIE = "sidebar_state";

/**
 * Freelancer, client and admin shell (server half). The area layout has
 * already called requireRole(); this renders the sidebar, top bar, banners
 * and provides `useViewer()` to client components. Member-only nav links are
 * locked for viewers without membership access (§18).
 */
export async function AppShell({ area, viewer, children }: { area: AppArea; viewer: ClientViewer; children: React.ReactNode }) {
  const sidebarState = (await cookies()).get(SIDEBAR_COOKIE)?.value;
  const clientViewer = toClientViewer(viewer);
  const lockedPaths = lockedNavPaths(clientViewer, navPathsOf(AREA_NAV[area]));
  return (
    <ViewerProvider viewer={clientViewer}>
      <AppShellFrame
        area={area}
        viewer={clientViewer}
        lockedPaths={lockedPaths}
        defaultSidebarOpen={sidebarState !== "false"}
        banners={
          <>
            <EmailVerificationBanner viewer={clientViewer} />
            <AnnouncementBanner viewer={clientViewer} />
          </>
        }
      >
        {children}
      </AppShellFrame>
    </ViewerProvider>
  );
}
