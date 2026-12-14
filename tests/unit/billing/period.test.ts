import { describe, expect, it } from "vitest";
import { addCalendarMonthsIst, nextPaidPeriod, RENEWAL_WINDOW_DAYS, renewalOpensAt } from "@/server/services/billing/period";

/** Prepaid periods in Asia/Kolkata calendar months (§18). */

/** An instant given as Asia/Kolkata wall-clock time. */
function ist(text: string): Date {
  return new Date(`${text}+05:30`);
}

describe("addCalendarMonthsIst", () => {
  it("adds calendar months in Asia/Kolkata and keeps the time of day", () => {
    expect(addCalendarMonthsIst(ist("2026-03-15T10:30:00"), 1)).toEqual(ist("2026-04-15T10:30:00"));
    expect(addCalendarMonthsIst(ist("2026-11-20T23:59:00"), 12)).toEqual(ist("2027-11-20T23:59:00"));
  });

  it("clamps the day to the end of shorter months", () => {
    expect(addCalendarMonthsIst(ist("2027-01-31T09:00:00"), 1)).toEqual(ist("2027-02-28T09:00:00"));
    expect(addCalendarMonthsIst(ist("2028-01-31T09:00:00"), 1)).toEqual(ist("2028-02-29T09:00:00"));
    expect(addCalendarMonthsIst(ist("2028-02-29T09:00:00"), 12)).toEqual(ist("2029-02-28T09:00:00"));
    expect(addCalendarMonthsIst(ist("2026-08-31T09:00:00"), 1)).toEqual(ist("2026-09-30T09:00:00"));
  });

  it("uses the Asia/Kolkata date, not the UTC date, near midnight", () => {
    // 31 Jan 00:30 IST is still 30 Jan in UTC; the period must end on 28 Feb IST.
    expect(addCalendarMonthsIst(ist("2027-01-31T00:30:00"), 1)).toEqual(ist("2027-02-28T00:30:00"));
  });

  it("crosses year ends", () => {
    expect(addCalendarMonthsIst(ist("2026-12-10T12:00:00"), 1)).toEqual(ist("2027-01-10T12:00:00"));
  });

  it("refuses fractional months", () => {
    expect(() => addCalendarMonthsIst(new Date(), 1.5)).toThrow(RangeError);
  });
});

describe("nextPaidPeriod", () => {
  const now = ist("2026-12-14T12:00:00");

  it("starts now without a running period", () => {
    expect(nextPaidPeriod("MONTHLY", now, null)).toEqual({ start: now, end: ist("2027-01-14T12:00:00"), extendsFrom: now });
  });

  it("starts now when the last period already ended", () => {
    const ended = ist("2026-12-01T12:00:00");
    expect(nextPaidPeriod("ANNUAL", now, ended).start).toEqual(now);
  });

  it("extends a running period from its end, so no paid day is lost", () => {
    const runningEnd = ist("2026-12-20T08:00:00");
    expect(nextPaidPeriod("MONTHLY", now, runningEnd)).toEqual({
      start: runningEnd,
      end: ist("2027-01-20T08:00:00"),
      extendsFrom: runningEnd,
    });
    expect(nextPaidPeriod("ANNUAL", now, runningEnd).end).toEqual(ist("2027-12-20T08:00:00"));
  });
});

describe("renewal window", () => {
  it("opens 31 days before the end of the period", () => {
    expect(RENEWAL_WINDOW_DAYS).toBe(31);
    const end = ist("2027-01-31T12:00:00");
    expect(renewalOpensAt(end)).toEqual(ist("2026-12-31T12:00:00"));
  });
});
