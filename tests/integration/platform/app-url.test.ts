import { beforeEach, describe, expect, it, vi } from "vitest";
import { absoluteUrl, env, resetEnvCache } from "@/lib/env";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { requestPasswordResetAction, signUpAction } from "@/server/actions/auth";
import { getAuth } from "@/server/auth/auth";
import { emailTemplates } from "@/server/email";
import { setupTestDatabase } from "../../helpers/db";
import { createPasswordUser, emailsTo, linkIn, requestFrom, TEST_PASSWORD, uniqueEmail } from "../auth/helpers";

/**
 * docs/ARCHITECTURE.md §28: one place for the domain. Everything that names
 * the site's address derives from APP_URL at runtime: Better Auth (baseURL,
 * trusted origins, secure cookies), the email verification and password-reset
 * links, invoice and other email links, metadataBase (and with it every
 * canonical URL), the sitemap, robots.txt and the default email sender.
 */

// next/font/google only works inside a Next.js build.
vi.mock("@/components/brand/fonts", () => ({ fontVariables: "" }));

setupTestDatabase();

const SITE = "https://forge.example.test";

beforeEach(() => {
  // Before Better Auth is first created in this file, so the instance is built from this APP_URL.
  vi.stubEnv("APP_URL", SITE);
  resetEnvCache();
});

describe("APP_URL is the only source of the site address", () => {
  it("configures Better Auth: base URL, trusted origin and secure cookies", async () => {
    const auth = await getAuth();
    expect(auth.options.baseURL).toBe(SITE);
    expect(auth.options.trustedOrigins).toEqual([SITE]);
    expect(auth.options.advanced?.useSecureCookies).toBe(true);
    expect((await auth.$context).baseURL).toBe(`${SITE}/api/auth`);
  });

  it("issues the session cookie as a __Secure- cookie with the Secure attribute", async () => {
    const user = await createPasswordUser();
    const auth = await getAuth();
    const result = await auth.api.signInEmail({ body: { email: user.email, password: TEST_PASSWORD }, returnHeaders: true });
    const session = result.headers.getSetCookie().find((cookie) => cookie.startsWith("__Secure-forge.session_token="));
    expect(session).toBeDefined();
    expect(session).toMatch(/;\s*Secure/i);
  });

  it("puts APP_URL in the email verification and password-reset links", async () => {
    requestFrom("203.0.113.60");
    const email = uniqueEmail("app-url");
    expect(
      await signUpAction({ fullName: "Kavya Menon", email, password: TEST_PASSWORD, confirmPassword: TEST_PASSWORD, acceptTerms: true }),
    ).toMatchObject({ ok: true });
    const [verification] = await emailsTo(email);
    const verifyLink = new URL(linkIn(verification!, "/api/auth/verify-email"));
    expect(verifyLink.origin).toBe(SITE);

    expect(await requestPasswordResetAction({ email })).toMatchObject({ ok: true });
    const reset = (await emailsTo(email)).find((message) => message.subject === "Reset your FORGE password");
    const resetLink = new URL(linkIn(reset!, "/reset-password/"));
    expect(resetLink.origin).toBe(SITE);
    expect(resetLink.pathname.startsWith("/api/auth/reset-password/")).toBe(true);
  });

  it("builds invoice and other email links with absoluteUrl", () => {
    const invoiceUrl = absoluteUrl("/invoices/6750a1b2c3d4e5f601234567");
    expect(invoiceUrl).toBe(`${SITE}/invoices/6750a1b2c3d4e5f601234567`);
    const receipt = emailTemplates.receipt({
      name: "Kavya Menon",
      invoiceNumber: "INV-2026-000001",
      description: "FORGE membership",
      amountMinor: 99_900,
      paidAt: "2026-12-15T10:00:00.000Z",
      invoiceUrl,
    });
    expect(receipt.text).toContain(invoiceUrl);
    // The footer link of every email is the site itself.
    expect(receipt.text).toContain(`${SITE}/`);
  });

  it("sets metadataBase, so canonical URLs resolve on APP_URL", async () => {
    const { generateMetadata } = await import("@/app/layout");
    const metadata = await generateMetadata();
    expect(metadata.metadataBase?.toString()).toBe(`${SITE}/`);
    expect(new URL("/pricing", metadata.metadataBase ?? undefined).toString()).toBe(`${SITE}/pricing`);
  });

  it("lists sitemap entries and the robots.txt sitemap on APP_URL", () => {
    const entries = sitemap();
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) expect(new URL(entry.url).origin, entry.url).toBe(SITE);
    expect(robots().sitemap).toBe(`${SITE}/sitemap.xml`);
  });

  it("derives the default email sender from the APP_URL host", () => {
    expect(env().EMAIL_FROM).toBe("FORGE <no-reply@forge.example.test>");
    vi.stubEnv("EMAIL_FROM", "FORGE <hello@mail.forge.example.test>");
    resetEnvCache();
    expect(env().EMAIL_FROM).toBe("FORGE <hello@mail.forge.example.test>");
  });
});
