"use client";

import { useTransition } from "react";
import type { Route } from "next";
import Link from "next/link";
import { CheckIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { useViewer } from "@/components/layout/viewer-provider";
import { RelativeTime } from "@/components/shared/relative-time";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { markNotificationsReadAction } from "@/server/actions/notifications";
import type { NotificationDTO } from "@/server/notifications";
import { NOTIFICATION_ICONS } from "./notification-icons";

export interface NotificationDayGroup {
  key: string;
  label: string;
  items: NotificationDTO[];
}

/** Only same-site paths are followed from a notification. */
function safeLink(link: string | null): Route | null {
  if (!link || !link.startsWith("/") || link.startsWith("//") || link.includes("\\")) return null;
  return link as Route;
}

function MarkReadButton({ notification }: { notification: NotificationDTO }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={`Mark "${notification.title}" as read`}
      title="Mark as read"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await markNotificationsReadAction({ ids: [notification.id] });
          handleActionResult(result, { success: false });
        })
      }
    >
      {pending ? <Spinner aria-hidden /> : <CheckIcon aria-hidden />}
    </Button>
  );
}

function NotificationRow({ notification, readOnly }: { notification: NotificationDTO; readOnly: boolean }) {
  const Icon = NOTIFICATION_ICONS[notification.type];
  const unread = notification.readAt === null;
  const href = safeLink(notification.link);
  const content = (
    <>
      <span
        className={cn(
          "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
          unread ? "bg-primary-soft text-primary-strong" : "bg-muted text-muted-foreground",
        )}
      >
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className={cn("block type-label break-words text-foreground", unread && "font-semibold")}>
          {unread ? <span className="sr-only">Unread: </span> : null}
          {notification.title}
        </span>
        {notification.body ? (
          <span className="line-clamp-2 block text-sm break-words text-muted-foreground [overflow-wrap:anywhere]">{notification.body}</span>
        ) : null}
        <RelativeTime date={notification.createdAt} className="block type-caption text-muted-foreground" />
      </span>
    </>
  );

  return (
    <li className={cn("flex items-start gap-2 px-3 py-3 sm:px-4", unread && "bg-primary-soft/25")}>
      {href ? (
        <Link
          href={href}
          className="-m-1.5 flex min-w-0 flex-1 items-start gap-3 rounded-md p-1.5 outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50"
          onClick={() => {
            // Opening an unread notification marks it read (never in a support view).
            if (unread && !readOnly) void markNotificationsReadAction({ ids: [notification.id] });
          }}
        >
          {content}
        </Link>
      ) : (
        <div className="flex min-w-0 flex-1 items-start gap-3">{content}</div>
      )}
      <div className="flex shrink-0 items-center gap-1">
        {unread ? <span className="size-2 rounded-full bg-primary" aria-hidden /> : null}
        {unread && !readOnly ? <MarkReadButton notification={notification} /> : null}
      </div>
    </li>
  );
}

/** Notifications grouped by day, each linking to what it is about, with "Mark as read" for unread ones. */
export function NotificationList({ groups }: { groups: NotificationDayGroup[] }) {
  const { readOnly } = useViewer();
  return (
    <div className="space-y-5">
      {groups.map((group) => (
        <section key={group.key} aria-labelledby={`notifications-${group.key}`} className="space-y-2">
          <h2 id={`notifications-${group.key}`} className="type-overline text-muted-foreground">
            {group.label}
          </h2>
          <ul className="divide-y overflow-hidden rounded-lg border bg-card">
            {group.items.map((notification) => (
              <NotificationRow key={notification.id} notification={notification} readOnly={readOnly} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
