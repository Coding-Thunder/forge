"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { Route } from "next";
import Link from "next/link";
import { ArrowLeftIcon, ExternalLinkIcon, EyeOffIcon, FileIcon, ImageIcon, InfoIcon, LockIcon, MessagesSquareIcon } from "lucide-react";
import { formatBytes } from "@/components/forms/upload-rules";
import { useViewer } from "@/components/layout/viewer-provider";
import { ReportButton } from "@/components/reports/report-button";
import { EmptyState } from "@/components/shared/empty-state";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { ConversationContextType, Role } from "@/lib/domain/enums";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { MESSAGES_POLL_INTERVAL_MS } from "@/lib/validation/messages";
import { markConversationReadAction } from "@/server/actions/messages";
import type { ConversationDetailDTO, MessageAttachmentDTO, MessageDTO, MessagePageDTO } from "@/server/services/messaging/types";
import { MessageComposer } from "./message-composer";
import { fetchMessages, isTerminalFailure } from "./messages-api";
import {
  buildThread,
  formatClock,
  fromServer,
  latestIncomingAt,
  latestReceipt,
  mergeMessages,
  pollAfter,
  type ThreadBlock,
  type ThreadMessage,
} from "./thread-layout";
import { usePolling, useDocumentVisible } from "./use-polling";

export interface ConversationThreadProps {
  viewerId: string;
  viewerRole: Role | null;
  conversation: ConversationDetailDTO;
  /** Null when the viewer may not see message content (support view without Super Admin access). */
  initialPage: MessagePageDTO | null;
  /** The conversation list (mobile back button). */
  backHref: Route;
  /** False for demo accounts, which cannot upload files. */
  canAttach: boolean;
  /** Shown instead of the messages when content is hidden. */
  contentNotice: string;
  onRead: (conversationId: string) => void;
  onSent: (conversationId: string) => void;
}

/** Distance from the bottom (px) within which new messages keep the view pinned to the latest one. */
const STICK_THRESHOLD_PX = 96;

function contextLinkLabel(type: ConversationContextType, role: Role | null): string {
  switch (type) {
    case "PROPOSAL":
      return "View proposal";
    case "CONTRACT":
      return role === "FREELANCER" ? "View project" : "View contract";
    case "INVITATION":
      return role === "FREELANCER" ? "View invitation" : "View job";
    case "DIRECT":
      return "View";
  }
}

function AttachmentChip({ attachment, mine }: { attachment: MessageAttachmentDTO; mine: boolean }) {
  const Icon = attachment.mimeType.startsWith("image/") ? ImageIcon : FileIcon;
  return (
    <a
      href={attachment.url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "flex max-w-full items-center gap-2 rounded-lg border bg-card px-2.5 py-1.5 text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        mine && "self-end",
      )}
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 truncate type-caption font-medium">{attachment.name}</span>
      <span className="shrink-0 type-caption text-muted-foreground">{formatBytes(attachment.size)}</span>
    </a>
  );
}

function DaySeparator({ label }: { label: string }) {
  return (
    <div role="separator" aria-label={label} className="flex items-center gap-3 py-2" suppressHydrationWarning>
      <span className="h-px flex-1 bg-border" aria-hidden />
      <span className="type-caption text-muted-foreground" suppressHydrationWarning>
        {label}
      </span>
      <span className="h-px flex-1 bg-border" aria-hidden />
    </div>
  );
}

function SystemNotice({ message }: { message: ThreadMessage }) {
  return (
    <div className="flex justify-center px-2 py-1">
      <div className="max-w-md rounded-lg border border-dashed bg-muted/40 px-3 py-2 text-center">
        <p className="type-caption whitespace-pre-wrap break-words text-muted-foreground [overflow-wrap:anywhere]">
          <InfoIcon className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />
          <span className="sr-only">FORGE update: </span>
          {message.body}
        </p>
        <time dateTime={message.createdAt} title={formatDateTime(message.createdAt)} className="type-caption text-muted-foreground/80">
          {formatClock(message.createdAt)}
        </time>
      </div>
    </div>
  );
}

