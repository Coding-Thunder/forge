import "server-only";
import type { Route } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { CONVERSATION_PAGE_SIZE, CONVERSATION_SEARCH_MAX } from "@/lib/validation/messages";
import type { Viewer } from "@/server/auth/viewer";
import { isObjectIdString } from "@/server/db/dto";
import { NotFoundError } from "@/server/errors";
import { SUPPORT_CONTENT_NOTICE } from "@/server/services/messaging/access";
import type { MessagesPath } from "@/server/services/messaging/paths";
import { getConversation, listConversations, listMessages } from "@/server/services/messaging/read";
import { MessagesWorkspace, type SelectedConversation } from "./messages-workspace";

type SearchParams = Record<string, string | string[] | undefined>;

const EMPTY_ACTION: Record<MessagesPath, { label: string; href: Route; description: string }> = {
  "/dashboard/messages": {
    label: "Browse jobs",
    href: "/jobs",
    description: "Conversations start when you apply to a job, a client invites you, or a client messages you from your profile.",
  },
  "/client/messages": {
    label: "Find freelancers",
    href: "/freelancers",
    description: "Message a freelancer from their profile, or talk to applicants about their proposals.",
  },
};

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function loadSelected(viewer: Viewer, conversationId: string): Promise<SelectedConversation> {
  if (!isObjectIdString(conversationId)) return { status: "missing", id: conversationId };
  try {
    const conversation = await getConversation(viewer, conversationId);
    const page = conversation.contentVisible ? await listMessages(viewer, conversationId) : null;
    return { status: "found", conversation, page };
  } catch (error) {
    if (error instanceof NotFoundError) return { status: "missing", id: conversationId };
    throw error;
  }
}

/**
 * The messages page body shared by /dashboard/messages and /client/messages
 * (docs/ARCHITECTURE.md §24): the first page of conversations and, with
 * `?c=<id>`, the open conversation with its latest messages. Reads never
 * mark anything read; the thread does that from the browser while visible.
 */
export async function MessagesScreen({ viewer, basePath, searchParams }: { viewer: Viewer; basePath: MessagesPath; searchParams: SearchParams }) {
  const q = (firstValue(searchParams.q) ?? "").trim().slice(0, CONVERSATION_SEARCH_MAX);
  const conversationId = firstValue(searchParams.c) ?? null;
  const [list, selected] = await Promise.all([
    listConversations(viewer, { page: 1, pageSize: CONVERSATION_PAGE_SIZE, q }),
    conversationId ? loadSelected(viewer, conversationId) : Promise.resolve(null),
  ]);
  const support = viewer.supportView;

  return (
    <>
      <PageHeader
        title="Messages"
        description={
          <span className="max-sm:sr-only">
            {support
              ? support.canViewMessages
                ? `Read-only view of ${viewer.fullName}'s conversations. Each conversation you open is recorded in the audit log.`
                : `Conversation list of ${viewer.fullName}. Message content needs Super Admin access.`
              : basePath === "/dashboard/messages"
                ? "Talk to clients about invitations, proposals and projects."
                : "Talk to freelancers about jobs, proposals and contracts."}
          </span>
        }
      />
      <MessagesWorkspace
        basePath={basePath}
        viewerId={viewer.id}
        viewerRole={viewer.role}
        q={q}
        list={list}
        selected={selected}
        canAttach={!viewer.isDemo && !support}
        contentNotice={SUPPORT_CONTENT_NOTICE}
        emptyAction={EMPTY_ACTION[basePath]}
      />
    </>
  );
}
