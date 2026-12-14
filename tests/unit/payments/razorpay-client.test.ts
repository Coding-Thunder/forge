import { afterEach, describe, expect, it, vi } from "vitest";
import type { RazorpayConfig } from "@/lib/env";
import { RazorpayApiError, razorpayApi } from "@/server/payments/razorpay";

/** The provider boundary (§21): Basic auth, validated responses, failures mapped to safe errors. No network. */

const CONFIG: RazorpayConfig = {
  keyId: "rzp_test_UNITfixture0001",
  keySecret: "unit_fixture_secret",
  webhookSecret: "unit_fixture_webhook_secret",
  mode: "test",
  apiBaseUrl: "http://razorpay.invalid",
  checkoutUrl: "http://razorpay.invalid/v1/checkout.js",
  checkoutOpen: true,
};

const ORDER = { id: "order_UNIT0000000001", amount: 7_900, currency: "INR", receipt: "rcpt", status: "created", notes: [] };

function respond(status: number, body: unknown) {
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("razorpayApi", () => {
  it("creates orders with Basic auth and automatic capture", async () => {
    const fetchSpy = respond(200, ORDER);
    const order = await razorpayApi.createOrder({ amount: 7_900, currency: "INR", receipt: "rcpt", notes: { userId: "u1" } }, CONFIG);
    expect(order).toMatchObject({ id: ORDER.id, amount: 7_900, notes: {} });
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe("http://razorpay.invalid/v1/orders");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe(`Basic ${Buffer.from(`${CONFIG.keyId}:${CONFIG.keySecret}`).toString("base64")}`);
    expect(JSON.parse(String(init?.body))).toEqual({ amount: 7_900, currency: "INR", receipt: "rcpt", notes: { userId: "u1" }, payment_capture: true });
  });

  it("maps 401 to a not-configured error and never exposes the provider text", async () => {
    respond(401, { error: { code: "BAD_REQUEST_ERROR", description: "Authentication failed" } });
    const error = await razorpayApi.fetchOrder(ORDER.id, CONFIG).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(RazorpayApiError);
    expect(error).toMatchObject({ kind: "authentication", code: "PAYMENTS_NOT_CONFIGURED", httpStatus: 401, providerDescription: "Authentication failed" });
    expect((error as Error).message).not.toContain("Authentication failed");
  });

  it("maps client errors, missing records, provider errors and bad bodies", async () => {
    respond(400, { error: { code: "BAD_REQUEST_ERROR", description: "Only payments which have been authorized can be captured" } });
    await expect(razorpayApi.capturePayment("pay_UNIT0000000001", { amount: 100, currency: "INR" }, CONFIG)).rejects.toMatchObject({ kind: "rejected" });
    vi.restoreAllMocks();
    respond(404, { error: { description: "not found" } });
    await expect(razorpayApi.fetchPayment("pay_UNIT0000000001", CONFIG)).rejects.toMatchObject({ kind: "not_found" });
    vi.restoreAllMocks();
    respond(503, {});
    await expect(razorpayApi.fetchPayment("pay_UNIT0000000001", CONFIG)).rejects.toMatchObject({ kind: "provider", transient: true });
    vi.restoreAllMocks();
    respond(200, { id: "pay_UNIT0000000001", status: "stolen" });
    await expect(razorpayApi.fetchPayment("pay_UNIT0000000001", CONFIG)).rejects.toMatchObject({ kind: "invalid_response" });
  });

  it("maps network failures and timeouts", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    await expect(razorpayApi.fetchOrder(ORDER.id, CONFIG)).rejects.toMatchObject({ kind: "network", transient: true });
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockRejectedValue(Object.assign(new Error("timed out"), { name: "TimeoutError" }));
    await expect(razorpayApi.fetchOrder(ORDER.id, CONFIG)).rejects.toMatchObject({ kind: "timeout" });
  });

  it("refuses malformed ids before any request", async () => {
    const fetchSpy = respond(200, ORDER);
    await expect(razorpayApi.fetchOrder("../v1/payments", CONFIG)).rejects.toMatchObject({ kind: "rejected" });
    await expect(razorpayApi.fetchPayment("pay_1?x=1", CONFIG)).rejects.toBeInstanceOf(RazorpayApiError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses to call Razorpay without configuration", async () => {
    const fetchSpy = respond(200, ORDER);
    await expect(razorpayApi.fetchOrder(ORDER.id)).rejects.toMatchObject({ code: "PAYMENTS_NOT_CONFIGURED" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
