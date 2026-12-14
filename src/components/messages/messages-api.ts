import type { Route } from "next";
import { z } from "zod";
import { CONVERSATION_CONTEXT_TYPES, MESSAGE_KINDS, ROLES } from "@/lib/domain/enums";
import type { ConversationListDTO, MessagePageDTO } from "@/server/services/messaging/types";

/**
 * Browser side of the messaging route handlers (`/api/conversations/**`).
 * Responses are checked against the DTO shapes before use; failures carry
 * the HTTP status and error code so the UI can stop polling when the
 * session, membership or conversation is gone.
 */

const routeSchema = z.custom<Route>((value) => typeof value === "string" && value.startsWith("/") && !value.startsWith("//"));

const participantSchema = z.object({
  id: z.string(),
  fullName: z.string(),
  subtitle: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  role: z.enum(ROLES).nullable(),
  profileHref: routeSchema.nullable(),
  active: z.boolean(),
});

const listItemSchema = z.object({
  id: z.string(),
  other: participantSchema,
  context: z.object({
    type: z.enum(CONVERSATION_CONTEXT_TYPES),
    label: z.string(),
    title: z.string().nullable(),
    href: routeSchema.nullable(),
  }),
  lastMessage: z
    .object({ preview: z.string().nullable(), fromViewer: z.boolean(), system: z.boolean(), at: z.string() })
    .nullable(),
  lastMessageAt: z.string(),
  unreadCount: z.number().int().nonnegative(),
});

const conversationListSchema = z.object({
  items: z.array(listItemSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
  totalPages: z.number().int(),
  unreadTotal: z.number().int().nonnegative(),
  contentVisible: z.boolean(),
}) satisfies z.ZodType<ConversationListDTO>;

const messageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  kind: z.enum(MESSAGE_KINDS),
  senderId: z.string().nullable(),
  body: z.string(),
  attachments: z.array(z.object({ file: z.string(), url: z.string(), name: z.string(), size: z.number(), mimeType: z.string() })),
  createdAt: z.string(),
  removed: z.boolean(),
});

const messagePageSchema = z.object({
  items: z.array(messageSchema),
  nextCursor: z.string().nullable(),
  hasNewer: z.boolean(),
  otherLastReadAt: z.string().nullable(),
}) satisfies z.ZodType<MessagePageDTO>;

const errorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; code: string; message: string };

/** Statuses after which polling stops: signed out, membership ended, no access, conversation gone. */
export function isTerminalFailure(result: { ok: false; status: number }): boolean {
  return result.status === 401 || result.status === 402 || result.status === 403 || result.status === 404;
}

async function getJson<T>(url: string, schema: z.ZodType<T>, signal?: AbortSignal): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", headers: { accept: "application/json" }, signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return { ok: false, status: 0, code: "NETWORK", message: "You appear to be offline. Messages will update when the connection is back." };
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (response.ok) {
    const parsed = schema.safeParse(body);
    if (parsed.success) return { ok: true, data: parsed.data };
    return { ok: false, status: response.status, code: "BAD_RESPONSE", message: "Messages could not be loaded. Reload the page." };
  }
  const failure = errorSchema.safeParse(body);
  return failure.success
    ? { ok: false, status: response.status, code: failure.data.error.code, message: failure.data.error.message }
    : { ok: false, status: response.status, code: "HTTP_ERROR", message: "Messages could not be loaded. Reload the page." };
}

export function fetchConversations(params: { page: number; q: string }, signal?: AbortSignal): Promise<ApiResult<ConversationListDTO>> {
  const search = new URLSearchParams({ page: String(params.page) });
  if (params.q) search.set("q", params.q);
  return getJson(`/api/conversations?${search.toString()}`, conversationListSchema, signal);
}

export function fetchMessages(
  conversationId: string,
  params: { before?: string; after?: string },
  signal?: AbortSignal,
): Promise<ApiResult<MessagePageDTO>> {
  const search = new URLSearchParams();
  if (params.before) search.set("before", params.before);
  if (params.after) search.set("after", params.after);
  const query = search.toString();
  return getJson(`/api/conversations/${encodeURIComponent(conversationId)}/messages${query ? `?${query}` : ""}`, messagePageSchema, signal);
}
