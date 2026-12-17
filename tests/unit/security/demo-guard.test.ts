import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Role } from "@/lib/domain/enums";
import type { Actor } from "@/server/auth/viewer";
import { DemoRestrictedError, SAMPLE_RECORD_REFUSAL } from "@/server/errors";
import { assertCanModerate, assertNotSampleAccount, assertSameDataRealm, SAMPLE_ACCOUNT_REFUSALS } from "@/server/security/demo-guard";

/** The data realm rules (docs/ARCHITECTURE.md §17) and the one exception for staff moderation. */

const ROOT = path.resolve(__dirname, "../../..");

/** Every .ts and .tsx file under `relative`, as repository paths. */
function sourceFiles(relative: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(path.join(ROOT, relative))) {
    const child = `${relative}/${entry}`;
    if (statSync(path.join(ROOT, child)).isDirectory()) files.push(...sourceFiles(child));
    else if (/\.(ts|tsx)$/.test(entry)) files.push(child);
  }
  return files;
}

/** Source without comments, so doc comments that name the guard do not count as uses. */
function code(relative: string): string {
  return readFileSync(path.join(ROOT, relative), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

function actor(role: Role, isDemo: boolean): Actor {
  return {
    id: "64b7f0c2a1b2c3d4e5f60701",
    role,
    fullName: "Test person",
    username: null,
    email: "person@example.com",
    emailVerified: true,
    emailVerificationAvailable: true,
    avatarUrl: null,
    status: "ACTIVE",
    isDemo,
    onboardingComplete: true,
    onboardingStep: 1,
    membership: {
      status: isDemo ? "DEMO" : "STAFF",
      hasAccess: true,
      plan: null,
      source: null,
      subscriptionId: null,
      periodEnd: null,
      cancelAtPeriodEnd: false,
      renewalDueSoon: false,
      pendingTransactionId: null,
    },
    supportView: null,
  };
}

const SAMPLE = { isDemo: true };
const GENUINE = { isDemo: false };

function refusal(check: () => void): string | null {
  try {
    check();
    return null;
  } catch (error) {
    if (error instanceof DemoRestrictedError) return error.message;
    throw error;
  }
}

describe("assertSameDataRealm", () => {
  it("lets each account act only within its own realm", () => {
    expect(refusal(() => assertSameDataRealm(actor("FREELANCER", false), GENUINE))).toBeNull();
    expect(refusal(() => assertSameDataRealm(actor("FREELANCER", true), SAMPLE))).toBeNull();
    expect(refusal(() => assertSameDataRealm(actor("CLIENT", false), SAMPLE))).toBe(SAMPLE_RECORD_REFUSAL);
    expect(refusal(() => assertSameDataRealm(actor("CLIENT", true), GENUINE))).toBe("This is a sample account, so it can only act on samples.");
  });

  it("explains refusals in sample wording, never with technical labels", () => {
    expect(SAMPLE_RECORD_REFUSAL).toBe("This is a sample that shows how FORGE works. You can browse it, but you can't act on it.");
    expect(new DemoRestrictedError().message).toBe(SAMPLE_RECORD_REFUSAL);
    const crossRealm = refusal(() => assertSameDataRealm(actor("FREELANCER", true), GENUINE)) ?? "";
    for (const message of [SAMPLE_RECORD_REFUSAL, crossRealm, ...Object.values(SAMPLE_ACCOUNT_REFUSALS)]) {
      expect(message).not.toMatch(/\b(demo|seeded|seed|batch|showcase|fake)\b/i);
    }
  });
});

describe("assertCanModerate", () => {
  it("lets real staff moderate samples and genuine records alike", () => {
    for (const role of ["ADMIN", "SUPER_ADMIN"] as const) {
      expect(refusal(() => assertCanModerate(actor(role, false), SAMPLE))).toBeNull();
      expect(refusal(() => assertCanModerate(actor(role, false), GENUINE))).toBeNull();
    }
  });

  it("keeps the realm rule for everyone else", () => {
    expect(refusal(() => assertCanModerate(actor("CLIENT", false), SAMPLE))).toBe(SAMPLE_RECORD_REFUSAL);
    expect(refusal(() => assertCanModerate(actor("FREELANCER", false), SAMPLE))).toBe(SAMPLE_RECORD_REFUSAL);
    // A sample staff account never reaches genuine records.
    expect(refusal(() => assertCanModerate(actor("ADMIN", true), GENUINE))).not.toBeNull();
    expect(refusal(() => assertCanModerate(actor("ADMIN", true), SAMPLE))).toBeNull();
  });

  it("is used only by the four staff moderation services, never for payments, memberships, disputes, roles, sessions or support view", () => {
    const callers = sourceFiles("src").filter((file) => file !== "src/server/security/demo-guard.ts" && /\bassertCanModerate\b/.test(code(file)));
    expect(callers.sort()).toEqual([
      "src/server/services/admin/jobs.ts",
      "src/server/services/admin/portfolio.ts",
      "src/server/services/admin/reviews.ts",
      "src/server/services/admin/users.ts",
    ]);
  });
});

describe("assertNotSampleAccount", () => {
  it("refuses sample accounts with the refusal for the action and lets real accounts through", () => {
    expect(refusal(() => assertNotSampleAccount({ isDemo: true }, "publishJob"))).toBe(SAMPLE_ACCOUNT_REFUSALS.publishJob);
    expect(refusal(() => assertNotSampleAccount({ isDemo: false }, "publishJob"))).toBeNull();
  });
});
