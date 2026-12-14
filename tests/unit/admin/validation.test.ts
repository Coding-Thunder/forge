import { describe, expect, it } from "vitest";
import {
  adminSettingsFormSchema,
  announcementFormSchema,
  categoryFormSchema,
  changeUserRoleSchema,
  handleReportSchema,
  istDateEndExclusive,
  istDateStart,
  istDateTimeToDate,
  moderateJobSchema,
  skillFormSchema,
  toIstDateTimeInputValue,
  userStatusActionSchema,
  type AdminSettingsFormInput,
} from "@/lib/validation/admin";

const USER_ID = "64b7f0c2a1b2c3d4e5f60701";

function settingsInput(overrides: Partial<AdminSettingsFormInput> = {}): AdminSettingsFormInput {
  return {
    expectedVersion: 3,
    pricing: { monthly: "99", introMonthly: "79", introPeriods: "2", annual: "799" },
    plans: { member: { freelancerProposalsPerMonth: "60", clientOpenJobs: "20" } },
    features: {
      demoMode: true,
      showcaseLogins: false,
      milestonePaymentsMode: "OFF_PLATFORM",
      withdrawalsEnabled: false,
      registrationsOpen: true,
    },
    billing: { sellerName: "Telos Forge Private Limited", sellerAddress: "", gstin: "", taxRatePercent: "18", pricesIncludeTax: true },
    support: { email: "", phone: "" },
    legal: { reviewed: false },
    ...overrides,
  };
}

describe("admin settings form", () => {
  it("turns rupees into paise and text numbers into numbers", () => {
    const values = adminSettingsFormSchema.parse(settingsInput());
    expect(values.pricing).toEqual({ monthly: 9_900, introMonthly: 7_900, introPeriods: 2, annual: 79_900 });
    expect(values.plans.member).toEqual({ freelancerProposalsPerMonth: 60, clientOpenJobs: 20 });
    expect(values.billing.taxRatePercent).toBe(18);
    expect(values.expectedVersion).toBe(3);
    expect(values.legal).toEqual({ reviewed: false });
  });

  it("refuses an introductory price above the monthly price", () => {
    const result = adminSettingsFormSchema.safeParse(
      settingsInput({ pricing: { monthly: "99", introMonthly: "149", introPeriods: "2", annual: "799" } }),
    );
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toContain("pricing.introMonthly");
  });

  it("checks GSTIN, support email and phone but allows them empty", () => {
    const invalid = adminSettingsFormSchema.safeParse(
      settingsInput({
        billing: { sellerName: "FORGE", sellerAddress: "", gstin: "12345", taxRatePercent: "0", pricesIncludeTax: true },
        support: { email: "not-an-email", phone: "call me" },
      }),
    );
    expect(invalid.success).toBe(false);
    expect(invalid.error?.issues.map((issue) => issue.path.join(".")).sort()).toEqual([
      "billing.gstin",
      "support.email",
      "support.phone",
    ]);

    const valid = adminSettingsFormSchema.parse(
      settingsInput({
        billing: {
          sellerName: "FORGE",
          sellerAddress: "",
          gstin: "27aapfu0939f1zv",
          taxRatePercent: "18",
          pricesIncludeTax: false,
        },
        support: { email: "Support@TelosForge.in", phone: "+91 98765 43210" },
      }),
    );
    expect(valid.billing.gstin).toBe("27AAPFU0939F1ZV");
    expect(valid.support.email).toBe("support@telosforge.in");
  });

  it("refuses prices below one rupee, fractional limits and tax rates with more than two decimals", () => {
    const result = adminSettingsFormSchema.safeParse(
      settingsInput({
        pricing: { monthly: "0.50", introMonthly: "0.50", introPeriods: "1.5", annual: "799" },
        billing: { sellerName: "FORGE", sellerAddress: "", gstin: "", taxRatePercent: "18.555", pricesIncludeTax: true },
      }),
    );
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((issue) => issue.path.join("."));
    expect(paths).toEqual(expect.arrayContaining(["pricing.monthly", "pricing.introPeriods", "billing.taxRatePercent"]));
  });
});

