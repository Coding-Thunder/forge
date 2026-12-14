// What: shared helpers for the Vitest tests of the E2E harness: an in-process Razorpay simulator on an ephemeral port with a local webhook receiver, and small HTTP helpers.
// Inputs: optional simulator config overrides (the fixture test keys by default).
// Outputs: { url, sim, client, receiver, close() }, raw HTTP calls returning { status, headers, body }, Basic auth headers and an independent HMAC.
import { createHmac } from "node:crypto";
import { request as httpRequest } from "node:http";
import { createSimulatorServer, type SimulatorConfig, type SimulatorServer } from "../../e2e/razorpay-sim/server";
import type { OrderEntity } from "../../e2e/razorpay-sim/state";
import { E2E_RAZORPAY_KEY_ID, E2E_RAZORPAY_KEY_SECRET } from "../../e2e/support/constants";
import { SimulatorClient } from "../../e2e/support/sim-client";
import { startWebhookReceiver, type WebhookReceiver } from "../../e2e/support/webhook-receiver";

export interface RunningSimulator {
  url: string;
  sim: SimulatorServer;
  client: SimulatorClient;
  receiver: WebhookReceiver;
  /** Webhook URL of the receiver (the simulator's startup default in these tests). */
  webhookUrl: string;
  close(): Promise<void>;
}

export async function startSimulator(config: SimulatorConfig = {}): Promise<RunningSimulator> {
  const receiver = await startWebhookReceiver();
  const webhookUrl = `${receiver.url}/api/webhooks/razorpay`;
  const sim = createSimulatorServer({ port: 0, webhookUrl, ...config });
  const { url } = await sim.listen();
  return {
    url,
    sim,
    client: new SimulatorClient(url),
    receiver,
    webhookUrl,
    async close() {
      await sim.close();
      await receiver.close();
    },
  };
}

export interface HttpResult {
  status: number;
  headers: Headers;
  body: unknown;
  text: string;
}

export async function http(url: string, init: RequestInit = {}): Promise<HttpResult> {
  const response = await fetch(url, init);
  const text = await response.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, headers: response.headers, body, text };
}

/**
 * A request through node:http, for headers fetch may not let a caller set the
 * way a browser does (Origin, Access-Control-Request-*).
 */
export function rawRequest(url: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(url, { method: options.method ?? "GET", headers: options.headers }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        const headers = new Headers();
        for (const [name, value] of Object.entries(response.headers)) {
          if (typeof value === "string") headers.set(name, value);
          else if (Array.isArray(value)) headers.set(name, value.join(", "));
        }
        let body: unknown = text;
        try {
          body = text ? JSON.parse(text) : null;
        } catch {
          body = text;
        }
        resolve({ status: response.statusCode ?? 0, headers, body, text });
      });
      response.on("error", reject);
    });
    request.on("error", reject);
    request.end(options.body);
  });
}

export function basicAuth(keyId: string = E2E_RAZORPAY_KEY_ID, keySecret: string = E2E_RAZORPAY_KEY_SECRET): string {
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
}

/** POST JSON with the fixture Basic auth (REST API). */
export function restPost(base: string, path: string, body: unknown, auth: string = basicAuth()): Promise<HttpResult> {
  return http(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: auth },
    body: JSON.stringify(body),
  });
}

export function restGet(base: string, path: string, auth: string = basicAuth()): Promise<HttpResult> {
  return http(`${base}${path}`, { headers: { Authorization: auth } });
}

/** POST JSON without credentials, like checkout.js and the control endpoints. */
export function browserPost(base: string, path: string, body: unknown, headers: Record<string, string> = {}): Promise<HttpResult> {
  return http(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

/** Hex HMAC-SHA256, computed here independently of the simulator's signatures.ts. */
export function independentHmac(secret: string, data: string): string {
  return createHmac("sha256", secret).update(data).digest("hex");
}

/** What checkout.js sends for an order (the right key and amount unless overridden). */
export function checkoutBody(order: OrderEntity, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    key_id: E2E_RAZORPAY_KEY_ID,
    order_id: order.id,
    amount: order.amount,
    currency: order.currency,
    email: "payer@e2e.forge.test",
    contact: "+919000000001",
    description: "Unit test payment",
    notes: null,
    ...overrides,
  };
}

/** Pays an order through the Checkout endpoint (what the modal's buttons do). */
export async function pay(base: string, order: OrderEntity, outcome: "success" | "fail" | "invalid_signature" | "pending", overrides: Record<string, unknown> = {}): Promise<HttpResult> {
  return browserPost(base, "/v1/checkout/pay", { ...checkoutBody(order, overrides), outcome });
}

export function errorOf(result: HttpResult): { code: string; description: string; field?: string; source: string; step: string; reason: string; metadata: unknown } {
  const body = result.body as { error?: unknown };
  if (!body || typeof body !== "object" || !body.error) throw new Error(`Expected a Razorpay error body, got ${result.text}`);
  return body.error as ReturnType<typeof errorOf>;
}
