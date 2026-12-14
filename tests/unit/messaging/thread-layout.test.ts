import { describe, expect, it } from "vitest";
import {
  buildThread,
  compactTime,
  dayLabel,
  formatClock,
  fromServer,
  GROUP_WINDOW_MS,
  latestIncomingAt,
  latestReceipt,
  mergeMessages,
  pollAfter,
  POLL_OVERLAP_MS,
  type ThreadMessage,
} from "@/components/messages/thread-layout";

const ME = "65f0c0ffee000000000000aa";
const THEM = "65f0c0ffee000000000000bb";
const CONVERSATION = "65f0c0ffee000000000000cc";

let sequence = 0;
function message(overrides: Partial<ThreadMessage> & { at: string }): ThreadMessage {
  sequence += 1;
  const { at, ...rest } = overrides;
  return {
    id: `65f0c0ffee0000000000${String(sequence).padStart(4, "0")}`,
    conversationId: CONVERSATION,
    kind: "USER",
    senderId: THEM,
    body: `Message ${sequence}`,
    attachments: [],
    createdAt: at,
    removed: false,
    status: "sent",
    ...rest,
  };
}

describe("mergeMessages", () => {
  it("keeps one copy per id, oldest first, with a stable order for equal times", () => {
    const a = message({ at: "2026-12-11T10:00:00.000Z" });
    const b = message({ at: "2026-12-11T10:01:00.000Z" });
    const c = message({ at: "2026-12-11T10:01:00.000Z" });
    const merged = mergeMessages([b, a], [c, b, a]);
    expect(merged.map((entry) => entry.id)).toEqual([a.id, b.id, c.id]);
  });

  it("lets the stored copy replace the one held and keeps messages still sending at the end", () => {
    const sent = message({ at: "2026-12-11T10:00:00.000Z", body: "old" });
    const pending = message({ at: "2026-12-11T09:00:00.000Z", status: "sending", senderId: ME });
    const later = message({ at: "2026-12-11T10:05:00.000Z" });
    const merged = mergeMessages([sent, pending], [{ ...sent, body: "edited" }, later]);
    expect(merged.map((entry) => entry.id)).toEqual([sent.id, later.id, pending.id]);
    expect(merged[0]?.body).toBe("edited");
  });

  it("marks server messages as sent", () => {
    const [stored] = fromServer([{ ...message({ at: "2026-12-11T10:00:00.000Z" }), status: undefined } as unknown as ThreadMessage]);
    expect(stored?.status).toBe("sent");
  });
});

describe("pollAfter", () => {
  it("asks from a little before the newest stored message", () => {
    const newest = "2026-12-11T10:05:00.000Z";
    const messages = [
      message({ at: "2026-12-11T10:00:00.000Z" }),
      message({ at: newest }),
      message({ at: "2026-12-11T11:00:00.000Z", status: "sending" }),
    ];
    expect(pollAfter(messages)).toBe(new Date(Date.parse(newest) - POLL_OVERLAP_MS).toISOString());
  });

  it("is null without stored messages (load the latest page)", () => {
    expect(pollAfter([])).toBeNull();
    expect(pollAfter([message({ at: "2026-12-11T10:00:00.000Z", status: "sending" })])).toBeNull();
  });
});

describe("dates and times (India)", () => {
  const now = Date.parse("2026-12-11T12:00:00.000Z"); // 5:30 pm IST

  it("labels days as Today, Yesterday or the date", () => {
    expect(dayLabel("2026-12-11T00:30:00.000Z", now)).toBe("Today");
    // 11 Dec 00:10 IST is still "today" in India although it is 10 Dec in UTC.
    expect(dayLabel("2026-12-10T18:40:00.000Z", now)).toBe("Today");
    expect(dayLabel("2026-12-10T10:00:00.000Z", now)).toBe("Yesterday");
    expect(dayLabel("2026-12-01T10:00:00.000Z", now)).toBe("1 Dec 2026");
  });

  it("formats clock times in India time", () => {
    expect(formatClock("2026-12-11T09:35:00.000Z")).toBe("3:05 pm");
    expect(formatClock("2026-12-10T18:30:00.000Z")).toBe("12:00 am");
    expect(formatClock("2026-12-11T06:30:00.000Z")).toBe("12:00 pm");
  });

  it("shortens list times", () => {
    expect(compactTime(now - 20_000, now)).toBe("now");
    expect(compactTime(now - 12 * 60_000, now)).toBe("12m");
    expect(compactTime(now - 5 * 3_600_000, now)).toBe("5h");
    expect(compactTime(now - 3 * 86_400_000, now)).toBe("3d");
    expect(compactTime("2026-11-02T10:00:00.000Z", now)).toBe("2 Nov");
    expect(compactTime("2025-11-02T10:00:00.000Z", now)).toBe("2 Nov 2025");
    expect(compactTime(now + 60_000, now)).toBe("now");
  });
});

