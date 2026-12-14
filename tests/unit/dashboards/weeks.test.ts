import { describe, expect, it } from "vitest";
import {
  DASHBOARD_WEEKS,
  kolkataWeekStart,
  kolkataWeekWindow,
  shortDayMonth,
  toWeeklyCounts,
  WEEK_MS,
  weekIndexOf,
} from "@/server/services/dashboards/weeks";

/**
 * Dashboard weeks run Monday 00:00 to Sunday 23:59 in India (UTC+05:30), so
 * a week starts at 18:30 UTC on the Sunday before. 14 Dec 2026 is a Monday.
 */

const iso = (value: string) => new Date(value);

describe("kolkataWeekStart", () => {
  it("starts a week at Monday midnight in India", () => {
    expect(kolkataWeekStart(iso("2026-12-13T18:30:00.000Z")).toISOString()).toBe("2026-12-13T18:30:00.000Z");
    expect(kolkataWeekStart(iso("2026-12-16T06:30:00.000Z")).toISOString()).toBe("2026-12-13T18:30:00.000Z");
  });

  it("keeps Sunday night in India in the week before", () => {
    expect(kolkataWeekStart(iso("2026-12-13T18:29:59.999Z")).toISOString()).toBe("2026-12-06T18:30:00.000Z");
    expect(kolkataWeekStart(iso("2026-12-20T18:29:59.999Z")).toISOString()).toBe("2026-12-13T18:30:00.000Z");
  });

  it("uses the day in India when it differs from the day in UTC", () => {
    // Monday 14 Dec, 02:00 in India; still Sunday in UTC.
    expect(kolkataWeekStart(iso("2026-12-13T20:30:00.000Z")).toISOString()).toBe("2026-12-13T18:30:00.000Z");
  });

  it("crosses month and year ends", () => {
    // Friday 1 Jan 2027, 10:00 in India: the week of Monday 28 Dec 2026.
    expect(kolkataWeekStart(iso("2027-01-01T04:30:00.000Z")).toISOString()).toBe("2026-12-27T18:30:00.000Z");
  });
});

describe("kolkataWeekWindow", () => {
  const window = kolkataWeekWindow(iso("2026-12-16T06:30:00.000Z"));

  it("covers the eight most recent weeks, the current one last", () => {
    expect(DASHBOARD_WEEKS).toBe(8);
    expect(window.starts.map((start) => start.toISOString())).toEqual([
      "2026-10-25T18:30:00.000Z",
      "2026-11-01T18:30:00.000Z",
      "2026-11-08T18:30:00.000Z",
      "2026-11-15T18:30:00.000Z",
      "2026-11-22T18:30:00.000Z",
      "2026-11-29T18:30:00.000Z",
      "2026-12-06T18:30:00.000Z",
      "2026-12-13T18:30:00.000Z",
    ]);
    expect(window.start.toISOString()).toBe("2026-10-25T18:30:00.000Z");
    expect(window.end.toISOString()).toBe("2026-12-20T18:30:00.000Z");
    expect(window.end.getTime() - window.start.getTime()).toBe(8 * WEEK_MS);
  });

  it("accepts another number of weeks", () => {
    const single = kolkataWeekWindow(iso("2026-12-16T06:30:00.000Z"), 1);
    expect(single.starts.map((start) => start.toISOString())).toEqual(["2026-12-13T18:30:00.000Z"]);
    expect(single.start.toISOString()).toBe("2026-12-13T18:30:00.000Z");
  });

  it("places instants in their week, and nothing outside the window", () => {
    expect(weekIndexOf(iso("2026-10-25T18:30:00.000Z"), window)).toBe(0);
    expect(weekIndexOf(iso("2026-10-25T18:29:59.999Z"), window)).toBe(-1);
    expect(weekIndexOf(iso("2026-12-13T18:29:59.999Z"), window)).toBe(6);
    expect(weekIndexOf(iso("2026-12-13T18:30:00.000Z"), window)).toBe(7);
    expect(weekIndexOf(iso("2026-12-20T18:29:59.999Z"), window)).toBe(7);
    expect(weekIndexOf(iso("2026-12-20T18:30:00.000Z"), window)).toBe(-1);
  });
});

describe("weekly counts", () => {
  it("labels weeks by their Monday in India", () => {
    expect(shortDayMonth(iso("2026-12-06T18:30:00.000Z"))).toBe("7 Dec");
    expect(shortDayMonth(iso("2026-12-31T18:30:00.000Z"))).toBe("1 Jan");
  });

  it("returns every week of the window, oldest first, with zero for empty weeks", () => {
    const window = kolkataWeekWindow(iso("2026-12-16T06:30:00.000Z"));
    const weekly = toWeeklyCounts(window, new Map([
      [0, 2],
      [7, 1],
    ]));

    expect(weekly).toHaveLength(8);
    expect(weekly.map((week) => week.count)).toEqual([2, 0, 0, 0, 0, 0, 0, 1]);
    expect(weekly[0]).toEqual({
      weekStart: "2026-10-25T18:30:00.000Z",
      label: "26 Oct",
      rangeLabel: "26 Oct to 1 Nov 2026",
      count: 2,
    });
    expect(weekly[7]).toEqual({
      weekStart: "2026-12-13T18:30:00.000Z",
      label: "14 Dec",
      rangeLabel: "14 Dec to 20 Dec 2026",
      count: 1,
    });
  });
});
