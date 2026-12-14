import Link from "next/link";
import type { Route } from "next";
import { BellIcon } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { RelativeTime } from "@/components/shared/relative-time";
import { Section } from "@/components/shared/section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { DashboardSection, NotificationPreviewDTO, NotificationsPreviewDTO } from "@/server/services/dashboards/types";
import { SectionError } from "./section-error";

export interface NotificationsPreviewProps {
  section: DashboardSection<NotificationsPreviewDTO>;
  /** The area's notifications page. */
  viewAllHref: Route;
}

function NotificationBody({ notification }: { notification: NotificationPreviewDTO }) {
  return (
    <span className="flex items-start gap-2">
      <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", notification.unread && "bg-primary")} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className={cn("block break-words text-foreground", notification.unread && "font-medium")}>
          {notification.title}
          {notification.unread ? <span className="sr-only"> (unread)</span> : null}
        </span>
        <span className="mt-0.5 line-clamp-2 block break-words text-muted-foreground">{notification.body}</span>
        <RelativeTime date={notification.createdAt} className="type-caption mt-1 block text-muted-foreground" />
      </span>
    </span>
  );
}

/** The five latest notifications (reading them here marks nothing as read). */
export function NotificationsPreview({ section, viewAllHref }: NotificationsPreviewProps) {
  const unread = section.ok ? section.data.unreadCount : 0;
  return (
    <Section
      variant="card"
      flush
      title="Notifications"
      actions={
        <>
          {unread > 0 ? <Badge variant="ember">{formatNumber(unread)} unread</Badge> : null}
          <Button asChild variant="ghost" size="sm">
            <Link href={viewAllHref}>View all</Link>
          </Button>
        </>
      }
    >
      {!section.ok ? (
        <div className="p-4">
          <SectionError what="notifications" />
        </div>
      ) : section.data.latest.length === 0 ? (
        <EmptyState
          variant="plain"
          size="compact"
          icon={BellIcon}
          title="You have no notifications yet"
          description="Updates about your proposals, contracts, payments and membership will show up here."
        />
      ) : (
        <ul className="divide-y">
          {section.data.latest.map((notification) => (
            <li key={notification.id}>
              {notification.href ? (
                <Link href={notification.href} className="block px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2">
                  <NotificationBody notification={notification} />
                </Link>
              ) : (
                <div className="px-4 py-3">
                  <NotificationBody notification={notification} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
