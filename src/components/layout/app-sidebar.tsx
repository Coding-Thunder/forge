"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { GemIcon, LockIcon, StoreIcon } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { LogoMark, Wordmark } from "@/components/brand/logo";
import type { ClientMembership, ClientViewer } from "@/components/layout/client-viewer";
import { AREA_NAV, PATHS, isNavItemActive, membershipHref, toRoute, type AppArea } from "@/components/layout/nav";
import { SUBSCRIPTION_PLAN_LABELS } from "@/lib/domain/enums";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const ACTIVE_INDICATOR =
  "relative data-active:font-medium data-active:before:absolute data-active:before:inset-y-1.5 data-active:before:left-0 data-active:before:w-[3px] data-active:before:rounded-r-full data-active:before:bg-primary";

interface MembershipSummary {
  title: string;
  detail: string;
  action: string;
  /** Highlighted (ember) when the viewer can use the marketplace. */
  active: boolean;
  /** Where `action` leads: the area's membership page or /membership. */
  target: "manage" | "join";
}

function membershipSummary(membership: ClientMembership, area: "freelancer" | "client"): MembershipSummary {
  const periodEnd = membership.periodEnd ? formatDate(membership.periodEnd) : null;
  const what = area === "freelancer" ? "find work and send proposals" : "post jobs and hire";
  switch (membership.status) {
    case "ACTIVE":
      return {
        title: membership.plan ? SUBSCRIPTION_PLAN_LABELS[membership.plan] : "FORGE membership",
        detail: periodEnd
          ? membership.cancelAtPeriodEnd
            ? `Cancelled. Access until ${periodEnd}.`
            : membership.renewalDueSoon
              ? `Ends ${periodEnd}. Renew to keep access; nothing is charged automatically.`
              : `Active until ${periodEnd}.`
          : "Active.",
        action: membership.renewalDueSoon && !membership.cancelAtPeriodEnd ? "Renew membership" : "Manage membership",
        active: true,
        target: "manage",
      };
    case "DEMO":
      return {
        title: "Demo account",
        detail: "Works with demo data only. No payments are taken.",
        action: "About membership",
        active: true,
        target: "join",
      };
    case "PENDING":
      return {
        title: "Payment pending",
        detail: "We are confirming your payment with Razorpay.",
        action: "Check status",
        active: false,
        target: "join",
      };
    case "FAILED":
      return {
        title: "Payment failed",
        detail: "Your last payment did not go through. No money was taken for it.",
        action: "Try again",
        active: false,
        target: "join",
      };
    case "EXPIRED":
      return {
        title: "Membership ended",
        detail: periodEnd ? `Ended ${periodEnd}. Renew to ${what} again.` : `Renew to ${what} again.`,
        action: "Renew membership",
        active: false,
        target: "join",
      };
    case "STAFF":
      return {
        title: "Staff account",
        detail: "Staff accounts do not need a membership.",
        action: "About membership",
        active: true,
        target: "join",
      };
    case "NONE":
      return {
        title: "No membership yet",
        detail: `Members can ${what}. Monthly and annual plans, no automatic charges.`,
        action: "Become a member",
        active: false,
        target: "join",
      };
  }
}

function MembershipFooter({ area, viewer }: { area: AppArea; viewer: ClientViewer }) {
  const { setOpenMobile } = useSidebar();
  if (area === "admin") {
    return (
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton asChild tooltip="View marketplace">
            <Link href={toRoute(PATHS.home)} onClick={() => setOpenMobile(false)}>
              <StoreIcon aria-hidden />
              <span>View marketplace</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    );
  }
  const summary = membershipSummary(viewer.membership, area);
  const manageHref = toRoute(area === "freelancer" ? PATHS.freelancer.subscription : PATHS.client.payments);
  const href = summary.target === "manage" ? manageHref : toRoute(PATHS.membership);
  return (
    <>
      <div className="rounded-lg border bg-card p-3 shadow-2xs group-data-[collapsible=icon]:hidden">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "flex size-6 shrink-0 items-center justify-center rounded-md",
              summary.active ? "bg-primary-soft text-primary-strong" : "bg-muted text-muted-foreground",
            )}
          >
            <GemIcon className="size-3.5" aria-hidden />
          </span>
          <span className="min-w-0 truncate type-label">{summary.title}</span>
        </div>
        <p className="mt-1.5 type-caption text-muted-foreground">{summary.detail}</p>
        <Link
          href={href}
          onClick={() => setOpenMobile(false)}
          className="mt-2 inline-flex type-caption font-medium text-primary-strong hover:underline"
        >
          {summary.action}
        </Link>
      </div>
      <SidebarMenu className="hidden group-data-[collapsible=icon]:flex">
        <SidebarMenuItem>
          <SidebarMenuButton asChild tooltip={`${summary.title}: ${summary.action}`}>
            <Link href={href}>
              <GemIcon aria-hidden />
              <span>{summary.action}</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </>
  );
}

