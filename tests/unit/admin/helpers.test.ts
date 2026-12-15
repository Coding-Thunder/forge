import { describe, expect, it } from "vitest";
import { adminHref, plainParams } from "@/components/admin/href";
import { PLATFORM_SETTINGS_DEFAULTS } from "@/lib/domain/platform-settings";
import { flattenAuditMetadata } from "@/server/services/admin/audit-logs";
import { parseDataRealm, realmFilter } from "@/server/services/admin/shared";
import { websiteReadiness } from "@/server/services/admin/settings";
import {
  bucketKey,
  dateTruncExpression,
  parseAnalyticsScope,
  parseGrowthInterval,
  rate,
  scopeMatch,
  timeBuckets,
} from "@/server/services/analytics/shared";

describe("analytics time buckets (India time)", () => {
  it("keys an instant by its India calendar date", () => {
    expect(bucketKey(new Date("2026-12-13T18:29:59.000Z"))).toBe("2026-12-13");
    expect(bucketKey(new Date("2026-12-13T18:30:00.000Z"))).toBe("2026-12-14");
  });

  it("builds 30 days ending today, India time", () => {
    const buckets = timeBuckets("day", new Date("2026-12-13T20:00:00.000Z"));
    expect(buckets).toHaveLength(30);
    expect(buckets.at(-1)).toMatchObject({ key: "2026-12-14", short: "14 Dec", label: "14 Dec 2026" });
    expect(buckets[0]?.key).toBe("2026-11-15");
    expect(buckets.at(-1)?.start.toISOString()).toBe("2026-12-13T18:30:00.000Z");
  });

  it("builds 12 Monday-start weeks", () => {
    const buckets = timeBuckets("week", new Date("2026-12-16T06:00:00.000Z"));
    expect(buckets).toHaveLength(12);
    expect(buckets.at(-1)).toMatchObject({ key: "2026-12-14", label: "Week of 14 Dec 2026" });
    expect(buckets[0]?.key).toBe("2026-09-28");
  });

  it("builds 12 calendar months across a year boundary", () => {
    const buckets = timeBuckets("month", new Date("2026-01-05T10:00:00.000Z"));
    expect(buckets.map((bucket) => bucket.key)).toEqual([
      "2025-02-01",
      "2025-03-01",
      "2025-04-01",
      "2025-05-01",
      "2025-06-01",
      "2025-07-01",
      "2025-08-01",
      "2025-09-01",
      "2025-10-01",
      "2025-11-01",
      "2025-12-01",
      "2026-01-01",
    ]);
    // The apostrophe marks the year, so the axis never reads "Jan 26" as a date.
    expect(buckets.at(-1)).toMatchObject({ label: "Jan 2026", short: "Jan ’26" });
  });

  it("truncates in India time with Monday weeks", () => {
    expect(dateTruncExpression("$createdAt", "week")).toEqual({
      $dateTrunc: { date: "$createdAt", unit: "week", timezone: "Asia/Kolkata", startOfWeek: "monday" },
    });
    expect(dateTruncExpression("$createdAt", "month")).toEqual({
      $dateTrunc: { date: "$createdAt", unit: "month", timezone: "Asia/Kolkata" },
    });
  });
});

describe("analytics parameters", () => {
  it("defaults to production and never mixes scopes", () => {
    expect(parseAnalyticsScope(undefined)).toBe("production");
    expect(parseAnalyticsScope("demo")).toBe("demo");
    expect(parseAnalyticsScope("all")).toBe("production");
    expect(scopeMatch("production")).toEqual({ isDemo: false });
    expect(scopeMatch("demo")).toEqual({ isDemo: true });
    expect(parseGrowthInterval("week")).toBe("week");
    expect(parseGrowthInterval("hour", "day")).toBe("day");
  });

  it("reports rates without dividing by zero", () => {
    expect(rate(3, 4)).toEqual({ numerator: 3, denominator: 4, rate: 0.75 });
    expect(rate(0, 0)).toEqual({ numerator: 0, denominator: 0, rate: null });
  });

  it("shows real records by default on admin lists", () => {
    expect(parseDataRealm(undefined)).toBe("real");
    expect(realmFilter(parseDataRealm(undefined))).toEqual({ isDemo: false });
    expect(realmFilter(parseDataRealm("demo"))).toEqual({ isDemo: true });
    expect(realmFilter(parseDataRealm("all"))).toEqual({});
    expect(realmFilter(parseDataRealm("everything"))).toEqual({ isDemo: false });
  });
});

