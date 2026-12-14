import { NextResponse, type NextRequest } from "next/server";
import { parsePageParams } from "@/lib/pagination";
import { CONVERSATION_PAGE_SIZE } from "@/lib/validation/messages";
import { routeErrorResponse } from "@/server/actions/_lib/route";
import { requireApiViewer } from "@/server/auth/viewer";
import { listConversations } from "@/server/services/messaging/read";

/**
 * GET /api/conversations?page=&q= (docs/ARCHITECTURE.md §8, §20): the
 * signed-in member's conversations with previews, unread counts and the
 * unread total. Polled every few seconds by the messages page. Membership is
 * required (§18). During a support view it lists the viewed member's
 * conversations; previews are hidden unless the admin is a Super Admin.
 */
export async function GET(request: NextRequest): Promise<Response> {
  try {
    const viewer = await requireApiViewer({ roles: ["CLIENT", "FREELANCER"] });
    const search = request.nextUrl.searchParams;
    const params = parsePageParams(search, { pageSize: CONVERSATION_PAGE_SIZE });
    const list = await listConversations(viewer, { ...params, q: search.get("q") ?? undefined });
    return NextResponse.json(list, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return routeErrorResponse("messaging.conversations_failed", error);
  }
}