export interface AppSidebarProps {
  area: AppArea;
  viewer: ClientViewer;
  /** Member-only paths the viewer cannot open yet (§18): shown with a lock, leading to /membership. */
  lockedPaths?: readonly string[];
  /** Overrides the current path for highlighting (style guide previews). */
  activePath?: string;
}

/**
 * Area navigation: logo, primary action, grouped links, membership summary.
 * Collapses to icons; a sheet on mobile.
 */
export function AppSidebar({ area, viewer, lockedPaths = [], activePath }: AppSidebarProps) {
  const currentPath = usePathname();
  const pathname = activePath ?? currentPath;
  const { setOpenMobile } = useSidebar();
  const config = AREA_NAV[area];
  const PrimaryIcon = config.primaryAction?.icon;
  const locked = new Set(lockedPaths);
  const linkFor = (href: string) => (locked.has(href) ? membershipHref(href) : toRoute(href));

  return (
    <Sidebar collapsible="icon" className="md:absolute md:h-auto">
      <SidebarHeader className="h-14 justify-center border-b border-sidebar-border px-3 group-data-[collapsible=icon]:px-2">
        <Link
          href={config.home}
          onClick={() => setOpenMobile(false)}
          className="flex min-w-0 items-center gap-2.5 rounded-md group-data-[collapsible=icon]:justify-center"
          aria-label={`FORGE ${config.label} home`}
        >
          <LogoMark size={24} />
          <span className="flex min-w-0 items-baseline gap-2 group-data-[collapsible=icon]:hidden">
            <Wordmark height={12} />
            <span className="truncate type-caption text-muted-foreground">{config.label}</span>
          </span>
        </Link>
      </SidebarHeader>
      <SidebarContent className="gap-0 py-1">
        {config.primaryAction && PrimaryIcon ? (
          <SidebarGroup className="pb-1">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  tooltip={config.primaryAction.title}
                  className="justify-center bg-primary font-medium text-primary-foreground shadow-xs hover:bg-primary-hover hover:text-primary-foreground active:bg-primary-hover active:text-primary-foreground"
                >
                  <Link href={linkFor(String(config.primaryAction.href))} onClick={() => setOpenMobile(false)}>
                    <PrimaryIcon aria-hidden />
                    <span>
                      {config.primaryAction.title}
                      {locked.has(String(config.primaryAction.href)) ? <span className="sr-only"> (members only)</span> : null}
                    </span>
                    {locked.has(String(config.primaryAction.href)) ? (
                      <LockIcon className="ml-auto group-data-[collapsible=icon]:hidden" aria-hidden />
                    ) : null}
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
        ) : null}
        {config.groups.map((group, index) => (
          <SidebarGroup key={group.label ?? `group-${index}`} className="py-1">
            {group.label ? <SidebarGroupLabel className="h-7 type-overline text-muted-foreground">{group.label}</SidebarGroupLabel> : null}
            <SidebarGroupContent>
              <SidebarMenu className="gap-px">
                {group.items.map((item) => {
                  const active = isNavItemActive(item, pathname);
                  const isLocked = locked.has(String(item.href));
                  return (
                    <SidebarMenuItem key={String(item.href)}>
                      <SidebarMenuButton
                        asChild
                        isActive={active}
                        tooltip={isLocked ? `${item.title} (members only)` : item.title}
                        className={ACTIVE_INDICATOR}
                      >
                        <Link href={linkFor(String(item.href))} aria-current={active ? "page" : undefined} onClick={() => setOpenMobile(false)}>
                          <item.icon aria-hidden />
                          <span>
                            {item.title}
                            {isLocked ? <span className="sr-only"> (members only)</span> : null}
                          </span>
                          {isLocked ? <LockIcon className="ml-auto text-muted-foreground group-data-[collapsible=icon]:hidden" aria-hidden /> : null}
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border">
        <MembershipFooter area={area} viewer={viewer} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
