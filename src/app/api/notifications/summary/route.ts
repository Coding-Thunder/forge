import { NextResponse } from "next/server";
import { routeErrorResponse } from "@/server/actions/_lib/route";
import { requireApiViewer } from "@/server/auth/viewer";
import { getNotificationSummary } from "@/server/notifications";

/**
 * GET /api/notifications/summary: unread count plus the latest
 * notifications for the bell (docs/ARCHITECTURE.md §19). Polled every 30
 * seconds; reading never marks anything read. During a support view it shows
 * the viewed user's notifications.
 */
export async function GET(): Promise<Response> {
  try {
    // Membership exempt (§18): the bell works on every page, including onboarding.
    const viewer = await requireApiViewer({ allowIncompleteOnboarding: true, membership: "exempt" });
    const summary = await getNotificationSummary(viewer);
    return NextResponse.json(summary, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return routeErrorResponse("notifications.summary_failed", error);
  }
}
