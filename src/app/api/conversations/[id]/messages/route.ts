import { NextResponse, type NextRequest } from "next/server";
import { routeErrorResponse } from "@/server/actions/_lib/route";
import { requireApiViewer } from "@/server/auth/viewer";
import { listMessages } from "@/server/services/messaging/read";

/**
 * GET /api/conversations/<id>/messages (docs/ARCHITECTURE.md §8, §20).
 *
 * - No query: the newest page, oldest first, with `nextCursor`.
 * - `?before=<cursor>`: the page of older messages.
 * - `?after=<ISO time>`: messages created after that time (the open thread
 *   polls this every 5 seconds), with `hasNewer` when there were more than
 *   `limit` (at most 50).
 *
 * Participants only (404 otherwise); membership is required (§18). During a
 * support view only a Super Admin gets message content (403 otherwise) and
 * the opening is audited.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const viewer = await requireApiViewer({ roles: ["CLIENT", "FREELANCER"] });
    const { id } = await context.params;
    const search = request.nextUrl.searchParams;
    const limit = Number.parseInt(search.get("limit") ?? "", 10);
    const page = await listMessages(viewer, id, {
      before: search.get("before") ?? undefined,
      after: search.get("after") ?? undefined,
      limit: Number.isFinite(limit) ? limit : undefined,
    });
    return NextResponse.json(page, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return routeErrorResponse("messaging.messages_failed", error);
  }
}
