"use client";

import type * as React from "react";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/layout/app-sidebar";
import type { ClientViewer } from "@/components/layout/client-viewer";
import type { AppArea } from "@/components/layout/nav";
import type { NotificationSummaryView } from "@/components/layout/notification-bell";
import { TopBar } from "@/components/layout/top-bar";
import { cn } from "@/lib/utils";

const CONTENT_CLASS = "mx-auto w-full max-w-7xl flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8";

export interface AppShellFrameProps {
  area: AppArea;
  viewer: ClientViewer;
  /** Member-only nav paths the viewer cannot open yet (from `lockedNavPaths`, §18). */
  lockedPaths?: readonly string[];
  /** New checkouts can start (`isPaymentsConfigured()`, §21); the sidebar's membership card adapts. Defaults to false. */
  checkoutOpen?: boolean;
  defaultSidebarOpen?: boolean;
  /** Banners rendered under the top bar (email verification, announcements). */
  banners?: React.ReactNode;
  /** Style guide: render inside a bounded box instead of owning the viewport. */
  bounded?: boolean;
  /** Style guide: sample notifications; turns off polling and live session actions. */
  sampleNotifications?: NotificationSummaryView;
  /** Style guide: path to highlight in the sidebar instead of the current one. */
  activePath?: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * Client half of the app shell. The frame fills the viewport below the global
 * banners; only the content column scrolls, so the sidebar and the sticky top
 * bar stay in place. Page content sits in a max-width container: pages render
 * a PageHeader and their sections directly, without another Container.
 */
export function AppShellFrame({
  area,
  viewer,
  lockedPaths = [],
  checkoutOpen = false,
  defaultSidebarOpen = true,
  banners,
  bounded = false,
  sampleNotifications,
  activePath,
  className,
  children,
}: AppShellFrameProps) {
  return (
    <SidebarProvider
      defaultOpen={defaultSidebarOpen}
      data-app-frame={bounded ? undefined : ""}
      data-area={area}
      className={cn("relative min-h-0 flex-1", bounded && "h-[40rem] flex-none overflow-hidden rounded-lg border shadow-sm", className)}
    >
      <AppSidebar area={area} viewer={viewer} lockedPaths={lockedPaths} activePath={activePath} checkoutOpen={checkoutOpen} />
      {/* `relative` keeps visually hidden controls (sr-only, absolutely positioned) inside this scroller: otherwise focusing one scrolls the overflow-hidden body and shifts the whole frame. */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        <TopBar area={area} viewer={viewer} lockedPaths={lockedPaths} sampleNotifications={sampleNotifications} />
        {banners}
        {bounded ? (
          <div className={CONTENT_CLASS}>{children}</div>
        ) : (
          <main id="main-content" tabIndex={-1} className={CONTENT_CLASS}>
            {children}
          </main>
        )}
      </div>
    </SidebarProvider>
  );
}
