import { NextResponse } from "next/server";
import { routeErrorResponse } from "@/server/actions/_lib/route";
import { requireApiViewer } from "@/server/auth/viewer";
import { getNotificationSummary } from "@/server/notifications";
import { getUnreadTotal } from "@/server/services/messaging/read";

/**
 * GET /api/notifications/summary: unread count plus the latest
 * notifications for the bell (docs/ARCHITECTURE.md §19), and the unread
 * message total for the top bar's messages link (the same total /messages
 * shows). Polled every 30 seconds; reading never marks anything read. During
 * a support view it shows the viewed user's notifications and messages.
 */
export async function GET(): Promise<Response> {
  try {
    // Membership exempt (§18): the bell works on every page, including onboarding.
    const viewer = await requireApiViewer({ allowIncompleteOnboarding: true, membership: "exempt" });
    // Messages are member-only (§18): without membership access the count is 0, like the locked link.
    const [summary, unreadMessages] = await Promise.all([
      getNotificationSummary(viewer),
      viewer.membership.hasAccess ? getUnreadTotal(viewer) : Promise.resolve(0),
    ]);
    return NextResponse.json({ ...summary, unreadMessages }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return routeErrorResponse("notifications.summary_failed", error);
  }
}
