"use client";

import type { Route } from "next";
import Link from "next/link";
import { InboxIcon, SearchXIcon } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { SearchInput } from "@/components/shared/search-input";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CONVERSATION_SEARCH_MAX } from "@/lib/validation/messages";
import type { ConversationListItemDTO } from "@/server/services/messaging/types";
import { compactTime } from "./thread-layout";

export interface ConversationListProps {
  items: ConversationListItemDTO[];
  total: number;
  unreadTotal: number;
  selectedId: string | null;
  /** Builds the link that opens a conversation (keeps the search). */
  hrefFor: (conversationId: string) => Route;
  q: string;
  /** Hides previews: support view without Super Admin access. */
  contentVisible: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  /** The next step when there are no conversations yet. */
  emptyAction: { label: string; href: Route; description: string };
  /** Current time for compact times; null before the first tick (falls back to the clock). */
  now: number | null;
}

function previewText(item: ConversationListItemDTO, contentVisible: boolean): string {
  const last = item.lastMessage;
  if (!last) return "No messages yet";
  if (!contentVisible || last.preview === null) return "Message content hidden in support view";
  if (last.system) return last.preview;
  return last.fromViewer ? `You: ${last.preview}` : last.preview;
}

function ConversationRow({
  item,
  selected,
  href,
  contentVisible,
  now,
}: {
  item: ConversationListItemDTO;
  selected: boolean;
  href: Route;
  contentVisible: boolean;
  now: number | null;
}) {
  const unread = item.unreadCount > 0;
  const at = item.lastMessage?.at ?? item.lastMessageAt;
  return (
    <li>
      <Link
        href={href}
        scroll={false}
        aria-current={selected ? "page" : undefined}
        className={cn(
          "flex gap-3 px-3 py-3 outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
          selected && "bg-muted",
        )}
      >
        <UserAvatar name={item.other.fullName} src={item.other.avatarUrl} seed={item.other.id} size="lg" className="shrink-0" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-baseline gap-2">
            <span className={cn("min-w-0 flex-1 truncate type-label text-foreground", unread && "font-semibold")}>{item.other.fullName}</span>
            <time
              dateTime={at}
              title={formatDateTime(at)}
              suppressHydrationWarning
              className={cn("shrink-0 type-caption", unread ? "text-primary-strong" : "text-muted-foreground")}
            >
              {now === null ? compactTime(at) : compactTime(at, now)}
            </time>
          </div>
          {item.context.type !== "DIRECT" ? (
            <div className="flex min-w-0 items-center gap-1.5">
              <Badge variant="muted" className="shrink-0">
                {item.context.label}
              </Badge>
              {item.context.title ? <span className="min-w-0 truncate type-caption text-muted-foreground">{item.context.title}</span> : null}
            </div>
          ) : null}
          <div className="flex items-center gap-2">
            <p
              className={cn(
                "min-w-0 flex-1 truncate type-caption",
                unread ? "text-foreground" : "text-muted-foreground",
                (item.lastMessage?.system || !contentVisible) && "italic",
              )}
            >
              {previewText(item, contentVisible)}
            </p>
            {unread ? (
              <Badge className="shrink-0 tabular-nums">
                {item.unreadCount > 99 ? "99+" : item.unreadCount}
                <span className="sr-only"> unread</span>
              </Badge>
            ) : null}
          </div>
        </div>
      </Link>
    </li>
  );
}

/** Left pane: search, then the viewer's conversations with unread badges, context chips and last-message previews. */
export function ConversationList({
  items,
  total,
  unreadTotal,
  selectedId,
  hrefFor,
  q,
  contentVisible,
  hasMore,
  loadingMore,
  onLoadMore,
  emptyAction,
  now,
}: ConversationListProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-3 border-b px-3 py-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="type-label text-foreground">Conversations</h2>
          {unreadTotal > 0 ? (
            <Badge variant="ember" className="tabular-nums">
              {unreadTotal > 99 ? "99+" : unreadTotal} unread
            </Badge>
          ) : null}
        </div>
        <SearchInput
          placeholder="Search by name or job"
          label="Search conversations"
          maxLength={CONVERSATION_SEARCH_MAX}
          className="sm:max-w-none"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {items.length === 0 ? (
          q ? (
            <EmptyState
              variant="plain"
              size="compact"
              icon={SearchXIcon}
              title="No conversations match your search"
              description="Try another name, company or job title."
              className="py-10"
            />
          ) : (
            <EmptyState
              variant="plain"
              size="compact"
              icon={InboxIcon}
              title="No conversations yet"
              description={emptyAction.description}
              action={
                <Button asChild size="sm">
                  <Link href={emptyAction.href}>{emptyAction.label}</Link>
                </Button>
              }
              className="py-10"
            />
          )
        ) : (
          <>
            <ul className="divide-y" aria-label={`${total} ${total === 1 ? "conversation" : "conversations"}`}>
              {items.map((item) => (
                <ConversationRow
                  key={item.id}
                  item={item}
                  selected={item.id === selectedId}
                  href={hrefFor(item.id)}
                  contentVisible={contentVisible}
                  now={now}
                />
              ))}
            </ul>
            {hasMore ? (
              <div className="p-3">
                <Button type="button" variant="ghost" size="sm" className="w-full" onClick={onLoadMore} disabled={loadingMore}>
                  {loadingMore ? <Spinner data-icon="inline-start" aria-hidden /> : null}
                  Show more conversations
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
