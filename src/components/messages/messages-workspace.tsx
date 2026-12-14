"use client";

import { useState } from "react";
import type { Route } from "next";
import Link from "next/link";
import { MessageSquareDashedIcon, SearchXIcon } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import type { Role } from "@/lib/domain/enums";
import { cn } from "@/lib/utils";
import { MESSAGES_POLL_INTERVAL_MS } from "@/lib/validation/messages";
import type {
  ConversationDetailDTO,
  ConversationListDTO,
  ConversationListItemDTO,
  MessagePageDTO,
} from "@/server/services/messaging/types";
import { ConversationList } from "./conversation-list";
import { ConversationThread } from "./conversation-thread";
import { fetchConversations, isTerminalFailure } from "./messages-api";
import { usePolling } from "./use-polling";

export type SelectedConversation =
  | { status: "found"; conversation: ConversationDetailDTO; page: MessagePageDTO | null }
  | { status: "missing"; id: string };

export interface MessagesWorkspaceProps {
  basePath: "/dashboard/messages" | "/client/messages";
  viewerId: string;
  viewerRole: Role | null;
  q: string;
  /** First page of conversations for `q`, rendered on the server. */
  list: ConversationListDTO;
  selected: SelectedConversation | null;
  /** False for demo accounts, which cannot upload files. */
  canAttach: boolean;
  /** Notice shown when message content is hidden in a support view. */
  contentNotice: string;
  emptyAction: { label: string; href: Route; description: string };
}

function withUnreadCleared(items: ConversationListItemDTO[], conversationId: string): ConversationListItemDTO[] {
  return items.map((item) => (item.id === conversationId && item.unreadCount > 0 ? { ...item, unreadCount: 0 } : item));
}

/**
 * Two-pane messages layout (one pane at a time below 768 px): conversations
 * on the left, the open conversation (`?c=<id>`) on the right. The list polls
 * every 5 seconds while the tab is visible; the thread polls on its own.
 */
export function MessagesWorkspace({
  basePath,
  viewerId,
  viewerRole,
  q,
  list,
  selected,
  canAttach,
  contentNotice,
  emptyAction,
}: MessagesWorkspaceProps) {
  const [sourceList, setSourceList] = useState(list);
  const [firstPage, setFirstPage] = useState(list);
  const [more, setMore] = useState<ConversationListItemDTO[]>([]);
  const [pagesLoaded, setPagesLoaded] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [listStopped, setListStopped] = useState(false);
  const [now, setNow] = useState<number | null>(null);

  // A new server render (another conversation opened, a new search) brings a fresh first page.
  if (list !== sourceList) {
    setSourceList(list);
    setFirstPage(list);
    setMore([]);
    setPagesLoaded(1);
    setListStopped(false);
  }

  async function refreshList(signal?: AbortSignal) {
    const result = await fetchConversations({ page: 1, q }, signal);
    setNow(Date.now());
    if (result.ok) setFirstPage(result.data);
    else if (isTerminalFailure(result)) setListStopped(true);
  }

  usePolling(refreshList, MESSAGES_POLL_INTERVAL_MS, !listStopped);

  async function loadMore() {
    if (loadingMore) return;
    setLoadingMore(true);
    const result = await fetchConversations({ page: pagesLoaded + 1, q });
    setLoadingMore(false);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    setMore((current) => [...current, ...result.data.items]);
    setPagesLoaded((count) => count + 1);
  }

  function markReadLocally(conversationId: string) {
    setFirstPage((current) => {
      const cleared = current.items.find((item) => item.id === conversationId)?.unreadCount ?? 0;
      return {
        ...current,
        unreadTotal: Math.max(0, current.unreadTotal - cleared),
        items: withUnreadCleared(current.items, conversationId),
      };
    });
    setMore((current) => withUnreadCleared(current, conversationId));
  }

  const search = q ? `q=${encodeURIComponent(q)}` : "";
  const hrefFor = (conversationId: string) => `${basePath}?c=${conversationId}${search ? `&${search}` : ""}` as Route;
  const backHref = (search ? `${basePath}?${search}` : basePath) as Route;
  const onFirstPage = new Set(firstPage.items.map((item) => item.id));
  const items = [...firstPage.items, ...more.filter((item) => !onFirstPage.has(item.id))];
  const selectedId = selected?.status === "found" ? selected.conversation.id : (selected?.id ?? null);

  return (
    <div
      className={cn(
        "grid min-h-[26rem] grid-rows-[minmax(0,1fr)] overflow-hidden rounded-lg border bg-card",
        "h-[calc(100svh-10.5rem)] sm:h-[calc(100svh-11.5rem)] lg:h-[calc(100svh-12.5rem)]",
        "md:grid-cols-[minmax(15rem,20rem)_minmax(0,1fr)] xl:grid-cols-[22rem_minmax(0,1fr)]",
      )}
    >
      <aside aria-label="Conversations" className={cn("flex min-h-0 min-w-0 flex-col md:border-r", selectedId && "max-md:hidden")}>
        <ConversationList
          items={items}
          total={firstPage.total}
          unreadTotal={firstPage.unreadTotal}
          selectedId={selectedId}
          hrefFor={hrefFor}
          q={q}
          contentVisible={firstPage.contentVisible}
          hasMore={pagesLoaded < firstPage.totalPages}
          loadingMore={loadingMore}
          onLoadMore={() => void loadMore()}
          emptyAction={emptyAction}
          now={now}
        />
      </aside>

      <section aria-label="Conversation" className={cn("flex min-h-0 min-w-0 flex-col", !selectedId && "max-md:hidden")}>
        {selected?.status === "found" ? (
          <ConversationThread
            key={selected.conversation.id}
            viewerId={viewerId}
            viewerRole={viewerRole}
            conversation={selected.conversation}
            initialPage={selected.page}
            backHref={backHref}
            canAttach={canAttach}
            contentNotice={contentNotice}
            onRead={markReadLocally}
            onSent={() => void refreshList()}
          />
        ) : selected?.status === "missing" ? (
          <EmptyState
            variant="plain"
            icon={SearchXIcon}
            title="Conversation not found"
            description="It may have been removed, or the link is incomplete. Choose a conversation from the list."
            action={
              <Button asChild variant="outline" size="sm">
                <Link href={backHref} scroll={false}>
                  Back to conversations
                </Link>
              </Button>
            }
            className="h-full justify-center"
          />
        ) : (
          <EmptyState
            variant="plain"
            icon={MessageSquareDashedIcon}
            title={items.length > 0 ? "Choose a conversation" : "Your messages will appear here"}
            description={
              items.length > 0
                ? "Pick a conversation on the left to read it and reply."
                : emptyAction.description
            }
            className="h-full justify-center"
          />
        )}
      </section>
    </div>
  );
}
