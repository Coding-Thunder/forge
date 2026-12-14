"use client";

import Link from "next/link";
import { EyeOffIcon, LayoutDashboardIcon, LockIcon, LogOutIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StatusBadge } from "@/components/shared/status-badge";
import { UserAvatar } from "@/components/shared/user-avatar";
import type { ClientViewer } from "@/components/layout/client-viewer";
import { dashboardHrefFor, membershipHref, userMenuLinks } from "@/components/layout/nav";
import { useEndSupportView, useSignOut } from "@/components/layout/session-actions";
import { ROLE_LABELS } from "@/lib/domain/enums";

export interface UserMenuProps {
  viewer: ClientViewer;
  /** Add a "Dashboard" entry (public pages). */
  showDashboardLink?: boolean;
  /** Static preview (style guide): the menu opens but sign out is disabled. */
  preview?: boolean;
  /**
   * Member-only paths the viewer cannot open yet (from `lockedNavPaths`, §18):
   * those links show a lock and lead to /membership?next=<path>.
   */
  lockedPaths?: readonly string[];
}

/** Avatar button with account links and sign out (or "End support view" during a support view). */
export function UserMenu({ viewer, showDashboardLink = false, preview = false, lockedPaths = [] }: UserMenuProps) {
  const { signOut, isPending: signingOut } = useSignOut();
  const { endSupportView, isPending: ending } = useEndSupportView();
  const locked = new Set(lockedPaths);
  const links = userMenuLinks(viewer).map((link) => {
    const isLocked = locked.has(String(link.href));
    return { ...link, locked: isLocked, href: isLocked ? membershipHref(String(link.href)) : link.href };
  });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label={`Account menu for ${viewer.fullName}`}>
          <UserAvatar name={viewer.fullName} src={viewer.avatarUrl} seed={viewer.id} size="md" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="w-64">
        <DropdownMenuLabel className="flex items-center gap-2.5 px-2 py-2 font-normal">
          <UserAvatar name={viewer.fullName} src={viewer.avatarUrl} seed={viewer.id} size="lg" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium text-foreground">{viewer.fullName}</span>
            <span className="block truncate type-caption text-muted-foreground">{viewer.email}</span>
            <span className="mt-1 flex flex-wrap items-center gap-1">
              {viewer.role ? (
                <Badge variant="muted" className="h-4.5 px-1.5 text-[0.6875rem]">
                  {ROLE_LABELS[viewer.role]}
                </Badge>
              ) : null}
              {viewer.role === "CLIENT" || viewer.role === "FREELANCER" ? (
                <StatusBadge kind="membership" status={viewer.membership.status} className="h-4.5 px-1.5 text-[0.6875rem]" />
              ) : null}
            </span>
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {showDashboardLink && viewer.onboardingComplete ? (
            <DropdownMenuItem asChild>
              <Link href={dashboardHrefFor(viewer)}>
                <LayoutDashboardIcon aria-hidden />
                Dashboard
              </Link>
            </DropdownMenuItem>
          ) : null}
          {links.map((link) => (
            <DropdownMenuItem key={link.title} asChild>
              <Link href={link.href}>
                <link.icon aria-hidden />
                <span className="flex-1">{link.title}</span>
                {link.locked ? (
                  <>
                    <LockIcon className="text-muted-foreground" aria-hidden />
                    <span className="sr-only">(members only)</span>
                  </>
                ) : null}
              </Link>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {viewer.supportView ? (
          <DropdownMenuItem
            disabled={ending || preview}
            onSelect={(event) => {
              event.preventDefault();
              endSupportView();
            }}
          >
            <EyeOffIcon aria-hidden />
            End support view
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            disabled={signingOut || preview}
            onSelect={(event) => {
              event.preventDefault();
              signOut();
            }}
          >
            <LogOutIcon aria-hidden />
            Sign out
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
