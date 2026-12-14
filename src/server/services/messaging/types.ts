import type { Route } from "next";
import type { ConversationContextType, MessageKind, Role } from "@/lib/domain/enums";
import type { Paginated } from "@/lib/pagination";

/**
 * DTOs of the messaging domain (docs/ARCHITECTURE.md §7): plain,
 * serializable objects built per viewer. Client components import these as
 * types only.
 */

export interface ConversationParticipantDTO {
  id: string;
  fullName: string;
  /** Company name for clients, headline for freelancers; null when unknown. */
  subtitle: string | null;
  avatarUrl: string | null;
  role: Role | null;
  /** The member's public profile, when they have one (freelancers with a public profile). */
  profileHref: Route | null;
  /** False when the account is suspended, banned, deactivated or deleted. */
  active: boolean;
}

export interface ConversationContextDTO {
  type: ConversationContextType;
  /** "Proposal", "Contract", "Invitation" or "Direct message". */
  label: string;
  /** Job or contract title; null for direct messages. */
  title: string | null;
  /** Where the job, proposal, invitation or contract lives for the viewer's role. */
  href: Route | null;
}

export interface ConversationLastMessageDTO {
  /** At most 140 characters; null when the viewer may not see message content (support view without Super Admin access). */
  preview: string | null;
  fromViewer: boolean;
  system: boolean;
  at: string;
}

export interface ConversationListItemDTO {
  id: string;
  other: ConversationParticipantDTO;
  context: ConversationContextDTO;
  lastMessage: ConversationLastMessageDTO | null;
  lastMessageAt: string;
  /** Messages from the other participant the viewer has not read yet. */
  unreadCount: number;
}

export interface ConversationListDTO extends Paginated<ConversationListItemDTO> {
  /** Unread messages across all of the viewer's conversations (not only this page). */
  unreadTotal: number;
  /** False during a support view without Super Admin message access: previews are hidden. */
  contentVisible: boolean;
}

export interface ConversationDetailDTO extends ConversationListItemDTO {
  /** False during a support view without Super Admin message access: only metadata is shown. */
  contentVisible: boolean;
  viewerLastReadAt: string | null;
  /** When the other participant last read the conversation; the viewer's messages up to then show "Seen". */
  otherLastReadAt: string | null;
  canSend: boolean;
  /** Why the composer is unavailable (support view, inactive account, unverified email). */
  sendBlockedReason: string | null;
}

export interface MessageAttachmentDTO {
  file: string;
  url: string;
  name: string;
  size: number;
  mimeType: string;
}

export interface MessageDTO {
  id: string;
  conversationId: string;
  /** USER messages have a sender; SYSTEM messages are posted by FORGE. */
  kind: MessageKind;
  senderId: string | null;
  /** Plain text; empty for removed messages. */
  body: string;
  attachments: MessageAttachmentDTO[];
  createdAt: string;
  /** Removed by moderation: shown as a placeholder without content. */
  removed: boolean;
}

export interface MessagePageDTO {
  /** Oldest first, ready to display. */
  items: MessageDTO[];
  /** Cursor for older messages (`?before=`); null when the start of the conversation was reached or for `after` polls. */
  nextCursor: string | null;
  /** Only for `after` polls: more new messages exist than were returned, so reload the latest page. */
  hasNewer: boolean;
  /** For "Seen" receipts. */
  otherLastReadAt: string | null;
}

export interface ConversationContextRefs {
  type: ConversationContextType;
  jobId?: string | null;
  proposalId?: string | null;
  contractId?: string | null;
}
