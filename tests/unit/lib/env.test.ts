import { describe, expect, it } from "vitest";
import {
  EnvValidationError,
  parseEnv,
  RAZORPAY_DEFAULT_API_BASE_URL,
  RAZORPAY_DEFAULT_CHECKOUT_URL,
} from "@/lib/env";

const base = {
  NODE_ENV: "development",
  APP_URL: "http://localhost:3000",
  MONGODB_URI: "mongodb://127.0.0.1:27018/forge?replicaSet=rs0",
  BETTER_AUTH_SECRET: "forge-test-fixture-secret-not-for-production-48c",
  CRON_SECRET: "forge-test-fixture-cron-secret-0001",
};

const testKeys = {
  RAZORPAY_KEY_ID: "rzp_test_fixture000000",
  RAZORPAY_KEY_SECRET: "fixture-key-secret",
  RAZORPAY_WEBHOOK_SECRET: "fixture-webhook-secret",
};

const productionBase = {
  ...base,
  NODE_ENV: "production",
  APP_URL: "https://forge.example.test",
  EMAIL_TRANSPORT: "resend",
  RESEND_API_KEY: "re_test_fixture_not_a_key",
  STORAGE_DRIVER: "s3",
  S3_BUCKET: "forge-test-fixture",
  S3_ACCESS_KEY: "fixture-access-key",
  S3_SECRET_KEY: "fixture-secret-key",
};

const simulator = {
  RAZORPAY_API_BASE_URL: "http://127.0.0.1:4010",
  RAZORPAY_CHECKOUT_URL: "http://127.0.0.1:4010/v1/checkout.js",
};

function problemsOf(source: Record<string, string>): string[] {
  try {
    parseEnv(source);
    return [];
  } catch (error) {
    if (error instanceof EnvValidationError) return error.problems;
    throw error;
  }
}

describe("Razorpay simulator overrides", () => {
  it("are accepted with test keys outside production", () => {
    expect(problemsOf({ ...base, ...testKeys, ...simulator })).toEqual([]);
  });

  it("are accepted for local production-build testing", () => {
    expect(
      problemsOf({ ...productionBase, ...testKeys, ...simulator, FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION: "true" }),
    ).toEqual([]);
  });

  it("are refused in a real production process", () => {
    const problems = problemsOf({ ...productionBase, ...testKeys, ...simulator });
    expect(problems.some((p) => p.includes("RAZORPAY_API_BASE_URL"))).toBe(true);
    expect(problems.some((p) => p.includes("RAZORPAY_CHECKOUT_URL"))).toBe(true);
  });

  it("are refused with live keys", () => {
    const problems = problemsOf({ ...base, ...testKeys, RAZORPAY_KEY_ID: "rzp_live_fixture000000", ...simulator });
    expect(problems.some((p) => p.includes("RAZORPAY_API_BASE_URL"))).toBe(true);
  });

  it("must be http(s) URLs", () => {
    const problems = problemsOf({ ...base, ...testKeys, RAZORPAY_API_BASE_URL: "javascript:alert(1)" });
    expect(problems.some((p) => p.includes("RAZORPAY_API_BASE_URL"))).toBe(true);
  });

  it("are not needed: defaults point at Razorpay", () => {
    expect(RAZORPAY_DEFAULT_API_BASE_URL).toBe("https://api.razorpay.com");
    expect(RAZORPAY_DEFAULT_CHECKOUT_URL).toBe("https://checkout.razorpay.com/v1/checkout.js");
  });
});
