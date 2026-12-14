import "server-only";
import type { Route } from "next";
import { unstable_rethrow } from "next/navigation";
import type { Viewer } from "@/server/auth/viewer";
import { logger } from "@/server/logger";
import { getNotificationSummary } from "@/server/notifications";
import type { DashboardSection, NotificationsPreviewDTO } from "./types";

/**
 * Loads one dashboard section. A failure is logged and reported as
 * `{ ok: false }`, so the rest of the dashboard still renders (Next.js
 * control flow such as redirects is passed through untouched).
 */
export async function loadSection<T>(section: string, load: () => Promise<T>): Promise<DashboardSection<T>> {
  try {
    return { ok: true, data: await load() };
  } catch (error) {
    unstable_rethrow(error);
    logger.error("dashboards.section_failed", { section, error });
    return { ok: false };
  }
}

/** Same-site paths only ("/client/contracts/abc"); anything else is dropped. */
export function sameSitePath(link: string | null | undefined): Route | null {
  if (!link) return null;
  const value = link.trim();
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return null;
  }
  return value as Route;
}

/** The latest notifications (no side effects: nothing is marked read). */
export async function loadNotificationsPreview(viewer: Viewer): Promise<NotificationsPreviewDTO> {
  const summary = await getNotificationSummary(viewer);
  return {
    unreadCount: summary.unreadCount,
    latest: summary.latest.map((notification) => ({
      id: notification.id,
      type: notification.type,
      title: notification.title,
      body: notification.body,
      href: sameSitePath(notification.link),
      unread: notification.readAt === null,
      createdAt: notification.createdAt,
    })),
  };
}