describe("buildThread", () => {
  const now = Date.parse("2026-12-11T12:00:00.000Z");

  it("adds day separators, groups consecutive messages and keeps system notices apart", () => {
    const first = message({ at: "2026-12-10T10:00:00.000Z" });
    const second = message({ at: "2026-12-10T10:02:00.000Z" });
    const reply = message({ at: "2026-12-10T10:03:00.000Z", senderId: ME });
    const notice = message({ at: "2026-12-11T04:00:00.000Z", kind: "SYSTEM", senderId: null });
    const late = message({ at: "2026-12-11T04:01:00.000Z" });
    const muchLater = message({ at: new Date(Date.parse("2026-12-11T04:01:00.000Z") + GROUP_WINDOW_MS + 1).toISOString() });

    const blocks = buildThread([first, second, reply, notice, late, muchLater], ME, now);
    expect(blocks.map((block) => block.kind)).toEqual(["day", "group", "group", "day", "system", "group", "group"]);
    expect(blocks[0]).toMatchObject({ kind: "day", label: "Yesterday" });
    expect(blocks[1]).toMatchObject({ kind: "group", mine: false, senderId: THEM });
    expect(blocks[1]?.kind === "group" ? blocks[1].messages.map((entry) => entry.id) : []).toEqual([first.id, second.id]);
    expect(blocks[2]).toMatchObject({ kind: "group", mine: true });
    expect(blocks[3]).toMatchObject({ kind: "day", label: "Today" });
  });
});

describe("receipts and reading", () => {
  it("shows Seen once the other person read the viewer's last message, Sent before, Sending while optimistic", () => {
    const theirs = message({ at: "2026-12-11T10:00:00.000Z" });
    const mine = message({ at: "2026-12-11T10:05:00.000Z", senderId: ME });
    expect(latestReceipt([theirs, mine], ME, "2026-12-11T10:04:59.000Z")).toEqual({ messageId: mine.id, label: "Sent" });
    expect(latestReceipt([theirs, mine], ME, mine.createdAt)).toEqual({ messageId: mine.id, label: "Seen" });
    expect(latestReceipt([theirs, mine], ME, null)).toEqual({ messageId: mine.id, label: "Sent" });
    const sending = message({ at: "2026-12-11T10:06:00.000Z", senderId: ME, status: "sending" });
    expect(latestReceipt([theirs, mine, sending], ME, mine.createdAt)).toEqual({ messageId: sending.id, label: "Sending" });
  });

  it("shows no receipt when the thread ends with the other person's message", () => {
    const mine = message({ at: "2026-12-11T10:00:00.000Z", senderId: ME });
    const theirs = message({ at: "2026-12-11T10:05:00.000Z" });
    const notice = message({ at: "2026-12-11T10:06:00.000Z", kind: "SYSTEM", senderId: null });
    expect(latestReceipt([mine, theirs], ME, theirs.createdAt)).toBeNull();
    expect(latestReceipt([mine, notice], ME, mine.createdAt)).toEqual({ messageId: mine.id, label: "Seen" });
    expect(latestReceipt([], ME, null)).toBeNull();
  });

  it("finds the newest incoming message, ignoring the viewer's and system messages", () => {
    const theirs = message({ at: "2026-12-11T10:00:00.000Z" });
    const mine = message({ at: "2026-12-11T10:05:00.000Z", senderId: ME });
    const notice = message({ at: "2026-12-11T10:06:00.000Z", kind: "SYSTEM", senderId: null });
    expect(latestIncomingAt([theirs, mine, notice], ME)).toBe(Date.parse(theirs.createdAt));
    expect(latestIncomingAt([mine, notice], ME)).toBeNull();
  });
});
