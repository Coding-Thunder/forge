"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { BellIcon, CheckCheckIcon } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { RelativeTime } from "@/components/shared/relative-time";
import { CountBadge } from "@/components/layout/count-badge";
import { useViewer } from "@/components/layout/viewer-provider";
import { markAllNotificationsReadAction, markNotificationsReadAction } from "@/server/actions/notifications";
import { cn } from "@/lib/utils";

const POLL_INTERVAL_MS = 30_000;
const SUMMARY_URL = "/api/notifications/summary";

const notificationSchema = z.object({
  id: z.string(),
  type: z.string(),
  title: z.string(),
  body: z.string(),
  link: z.string().nullable(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
  isDemo: z.boolean(),
});

const summarySchema = z.object({
  unreadCount: z.number().int().nonnegative(),
  latest: z.array(notificationSchema),
  /** Unread messages, the same total /messages shows; 0 without membership access (§18). */
  unreadMessages: z.number().int().nonnegative(),
});

export type NotificationSummaryView = z.infer<typeof summarySchema>;

/** Only same-site paths are followed from a notification. */
function safeLink(link: string | null): Route | null {
  if (!link || !link.startsWith("/") || link.startsWith("//")) return null;
  return link as Route;
}

/**
 * Polls /api/notifications/summary every 30 seconds while the tab is visible.
 * The top bar calls it once and shares the result between the bell and the
 * messages link, so both badges come from one request.
 */
export function useNotificationSummary(enabled: boolean, initial: NotificationSummaryView | null) {
  const [summary, setSummary] = useState<NotificationSummaryView | null>(initial);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(SUMMARY_URL, { cache: "no-store", headers: { accept: "application/json" }, signal });
      if (!response.ok) throw new Error(`Notification summary request failed with ${response.status}`);
      const parsed = summarySchema.safeParse(await response.json());
      if (!parsed.success) throw new Error("Notification summary has an unexpected shape");
      setSummary(parsed.data);
      setFailed(false);
    } catch (error) {
      if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let timer: number | null = null;

    const stop = () => {
      if (timer !== null) window.clearInterval(timer);
      timer = null;
    };
    const start = () => {
      stop();
      void load(controller.signal);
      timer = window.setInterval(() => void load(controller.signal), POLL_INTERVAL_MS);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") start();
      else stop();
    };

    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      stop();
      controller.abort();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled, load]);

  return { summary, failed, reload: load, setSummary };
}

export type NotificationSummaryState = ReturnType<typeof useNotificationSummary>;

export interface NotificationBellProps {
  /** "View all" destination: /dashboard/notifications or /client/notifications. */
  href: Route;
  /** The summary the top bar polls (`useNotificationSummary`), shared with the messages link. */
  state: NotificationSummaryState;
  /** Style-guide sample: polling and mark-as-read are off. */
  preview?: boolean;
}

/**
 * Unread count plus the latest notifications. Polls every 30 seconds while
 * the tab is visible. Opening it never marks anything read; "Mark all as
 * read" does (hidden during support view).
 */
export function NotificationBell({ href, state, preview = false }: NotificationBellProps) {
  const router = useRouter();
  const { readOnly: viewerReadOnly } = useViewer();
  const enabled = !preview;
  const readOnly = viewerReadOnly || !enabled;
  const { summary, failed, reload, setSummary } = state;
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const unread = summary?.unreadCount ?? 0;
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  const openItem = (item: NotificationSummaryView["latest"][number]) => {
    setOpen(false);
    if (item.readAt || readOnly) return;
    const readAt = new Date().toISOString();
    setSummary((current) =>
      current
        ? {
            ...current,
            unreadCount: Math.max(0, current.unreadCount - 1),
            latest: current.latest.map((entry) => (entry.id === item.id ? { ...entry, readAt } : entry)),
          }
        : current,
    );
    void markNotificationsReadAction({ ids: [item.id] }).then((result) => {
      if (!result.ok) void reload();
    });
  };

  const markAllRead = () =>
    startTransition(async () => {
      const result = await markAllNotificationsReadAction({});
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setSummary((current) =>
        current
          ? {
              ...current,
              unreadCount: 0,
              latest: current.latest.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })),
            }
          : current,
      );
      router.refresh();
    });

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next && enabled) void reload();
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={label}>
          <BellIcon aria-hidden />
          {unread > 0 ? <CountBadge count={unread} /> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-[min(22rem,calc(100vw-1.5rem))] gap-0 p-0">
        <div className="flex items-center justify-between gap-2 border-b px-3 py-2.5">
          <p className="type-title-4">Notifications</p>
          {unread > 0 && !readOnly ? (
            <Button type="button" variant="ghost" size="xs" onClick={markAllRead} disabled={isPending}>
              {isPending ? <Spinner data-icon="inline-start" aria-hidden /> : <CheckCheckIcon data-icon="inline-start" aria-hidden />}
              Mark all as read
            </Button>
          ) : null}
        </div>
        <div className="max-h-[22rem] overflow-y-auto">
          {failed && !summary ? (
            <p className="px-3 py-6 text-center text-muted-foreground">Notifications could not be loaded. They will refresh shortly.</p>
          ) : !summary ? (
            <div className="flex justify-center py-8">
              <Spinner className="text-muted-foreground" />
            </div>
          ) : summary.latest.length === 0 ? (
            <p className="px-3 py-8 text-center text-muted-foreground">You have no notifications yet.</p>
          ) : (
            <ul className="divide-y">
              {summary.latest.map((item) => {
                const target = safeLink(item.link);
                const content = (
                  <>
                    <span
                      aria-hidden
                      className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", item.readAt ? "bg-transparent" : "bg-primary")}
                    />
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="flex items-start justify-between gap-2">
                        <span className={cn("line-clamp-2", item.readAt ? "text-foreground/80" : "font-medium text-foreground")}>
                          {item.title}
                        </span>
                      </span>
                      {item.body ? <span className="line-clamp-2 block type-caption text-muted-foreground">{item.body}</span> : null}
                      <RelativeTime date={item.createdAt} className="block type-caption text-muted-foreground" />
                    </span>
                    <span className="sr-only">{item.readAt ? "Read" : "Unread"}</span>
                  </>
                );
                return (
                  <li key={item.id}>
                    {target ? (
                      <Link
                        href={target}
                        onClick={() => openItem(item)}
                        className="flex gap-2.5 px-3 py-2.5 transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
                      >
                        {content}
                      </Link>
                    ) : (
                      <div className="flex gap-2.5 px-3 py-2.5">{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="border-t p-1.5">
          <Button asChild variant="ghost" size="sm" className="w-full">
            <Link href={href} onClick={() => setOpen(false)}>
              View all notifications
            </Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