function MessageGroup({
  group,
  other,
  receipt,
  canReport,
}: {
  group: Extract<ThreadBlock, { kind: "group" }>;
  other: ConversationDetailDTO["other"];
  receipt: { messageId: string; label: string } | null;
  canReport: boolean;
}) {
  const last = group.messages.at(-1);
  const { mine } = group;
  return (
    <div className={cn("flex gap-2 py-1", mine ? "justify-end" : "justify-start")}>
      {mine ? null : <UserAvatar name={other.fullName} src={other.avatarUrl} seed={other.id} size="md" className="mt-auto mb-5 shrink-0" />}
      <div className={cn("flex min-w-0 max-w-[85%] flex-col gap-1 sm:max-w-[75%]", mine ? "items-end" : "items-start")}>
        {group.messages.map((message) => (
          <div key={message.id} className={cn("group/message flex max-w-full items-center gap-1", mine && "flex-row-reverse")}>
            <div className={cn("flex min-w-0 flex-col gap-1", mine ? "items-end" : "items-start")}>
              {message.removed ? (
                <p className="rounded-2xl border border-dashed px-3 py-2 text-sm text-muted-foreground italic">This message was removed.</p>
              ) : message.body ? (
                <p
                  title={formatDateTime(message.createdAt)}
                  className={cn(
                    "rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere]",
                    mine ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-muted text-foreground",
                    message.status === "sending" && "opacity-70",
                  )}
                >
                  {message.body}
                </p>
              ) : null}
              {message.removed
                ? null
                : message.attachments.map((attachment) => <AttachmentChip key={attachment.file} attachment={attachment} mine={mine} />)}
            </div>
            {canReport && !mine && !message.removed && message.status === "sent" ? (
              <ReportButton
                targetType="MESSAGE"
                targetId={message.id}
                variant="icon"
                className="shrink-0 opacity-0 transition-opacity group-hover/message:opacity-100 group-focus-within/message:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
              />
            ) : null}
          </div>
        ))}
        {last ? (
          <p className="px-1 type-caption text-muted-foreground">
            <time dateTime={last.createdAt} title={formatDateTime(last.createdAt)}>
              {formatClock(last.createdAt)}
            </time>
            {receipt && receipt.messageId === last.id ? (
              <span className={cn(receipt.label === "Seen" && "text-foreground")}>
                {" · "}
                {receipt.label}
              </span>
            ) : null}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function ThreadHeader({
  conversation,
  viewerRole,
  backHref,
}: {
  conversation: ConversationDetailDTO;
  viewerRole: Role | null;
  backHref: Route;
}) {
  const { other, context } = conversation;
  return (
    <header className="flex items-center gap-3 border-b px-3 py-2.5">
      <Button asChild variant="ghost" size="icon-sm" className="md:hidden">
        <Link href={backHref} scroll={false} aria-label="Back to conversations">
          <ArrowLeftIcon aria-hidden />
        </Link>
      </Button>
      <UserAvatar name={other.fullName} src={other.avatarUrl} seed={other.id} size="lg" className="shrink-0" />
      <div className="min-w-0 flex-1">
        <h2 className="truncate type-label text-foreground">
          {other.profileHref ? (
            <Link href={other.profileHref} className="hover:underline focus-visible:underline">
              {other.fullName}
            </Link>
          ) : (
            other.fullName
          )}
        </h2>
        <div className="flex min-w-0 items-center gap-1.5">
          {context.type !== "DIRECT" ? (
            <Badge variant="muted" className="shrink-0">
              {context.label}
            </Badge>
          ) : null}
          <p className="min-w-0 truncate type-caption text-muted-foreground">{context.title ?? other.subtitle ?? "Direct message"}</p>
        </div>
      </div>
      {context.href ? (
        <Button asChild variant="outline" size="sm" className="shrink-0">
          <Link href={context.href}>
            <ExternalLinkIcon data-icon="inline-start" aria-hidden />
            <span className="max-sm:sr-only">{contextLinkLabel(context.type, viewerRole)}</span>
          </Link>
        </Button>
      ) : null}
    </header>
  );
}

/**
 * Right pane: header with the other person and what the conversation is
 * about, the messages (day separators, grouped bubbles, attachments, system
 * notices, "Seen" receipts, older pages on demand) and the composer. While
 * the tab is visible it polls for new messages every 5 seconds and marks the
 * conversation read; never in a support view.
 */
export function ConversationThread({
  viewerId,
  viewerRole,
  conversation,
  initialPage,
  backHref,
  canAttach,
  contentNotice,
  onRead,
  onSent,
}: ConversationThreadProps) {
  const { readOnly } = useViewer();
  const visible = useDocumentVisible();
  const conversationId = conversation.id;
  const [messages, setMessages] = useState<ThreadMessage[]>(() => fromServer(initialPage?.items ?? []));
  const [nextCursor, setNextCursor] = useState<string | null>(initialPage?.nextCursor ?? null);
  const [otherLastReadAt, setOtherLastReadAt] = useState<string | null>(initialPage?.otherLastReadAt ?? conversation.otherLastReadAt);
  const [olderState, setOlderState] = useState<"idle" | "loading" | "failed">("idle");
  const [stopped, setStopped] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [readThrough, setReadThrough] = useState<number>(() =>
    conversation.unreadCount > 0 || !conversation.viewerLastReadAt ? 0 : Date.parse(conversation.viewerLastReadAt),
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const prependAnchor = useRef<number | null>(null);
  const marking = useRef(false);

  const contentVisible = conversation.contentVisible;
  const incomingAt = latestIncomingAt(messages, viewerId);
  const needsRead =
    contentVisible && !readOnly && visible && stopped === null && (conversation.unreadCount > 0 || incomingAt !== null) && (incomingAt ?? 1) > readThrough;

  usePolling(
    async (signal) => {
      const after = pollAfter(messages);
      const result = await fetchMessages(conversationId, after ? { after } : {}, signal);
      setNow(Date.now());
      if (!result.ok) {
        if (isTerminalFailure(result)) setStopped(result.message);
        return;
      }
      setOtherLastReadAt(result.data.otherLastReadAt);
      if (result.data.hasNewer) {
        // Too many new messages for one poll: start again from the latest page.
        const latest = await fetchMessages(conversationId, {}, signal);
        if (!latest.ok) return;
        setMessages((current) => [...fromServer(latest.data.items), ...current.filter((message) => message.status === "sending")]);
        setNextCursor(latest.data.nextCursor);
        return;
      }
      if (result.data.items.length > 0) setMessages((current) => mergeMessages(current, fromServer(result.data.items)));
      if (!after) setNextCursor(result.data.nextCursor);
    },
    MESSAGES_POLL_INTERVAL_MS,
    contentVisible && stopped === null,
  );

  const markRead = useEffectEvent(() => {
    if (marking.current) return;
    marking.current = true;
    const through = incomingAt ?? 0;
    void markConversationReadAction({ conversationId })
      .then((result) => {
        if (result.ok) {
          setReadThrough(Math.max(Date.parse(result.data.readAt), through));
          onRead(conversationId);
        } else {
          // Try again only when another message arrives.
          setReadThrough(Math.max(through, 1));
        }
      })
      .finally(() => {
        marking.current = false;
      });
  });

  // Re-checked after each mark (readThrough) so a message that arrived meanwhile is marked too.
  useEffect(() => {
    if (needsRead) markRead();
  }, [needsRead, incomingAt, readThrough]);

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    if (prependAnchor.current !== null) {
      element.scrollTop = element.scrollHeight - prependAnchor.current;
      prependAnchor.current = null;
      return;
    }
    if (stickToBottom.current) element.scrollTop = element.scrollHeight;
  }, [messages]);

  async function loadOlder() {
    if (!nextCursor || olderState === "loading") return;
    setOlderState("loading");
    const result = await fetchMessages(conversationId, { before: nextCursor });
    if (!result.ok) {
      setOlderState("failed");
      return;
    }
    const element = scrollRef.current;
    prependAnchor.current = element ? element.scrollHeight - element.scrollTop : null;
    setMessages((current) => mergeMessages(current, fromServer(result.data.items)));
    setNextCursor(result.data.nextCursor);
    setOlderState("idle");
  }

  function addPending(message: ThreadMessage) {
    stickToBottom.current = true;
    setMessages((current) => [...current, message]);
  }

  function confirmSent(pendingId: string, stored: MessageDTO) {
    setMessages((current) => mergeMessages(current.filter((message) => message.id !== pendingId), fromServer([stored])));
    onSent(conversationId);
  }

  function rollback(pendingId: string) {
    setMessages((current) => current.filter((message) => message.id !== pendingId));
  }

  const blocks = now === null ? buildThread(messages, viewerId) : buildThread(messages, viewerId, now);
  const receipt = latestReceipt(messages, viewerId, otherLastReadAt);
  const canReport = !readOnly && conversation.other.active;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ThreadHeader conversation={conversation} viewerRole={viewerRole} backHref={backHref} />

      {contentVisible ? (
        <div
          ref={scrollRef}
          onScroll={() => {
            const element = scrollRef.current;
            if (element) stickToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < STICK_THRESHOLD_PX;
          }}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 sm:px-4"
        >
          {nextCursor ? (
            <div className="flex justify-center pb-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => void loadOlder()} disabled={olderState === "loading"}>
                {olderState === "loading" ? <Spinner data-icon="inline-start" aria-hidden /> : null}
                {olderState === "failed" ? "Couldn't load older messages. Try again" : "Load older messages"}
              </Button>
            </div>
          ) : null}

          {messages.length === 0 ? (
            <EmptyState
              variant="plain"
              size="compact"
              icon={MessagesSquareIcon}
              title="No messages yet"
              description={
                conversation.canSend ? `Write your first message to ${conversation.other.fullName} below.` : "Messages in this conversation will appear here."
              }
              className="h-full justify-center"
            />
          ) : (
            <div role="log" aria-label={`Messages with ${conversation.other.fullName}`} className="space-y-1">
              {blocks.map((block) => {
                if (block.kind === "day") return <DaySeparator key={block.key} label={block.label} />;
                if (block.kind === "system") return <SystemNotice key={block.key} message={block.message} />;
                return <MessageGroup key={block.key} group={block} other={conversation.other} receipt={receipt} canReport={canReport} />;
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 items-start overflow-y-auto p-4">
          <Alert variant="info">
            <EyeOffIcon aria-hidden />
            <AlertTitle>Message content is hidden</AlertTitle>
            <AlertDescription>{contentNotice}</AlertDescription>
          </Alert>
        </div>
      )}

      {stopped ? (
        <div className="border-t px-3 py-2">
          <Alert variant="warning">
            <InfoIcon aria-hidden />
            <AlertDescription>{stopped}</AlertDescription>
          </Alert>
        </div>
      ) : null}

      {conversation.canSend && contentVisible && stopped === null ? (
        <MessageComposer
          conversationId={conversationId}
          viewerId={viewerId}
          recipientName={conversation.other.fullName}
          canAttach={canAttach}
          onPending={addPending}
          onConfirmed={confirmSent}
          onFailed={rollback}
        />
      ) : conversation.sendBlockedReason ? (
        <p className="flex items-center gap-2 border-t bg-muted/40 px-4 py-3 type-caption text-muted-foreground">
          <LockIcon className="size-3.5 shrink-0" aria-hidden />
          {conversation.sendBlockedReason}
        </p>
      ) : null}
    </div>
  );
}