describe("user status and role inputs", () => {
  it("needs a reason of at least three characters", () => {
    expect(userStatusActionSchema.safeParse({ userId: USER_ID, action: "SUSPEND", reason: "  x " }).success).toBe(false);
    expect(userStatusActionSchema.parse({ userId: USER_ID, action: "BAN", reason: "  Repeated scam reports  " }).reason).toBe(
      "Repeated scam reports",
    );
    expect(userStatusActionSchema.safeParse({ userId: USER_ID, action: "DELETE", reason: "Spam account" }).success).toBe(false);
    expect(changeUserRoleSchema.safeParse({ userId: USER_ID, role: "OWNER", reason: "Promotion" }).success).toBe(false);
    expect(changeUserRoleSchema.parse({ userId: USER_ID, role: "ADMIN", reason: "Joins the support team" }).role).toBe("ADMIN");
  });

  it("validates moderation and report notes", () => {
    expect(moderateJobSchema.safeParse({ jobId: USER_ID, action: "REMOVE", reason: "" }).success).toBe(false);
    expect(moderateJobSchema.parse({ jobId: USER_ID, action: "FLAG", reason: "Asks for fees" }).action).toBe("FLAG");
    expect(handleReportSchema.safeParse({ reportId: USER_ID, outcome: "OPEN", note: "Checked" }).success).toBe(false);
    expect(handleReportSchema.parse({ reportId: USER_ID, outcome: "DISMISSED", note: "Not a violation" }).outcome).toBe("DISMISSED");
  });
});

describe("taxonomy forms", () => {
  it("derives the slug from the name when it is left empty", () => {
    const values = categoryFormSchema.parse({ name: "Web development", slug: "", description: "", icon: "code-xml", isActive: true });
    expect(values.slug).toBeNull();
    const custom = categoryFormSchema.parse({ name: "Web development", slug: " Web-Dev ", description: "", icon: "code-xml", isActive: true });
    expect(custom.slug).toBe("web-dev");
  });

  it("refuses malformed slugs and unknown icons", () => {
    const result = categoryFormSchema.safeParse({ name: "Design", slug: "design--ui", description: "", icon: "unicorn", isActive: true });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join(".")).sort()).toEqual(["icon", "slug"]);
    expect(skillFormSchema.safeParse({ name: "React", slug: "", categoryId: "not-an-id", isActive: true }).success).toBe(false);
  });
});

describe("announcement dates (India time)", () => {
  it("reads datetime-local values as India time", () => {
    expect(istDateTimeToDate("2026-12-14T09:30")?.toISOString()).toBe("2026-12-14T04:00:00.000Z");
    expect(istDateTimeToDate("2026-02-30T09:30")).toBeNull();
    expect(istDateTimeToDate("14/12/2026 09:30")).toBeNull();
    expect(toIstDateTimeInputValue("2026-12-14T04:00:00.000Z")).toBe("2026-12-14T09:30");
    expect(toIstDateTimeInputValue(new Date("2026-12-31T20:00:00.000Z"))).toBe("2027-01-01T01:30");
  });

  it("needs the end after the start, and allows no end", () => {
    const base = { title: "Maintenance", body: "Read-only for thirty minutes.", audience: "ALL", level: "INFO", isActive: true } as const;
    expect(announcementFormSchema.safeParse({ ...base, startsAt: "2026-12-14T09:30", endsAt: "" }).success).toBe(true);
    const result = announcementFormSchema.safeParse({ ...base, startsAt: "2026-12-14T09:30", endsAt: "2026-12-14T09:00" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["endsAt"]);
  });

  it("turns audit log dates into whole India days", () => {
    expect(istDateStart("2026-12-14")?.toISOString()).toBe("2026-12-13T18:30:00.000Z");
    expect(istDateEndExclusive("2026-12-14")?.toISOString()).toBe("2026-12-14T18:30:00.000Z");
    expect(istDateStart("2026-12")).toBeNull();
    expect(istDateEndExclusive(undefined)).toBeNull();
  });
});
