"use client";

import Link from "next/link";
import Form from "next/form";
import { useSearchParams, usePathname } from "next/navigation";
import { MessagesSquareIcon, SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ClientViewer } from "@/components/layout/client-viewer";
import { CountBadge } from "@/components/layout/count-badge";
import { AREA_NAV, isNavItemActive, membershipHref, type AppArea } from "@/components/layout/nav";
import { NotificationBell, useNotificationSummary, type NotificationSummaryView } from "@/components/layout/notification-bell";
import { UserMenu } from "@/components/layout/user-menu";
import { cn } from "@/lib/utils";

export interface TopBarProps {
  area: AppArea;
  viewer: ClientViewer;
  /** Member-only nav paths the viewer cannot open yet (§18). */
  lockedPaths?: readonly string[];
  /** Style-guide sample notifications: no polling and no live session actions. */
  sampleNotifications?: NotificationSummaryView;
}

/** Sticky bar above app content: navigation toggle, global search, messages, notifications, account menu. */
export function TopBar({ area, viewer, lockedPaths = [], sampleNotifications }: TopBarProps) {
  const preview = sampleNotifications !== undefined;
  const config = AREA_NAV[area];
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchPath = String(config.search.action);
  const currentQuery = pathname === searchPath ? (searchParams.get("q") ?? "") : "";
  const messagesActive = config.messagesHref ? isNavItemActive({ href: config.messagesHref }, pathname) : false;
  const messagesLocked = config.messagesHref ? lockedPaths.includes(String(config.messagesHref)) : false;
  // One poll feeds both badges: the bell's unread notifications and the unread messages (members only).
  const summary = useNotificationSummary(!preview && Boolean(config.notificationsHref || config.messagesHref), sampleNotifications ?? null);
  const unreadMessages = messagesLocked ? 0 : (summary.summary?.unreadMessages ?? 0);
  const messagesLabel = messagesLocked
    ? "Messages (members only)"
    : unreadMessages > 0
      ? `Messages, ${unreadMessages} unread`
      : "Messages";

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-3 sm:px-4 lg:px-6" data-print-hidden>
      <SidebarTrigger className="-ml-1 text-muted-foreground hover:text-foreground" aria-label="Toggle navigation" />
      <Separator orientation="vertical" className="mr-1 hidden data-[orientation=vertical]:h-5 md:block" />
      <Form action={config.search.action} role="search" className="min-w-0 flex-1 md:max-w-md">
        <InputGroup className="bg-muted/60 shadow-none focus-within:bg-card">
          <InputGroupAddon>
            <SearchIcon aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            key={currentQuery}
            type="search"
            name="q"
            defaultValue={currentQuery}
            placeholder={config.search.placeholder}
            aria-label={config.search.label}
            autoComplete="off"
            enterKeyHint="search"
            maxLength={200}
            className="[&::-webkit-search-cancel-button]:appearance-none"
          />
        </InputGroup>
      </Form>
      <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
        {config.messagesHref ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button asChild variant="ghost" size="icon" className={cn("relative", messagesActive && "bg-muted text-foreground")}>
                <Link
                  href={messagesLocked ? membershipHref(String(config.messagesHref)) : config.messagesHref}
                  aria-label={messagesLabel}
                  aria-current={messagesActive ? "page" : undefined}
                >
                  <MessagesSquareIcon aria-hidden />
                  {unreadMessages > 0 ? <CountBadge count={unreadMessages} /> : null}
                </Link>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{messagesLabel}</TooltipContent>
          </Tooltip>
        ) : null}
        {config.notificationsHref ? <NotificationBell href={config.notificationsHref} state={summary} preview={preview} /> : null}
        <UserMenu viewer={viewer} preview={preview} lockedPaths={lockedPaths} />
      </div>
    </header>
  );
}
