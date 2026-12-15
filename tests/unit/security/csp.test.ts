import { afterEach, describe, expect, it, vi } from "vitest";
import { parseEnv, resetEnvCache } from "@/lib/env";
import { buildContentSecurityPolicy, contentSecurityPolicy } from "@/server/security/csp";

const base = {
  NODE_ENV: "production",
  APP_URL: "https://forge.example.test",
  MONGODB_URI: "mongodb://127.0.0.1:27018/forge?replicaSet=rs0",
  BETTER_AUTH_SECRET: "forge-test-fixture-secret-not-for-production-48c",
  CRON_SECRET: "forge-test-fixture-cron-secret-0001",
  EMAIL_TRANSPORT: "resend",
  RESEND_API_KEY: "re_test_fixture_not_a_key",
  STORAGE_DRIVER: "s3",
  S3_BUCKET: "forge-test-fixture",
  S3_PUBLIC_URL: "https://cdn.forge.example.test",
  S3_ACCESS_KEY: "fixture-access-key",
  S3_SECRET_KEY: "fixture-secret-key",
};

/** A local production build pointed at the Playwright Razorpay simulator. */
const localProductionWithSimulator = {
  ...base,
  FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION: "true",
  APP_URL: "http://127.0.0.1:3200",
  EMAIL_TRANSPORT: "outbox",
  STORAGE_DRIVER: "local",
  RAZORPAY_KEY_ID: "rzp_test_fixture000000",
  RAZORPAY_KEY_SECRET: "fixture-key-secret",
  RAZORPAY_WEBHOOK_SECRET: "fixture-webhook-secret",
  RAZORPAY_API_BASE_URL: "http://127.0.0.1:4010",
  RAZORPAY_CHECKOUT_URL: "http://127.0.0.1:4010/v1/checkout.js",
};

function directives(policy: string): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const part of policy.split(";")) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) result.set(name, values);
  }
  return result;
}

function directive(policy: string, name: string): string[] {
  const values = directives(policy).get(name);
  if (!values) throw new Error(`No ${name} directive in: ${policy}`);
  return values;
}

describe("buildContentSecurityPolicy", () => {
  it("allows the app, Razorpay Checkout and nothing else in real production", () => {
    const policy = buildContentSecurityPolicy(parseEnv(base));
    expect(directive(policy, "default-src")).toEqual(["'self'"]);
    expect(directive(policy, "script-src")).toEqual(["'self'", "'unsafe-inline'", "https://checkout.razorpay.com"]);
    expect(directive(policy, "style-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(directive(policy, "img-src")).toEqual(["'self'", "data:", "blob:", "https://cdn.forge.example.test", "https://*.razorpay.com"]);
    expect(directive(policy, "font-src")).toEqual(["'self'", "data:"]);
    expect(directive(policy, "connect-src")).toEqual([
      "'self'",
      "https://api.razorpay.com",
      "https://lumberjack.razorpay.com",
      "https://checkout.razorpay.com",
    ]);
    expect(directive(policy, "frame-src")).toEqual(["https://api.razorpay.com", "https://checkout.razorpay.com"]);
    expect(directive(policy, "object-src")).toEqual(["'none'"]);
    expect(directive(policy, "base-uri")).toEqual(["'self'"]);
    expect(directive(policy, "form-action")).toEqual(["'self'"]);
    expect(directive(policy, "frame-ancestors")).toEqual(["'none'"]);
    expect(policy).not.toMatch(/unsafe-eval|\*(?!\.razorpay\.com)/);
  });

  it("allows images from the storage public URL origin only (no path)", () => {
    const policy = buildContentSecurityPolicy(parseEnv({ ...base, S3_PUBLIC_URL: "https://files.forge.example.test/uploads/public" }));
    expect(directive(policy, "img-src")).toContain("https://files.forge.example.test");
    expect(policy).not.toContain("/uploads/public");
  });

  it("allows the configured Razorpay simulator in a local production build", () => {
    const policy = buildContentSecurityPolicy(parseEnv(localProductionWithSimulator));
    expect(directive(policy, "script-src")).toEqual(["'self'", "'unsafe-inline'", "http://127.0.0.1:4010"]);
    expect(directive(policy, "connect-src")).toEqual([
      "'self'",
      "https://api.razorpay.com",
      "https://lumberjack.razorpay.com",
      "http://127.0.0.1:4010",
    ]);
    expect(directive(policy, "frame-src")).toEqual(["https://api.razorpay.com", "https://checkout.razorpay.com", "http://127.0.0.1:4010"]);
  });

  it("never lists a source twice", () => {
    for (const source of [base, localProductionWithSimulator]) {
      for (const [name, values] of directives(buildContentSecurityPolicy(parseEnv(source)))) {
        expect(new Set(values).size, name).toBe(values.length);
      }
    }
  });
});

describe("contentSecurityPolicy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetEnvCache();
  });

  function stub(source: Record<string, string>): void {
    for (const [key, value] of Object.entries(source)) vi.stubEnv(key, value);
    resetEnvCache();
  }

  it("is set in real production and in local production builds", () => {
    stub(base);
    expect(contentSecurityPolicy()).toBe(buildContentSecurityPolicy(parseEnv(base)));
    vi.unstubAllEnvs();
    stub(localProductionWithSimulator);
    expect(contentSecurityPolicy()).toContain("script-src 'self' 'unsafe-inline' http://127.0.0.1:4010");
  });

  it("is not set in development or tests (next dev needs eval for Fast Refresh)", () => {
    expect(contentSecurityPolicy()).toBeNull();
    stub({ NODE_ENV: "development" });
    expect(contentSecurityPolicy()).toBeNull();
  });

  it("follows a changed environment", () => {
    stub(base);
    expect(contentSecurityPolicy()).not.toContain("files.forge.example.test");
    stub({ S3_PUBLIC_URL: "https://files.forge.example.test" });
    expect(contentSecurityPolicy()).toContain("https://files.forge.example.test");
  });
});
