import { formatDate, toIstDateInputValue, type DateInput } from "@/lib/format";
import type { MessageDTO } from "@/server/services/messaging/types";

/**
 * Pure helpers for the messages UI (isomorphic, India time like the rest of
 * FORGE): merging polled pages, day separators, grouping consecutive
 * messages into bubbles, read receipts and compact times. Kept free of React
 * so they are unit-tested directly.
 */

/** A message as the thread shows it: stored ("sent") or still on its way ("sending", optimistic). */
export interface ThreadMessage extends MessageDTO {
  status: "sent" | "sending";
}

export type ThreadBlock =
  | { kind: "day"; key: string; label: string }
  | { kind: "system"; key: string; message: ThreadMessage }
  | { kind: "group"; key: string; senderId: string; mine: boolean; messages: ThreadMessage[] };

export type ReceiptLabel = "Seen" | "Sent" | "Sending";

/** Messages from one person closer together than this share a bubble group. */
export const GROUP_WINDOW_MS = 5 * 60_000;
/** Polls ask for messages a little older than the newest one they hold, so late commits are not missed. */
export const POLL_OVERLAP_MS = 10_000;

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 86_400_000;

function timeOf(value: DateInput): number {
  return new Date(value).getTime();
}

function compareMessages(a: ThreadMessage, b: ThreadMessage): number {
  // Messages still sending stay at the end, in the order they were written.
  if (a.status !== b.status) return a.status === "sending" ? 1 : -1;
  const byTime = timeOf(a.createdAt) - timeOf(b.createdAt);
  if (byTime !== 0) return byTime;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Stored messages from the server, ready for the thread. */
export function fromServer(messages: readonly MessageDTO[]): ThreadMessage[] {
  return messages.map((message) => ({ ...message, status: "sent" }));
}

/**
 * Adds `incoming` to `current`, oldest first, without duplicates (polls
 * overlap on purpose). A stored copy replaces a message already held with the
 * same id.
 */
export function mergeMessages(current: readonly ThreadMessage[], incoming: readonly ThreadMessage[]): ThreadMessage[] {
  if (incoming.length === 0) return [...current];
  const byId = new Map<string, ThreadMessage>();
  for (const message of current) byId.set(message.id, message);
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort(compareMessages);
}

/** The ISO time to poll from: the newest stored message minus the overlap, or null to load the latest page. */
export function pollAfter(messages: readonly ThreadMessage[]): string | null {
  let newest = Number.NEGATIVE_INFINITY;
  for (const message of messages) {
    if (message.status === "sent") newest = Math.max(newest, timeOf(message.createdAt));
  }
  return Number.isFinite(newest) ? new Date(newest - POLL_OVERLAP_MS).toISOString() : null;
}

/** "2026-12-11": the message's calendar day in India. */
export function dayKey(value: DateInput): string {
  return toIstDateInputValue(value);
}

/** "Today", "Yesterday" or "11 Dec 2026". `now` defaults to the current time. */
export function dayLabel(value: DateInput, now: DateInput = Date.now()): string {
  const key = dayKey(value);
  if (key === dayKey(now)) return "Today";
  if (key === dayKey(timeOf(now) - DAY_MS)) return "Yesterday";
  return formatDate(value);
}

/** "3:05 pm" (India time). */
export function formatClock(value: DateInput): string {
  const shifted = new Date(timeOf(value) + IST_OFFSET_MS);
  const hours = shifted.getUTCHours();
  const minutes = shifted.getUTCMinutes();
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "am" : "pm"}`;
}

/** Short times for the conversation list: "now", "12m", "5h", "3d", then "11 Dec" (or "11 Dec 2025" in another year). */
export function compactTime(value: DateInput, now: DateInput = Date.now()): string {
  const elapsed = Math.max(0, timeOf(now) - timeOf(value));
  if (elapsed < 60_000) return "now";
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m`;
  if (elapsed < DAY_MS) return `${Math.floor(elapsed / 3_600_000)}h`;
  if (elapsed < 7 * DAY_MS) return `${Math.floor(elapsed / DAY_MS)}d`;
  const date = formatDate(value);
  return date.endsWith(formatDate(now).slice(-4)) ? date.slice(0, -5) : date;
}

/**
 * Day separators, system notices and bubble groups: consecutive messages
 * from the same person on the same day, each within GROUP_WINDOW_MS of the
 * previous one.
 */
export function buildThread(messages: readonly ThreadMessage[], viewerId: string, now: DateInput = Date.now()): ThreadBlock[] {
  const blocks: ThreadBlock[] = [];
  let currentDay: string | null = null;
  let group: Extract<ThreadBlock, { kind: "group" }> | null = null;

  for (const message of messages) {
    const day = dayKey(message.createdAt);
    if (day !== currentDay) {
      currentDay = day;
      group = null;
      blocks.push({ kind: "day", key: `day-${day}`, label: dayLabel(message.createdAt, now) });
    }
    if (message.kind === "SYSTEM" || !message.senderId) {
      group = null;
      blocks.push({ kind: "system", key: message.id, message });
      continue;
    }
    const previous = group?.messages.at(-1);
    const joins =
      group !== null &&
      previous !== undefined &&
      group.senderId === message.senderId &&
      timeOf(message.createdAt) - timeOf(previous.createdAt) <= GROUP_WINDOW_MS;
    if (joins && group) {
      group.messages.push(message);
      continue;
    }
    group = { kind: "group", key: `group-${message.id}`, senderId: message.senderId, mine: message.senderId === viewerId, messages: [message] };
    blocks.push(group);
  }
  return blocks;
}

/**
 * The receipt under the viewer's latest message, when the thread ends with
 * it: "Sending" while optimistic, "Seen" once the other person's
 * `lastReadAt` is at or after it, "Sent" otherwise.
 */
export function latestReceipt(
  messages: readonly ThreadMessage[],
  viewerId: string,
  otherLastReadAt: string | null,
): { messageId: string; label: ReceiptLabel } | null {
  const last = [...messages].reverse().find((message) => message.kind === "USER" && message.senderId !== null);
  if (!last || last.senderId !== viewerId) return null;
  if (last.status === "sending") return { messageId: last.id, label: "Sending" };
  const seen = otherLastReadAt !== null && timeOf(otherLastReadAt) >= timeOf(last.createdAt);
  return { messageId: last.id, label: seen ? "Seen" : "Sent" };
}

/** Newest message from someone other than the viewer (what marking read is about), as epoch ms. */
export function latestIncomingAt(messages: readonly ThreadMessage[], viewerId: string): number | null {
  let latest: number | null = null;
  for (const message of messages) {
    if (message.kind !== "USER" || !message.senderId || message.senderId === viewerId) continue;
    const at = timeOf(message.createdAt);
    if (latest === null || at > latest) latest = at;
  }
  return latest;
}
