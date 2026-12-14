import { describe, expect, it } from "vitest";
import {
  formatDate,
  formatDateTime,
  formatMonthYear,
  formatNumber,
  formatRelative,
  pluralize,
  toIstDateInputValue,
} from "@/lib/format";

// 09:35 UTC is 15:05 in India (UTC+05:30).
const AFTERNOON = "2026-12-11T09:35:00.000Z";

describe("dates in India time", () => {
  it("formats dates and times in Asia/Kolkata regardless of the runtime time zone", () => {
    expect(formatDate(AFTERNOON)).toBe("11 Dec 2026");
    expect(formatDateTime(AFTERNOON)).toBe("11 Dec 2026, 3:05 pm");
    expect(formatMonthYear(AFTERNOON)).toBe("Dec 2026");
    expect(toIstDateInputValue(AFTERNOON)).toBe("2026-12-11");
  });

  it("uses the Indian calendar date near midnight UTC", () => {
    // 20:00 UTC on 10 Dec is 01:30 on 11 Dec in India.
    expect(formatDate("2026-12-10T20:00:00Z")).toBe("11 Dec 2026");
    expect(formatDateTime("2026-12-10T20:00:00Z")).toBe("11 Dec 2026, 1:30 am");
    expect(toIstDateInputValue("2026-12-10T20:00:00Z")).toBe("2026-12-11");
  });

  it("handles noon and midnight in 12-hour form", () => {
    expect(formatDateTime("2026-01-05T06:30:00Z")).toBe("5 Jan 2026, 12:00 pm");
    expect(formatDateTime("2026-01-04T18:30:00Z")).toBe("5 Jan 2026, 12:00 am");
  });

  it("accepts Date objects and timestamps", () => {
    const date = new Date(AFTERNOON);
    expect(formatDate(date)).toBe("11 Dec 2026");
    expect(formatDate(date.getTime())).toBe("11 Dec 2026");
  });

  it("rejects invalid dates", () => {
    expect(() => formatDate("not a date")).toThrow(RangeError);
  });
});

describe("formatRelative", () => {
  const now = new Date(AFTERNOON).getTime();
  const at = (offsetMs: number) => new Date(now + offsetMs);

  it.each([
    [-10_000, "just now"],
    [30_000, "just now"],
    [-60_000, "1 minute ago"],
    [-5 * 60_000, "5 minutes ago"],
    [-3 * 3_600_000, "3 hours ago"],
    [2 * 3_600_000, "in 2 hours"],
    [-86_400_000, "1 day ago"],
    [-3 * 86_400_000, "3 days ago"],
    [-60 * 86_400_000, "2 months ago"],
    [-800 * 86_400_000, "2 years ago"],
  ])("offset %s ms → %s", (offset, text) => {
    expect(formatRelative(at(offset), now)).toBe(text);
  });
});

describe("numbers", () => {
  it("uses Indian digit grouping", () => {
    expect(formatNumber(1234567)).toBe("12,34,567");
    expect(formatNumber(1234.567)).toBe("1,234.57");
    expect(formatNumber(1234.567, 0)).toBe("1,235");
    expect(() => formatNumber(Number.NaN)).toThrow(RangeError);
  });

  it("pluralizes with the formatted count", () => {
    expect(pluralize(1, "proposal")).toBe("1 proposal");
    expect(pluralize(0, "proposal")).toBe("0 proposals");
    expect(pluralize(1200, "job")).toBe("1,200 jobs");
    expect(pluralize(2, "person", "people")).toBe("2 people");
  });
});
