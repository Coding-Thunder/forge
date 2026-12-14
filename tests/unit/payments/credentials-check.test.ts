import { afterEach, describe, expect, it, vi } from "vitest";
import { parseEnv, type ServerEnv } from "@/lib/env";
import { checkRazorpayTestCredentials } from "@/server/payments/credentials-check";

/** `pnpm razorpay:check`: one read-only call with test keys; live keys refused; no part of the keys printed. */

const SECRET = "unit_check_secret_value_0001";
const WEBHOOK_SECRET = "unit_check_webhook_secret_0001";

function testEnv(overrides: Record<string, string | undefined> = {}): ServerEnv {
  return parseEnv({ ...process.env, ...overrides });
}

const WITH_TEST_KEYS = {
  RAZORPAY_KEY_ID: "rzp_test_UNITcheck000001",
  RAZORPAY_KEY_SECRET: SECRET,
  RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
  RAZORPAY_API_BASE_URL: "http://razorpay-sim.invalid",
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("checkRazorpayTestCredentials", () => {
  it("reports missing keys without calling Razorpay", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const result = await checkRazorpayTestCredentials(testEnv());
    expect(result).toMatchObject({ outcome: "not-configured", exitCode: 1 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses live keys without calling Razorpay", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const result = await checkRazorpayTestCredentials(
      testEnv({ RAZORPAY_KEY_ID: "rzp_live_UNITcheck000001", RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET }),
    );
    expect(result).toMatchObject({ outcome: "live-keys-refused", exitCode: 2 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("accepts working test keys with GET /v1/orders?count=1", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ entity: "collection", count: 0, items: [] }), { status: 200 }));
    const result = await checkRazorpayTestCredentials(testEnv(WITH_TEST_KEYS));
    expect(result.outcome).toBe("accepted");
    expect(result.exitCode).toBe(0);
    expect(result.message).toContain("Razorpay test keys accepted");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe("http://razorpay-sim.invalid/v1/orders?count=1");
    expect(init?.method).toBe("GET");
    expect(result.message).not.toContain(SECRET);
    expect(result.message).not.toContain(WITH_TEST_KEYS.RAZORPAY_KEY_ID);
    expect(result.message).not.toContain(WITH_TEST_KEYS.RAZORPAY_KEY_ID.slice(-4));
    expect(result.message).not.toContain("rzp_test_");
  });

  it("reports rejected keys and unreachable hosts exactly, without secrets", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "BAD_REQUEST_ERROR", description: "Authentication failed" } }), { status: 401 }),
    );
    const rejected = await checkRazorpayTestCredentials(testEnv(WITH_TEST_KEYS));
    expect(rejected).toMatchObject({ outcome: "rejected", exitCode: 1 });
    expect(rejected.message).toContain("HTTP 401");
    expect(rejected.message).toContain("Authentication failed");
    expect(rejected.message).not.toContain(SECRET);

    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    const unreachable = await checkRazorpayTestCredentials(testEnv(WITH_TEST_KEYS));
    expect(unreachable).toMatchObject({ outcome: "unreachable", exitCode: 1 });
    expect(unreachable.message).toContain("razorpay-sim.invalid");
    for (const message of [rejected.message, unreachable.message]) {
      expect(message).not.toContain(WITH_TEST_KEYS.RAZORPAY_KEY_ID);
      expect(message).not.toContain(WITH_TEST_KEYS.RAZORPAY_KEY_ID.slice(-4));
    }
  });
});
