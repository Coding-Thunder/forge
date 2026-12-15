import { describe, expect, it } from "vitest";
import { env, type ServerEnv } from "@/lib/env";
import { isTestModeVisible } from "@/server/services/analytics/shared";

/**
 * When the admin console shows Razorpay test-mode figures next to the live
 * ones (§21): always outside a real production deployment, and in one only
 * while test-mode records exist. The environments are built from the parsed
 * test environment, so nothing outside this process changes.
 */

function deployment(allowDevServices: boolean): ServerEnv {
  return { ...env(), NODE_ENV: "production", FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION: allowDevServices };
}

describe("isTestModeVisible", () => {
  it("always shows test mode outside a real production deployment", () => {
    expect(isTestModeVisible(0)).toBe(true);
    expect(isTestModeVisible(3)).toBe(true);
    // A local production build used for testing (dev services allowed) is not a real deployment.
    expect(isTestModeVisible(0, deployment(true))).toBe(true);
  });

  it("shows test mode in a real production deployment only while test-mode records exist", () => {
    expect(isTestModeVisible(0, deployment(false))).toBe(false);
    expect(isTestModeVisible(1, deployment(false))).toBe(true);
  });
});