describe("audit metadata display", () => {
  it("flattens nested values to dotted keys", () => {
    const items = flattenAuditMetadata({
      reason: "Spam",
      listings: { paused: 2, closed: 0 },
      changes: [{ field: "pricing.monthly", from: 9900, to: 12900 }],
      at: new Date("2026-12-14T04:00:00.000Z"),
      tags: ["a", "b"],
      empty: null,
    });
    expect(items).toEqual([
      { key: "reason", value: "Spam" },
      { key: "listings.paused", value: "2" },
      { key: "listings.closed", value: "0" },
      { key: "changes.0.field", value: "pricing.monthly" },
      { key: "changes.0.from", value: "9900" },
      { key: "changes.0.to", value: "12900" },
      { key: "at", value: "2026-12-14T04:00:00.000Z" },
      { key: "tags", value: "a, b" },
      { key: "empty", value: "—" },
    ]);
  });

  it("redacts sensitive keys at any depth and clips long values", () => {
    const items = flattenAuditMetadata({
      password: "hunter2",
      webhook: { secret: "whsec_live", signature: "abc" },
      apiKey: "rzp_live_x",
      note: "x".repeat(400),
    });
    expect(items.find((item) => item.key === "password")?.value).toBe("[redacted]");
    expect(items.find((item) => item.key === "webhook.secret")?.value).toBe("[redacted]");
    expect(items.find((item) => item.key === "webhook.signature")?.value).toBe("[redacted]");
    expect(items.find((item) => item.key === "apiKey")?.value).toBe("[redacted]");
    expect(items.find((item) => item.key === "note")?.value).toHaveLength(300);
    expect(JSON.stringify(items)).not.toContain("hunter2");
    expect(JSON.stringify(items)).not.toContain("whsec_live");
  });

  it("returns nothing for missing metadata and caps very large objects", () => {
    expect(flattenAuditMetadata(undefined)).toEqual([]);
    const many = Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`k${index}`, index]));
    expect(flattenAuditMetadata(many)).toHaveLength(40);
  });
});

describe("website verification readiness", () => {
  it("treats the default brand name as a missing legal name and flags every missing detail", () => {
    const items = websiteReadiness(PLATFORM_SETTINGS_DEFAULTS);
    expect(Object.fromEntries(items.map((item) => [item.key, item.state]))).toEqual({
      sellerName: "missing",
      sellerAddress: "missing",
      gstin: "missing",
      supportEmail: "missing",
      supportPhone: "missing",
      legalReviewed: "missing",
    });
    expect(items.find((item) => item.key === "sellerName")?.detail).toContain("brand name");
    // Where the phone appears, as the settings form's "Support contact" description says.
    expect(items.find((item) => item.key === "supportPhone")?.detail).toBe(
      "Add a phone number for the contact, about and policy pages, the site footer and the home page’s structured data.",
    );
    // Copy uses typographic quotes, like the rest of the console.
    expect(items.find((item) => item.key === "sellerName")?.detail).toBe(
      "“FORGE” is the brand name, so the public pages show no legal name. Add the registered legal name.",
    );
    expect(items.find((item) => item.key === "gstin")?.optional).toBe(true);
    expect(items.find((item) => item.key === "legalReviewed")).toMatchObject({ label: "Legal pages reviewed by your adviser", optional: false });
  });

  it("is complete once the details are entered", () => {
    const items = websiteReadiness({
      ...PLATFORM_SETTINGS_DEFAULTS,
      billing: {
        ...PLATFORM_SETTINGS_DEFAULTS.billing,
        sellerName: "Telos Forge Private Limited",
        sellerAddress: "12 MG Road, Pune 411001",
        gstin: "27AAPFU0939F1ZV",
      },
      support: { email: "support@telosforge.in", phone: "+91 98765 43210" },
      legal: { reviewed: true },
    });
    expect(items.every((item) => item.state === "done")).toBe(true);
    expect(items.find((item) => item.key === "supportEmail")?.detail).toContain("support@telosforge.in");
    // Where the address appears, as the settings form's "Billing details" description says.
    expect(items.find((item) => item.key === "sellerAddress")?.detail).toBe(
      "Printed on invoices and shown on the contact, about and policy pages, in the site footer and in the home page’s structured data.",
    );
    expect(items.find((item) => item.key === "sellerName")?.detail).toBe("Shown as “Telos Forge Private Limited”.");
  });
});

describe("admin links", () => {
  it("drops empty parameters and keeps the rest", () => {
    expect(adminHref("/admin/users", { q: "asha", page: 2, role: null, data: "" })).toBe("/admin/users?q=asha&page=2");
    expect(adminHref("/admin")).toBe("/admin");
    expect(plainParams({ q: "x", tags: ["a", "b"], empty: undefined })).toEqual({ q: "x", tags: "a" });
  });
});
