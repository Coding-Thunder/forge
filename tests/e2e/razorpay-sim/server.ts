// What: the Razorpay simulator for FORGE's E2E tests: Razorpay's REST API (orders, payments, capture, refunds) with Basic auth, Standard Checkout (checkout.js), signed webhooks and test-only control endpoints.
// Inputs: createSimulatorServer(config), or the CLI (`pnpm exec tsx tests/e2e/razorpay-sim/server.ts`) with SIM_PORT, SIM_KEY_ID, SIM_KEY_SECRET, SIM_WEBHOOK_SECRET, SIM_WEBHOOK_URL (fixture defaults).
// Outputs: an HTTP server on 127.0.0.1 only (default port 4010); refuses to start unless the key id starts with rzp_test_.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import {
  E2E_RAZORPAY_KEY_ID,
  E2E_RAZORPAY_KEY_SECRET,
  E2E_RAZORPAY_WEBHOOK_SECRET,
  SIM_ACCOUNT_ID,
  SIM_DEFAULT_PORT,
  SIM_DEFAULT_WEBHOOK_URL,
  SIM_HOST,
} from "../support/constants";
import { checkoutScript, simulatorBaseUrl } from "./checkout-script";
import { authenticationError, RazorpayApiError, validationError } from "./errors";
import { checkoutSignature, forgedSignature, signaturesMatch } from "./signatures";
import {
  randomId,
  SimulatorState,
  type CheckoutOutcome,
  type Collection,
  type OrderEntity,
  type PaymentEntity,
  type PaymentFailure,
} from "./state";
import { testPageHtml } from "./test-page";
import {
  parseCapture,
  parseCheckoutOutcome,
  parseCheckoutRequest,
  parseCreateOrder,
  parseRefund,
  parseRequestBody,
  type CheckoutRequest,
  type RequestBody,
} from "./validation";
import {
  parseSettingsPatch,
  WebhookDispatcher,
  WebhookSettingsStore,
  type SimEvent,
  type WebhookScope,
  type WebhookSettings,
} from "./webhooks";

export interface SimulatorConfig {
  /** Default 4010; 0 picks a free port (tests). */
  port?: number;
  keyId?: string;
  keySecret?: string;
  webhookSecret?: string;
  webhookUrl?: string;
  accountId?: string;
  /** Initial delivery settings (restored by POST /sim/reset). */
  webhookMode?: WebhookSettings["webhookMode"];
  duplicateDeliveries?: number;
  webhookDelayMs?: number;
  autoCapture?: boolean;
  log?: (line: string) => void;
  fetchImpl?: typeof fetch;
}

export interface ResolvedSimulatorConfig {
  host: string;
  port: number;
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  accountId: string;
  defaults: WebhookSettings;
}

export interface SimulatorServer {
  readonly config: ResolvedSimulatorConfig;
  readonly state: SimulatorState;
  readonly webhooks: WebhookDispatcher;
  readonly settings: WebhookSettingsStore;
  readonly server: Server;
  /** Starts listening on 127.0.0.1; resolves with the bound port and base URL. */
  listen(): Promise<{ port: number; url: string }>;
  /** Base URL after listen(). */
  url(): string;
  /** Resolves when no webhook delivery is in flight. */
  idle(): Promise<void>;
  close(): Promise<void>;
}

const MAX_BODY_BYTES = 1024 * 1024;

const PAYMENT_FAILURE: PaymentFailure = {
  code: "BAD_REQUEST_ERROR",
  description: "Payment failed because the bank declined it (simulated failure).",
  source: "bank",
  step: "payment_authorization",
  reason: "payment_failed",
};

/** Validates the configuration. Throws unless the key id is a Razorpay TEST key. */
export function resolveSimulatorConfig(config: SimulatorConfig = {}): ResolvedSimulatorConfig {
  const keyId = config.keyId ?? E2E_RAZORPAY_KEY_ID;
  const keySecret = config.keySecret ?? E2E_RAZORPAY_KEY_SECRET;
  const webhookSecret = config.webhookSecret ?? E2E_RAZORPAY_WEBHOOK_SECRET;
  const port = config.port ?? SIM_DEFAULT_PORT;
  if (!keyId.startsWith("rzp_test_")) {
    throw new Error("The Razorpay simulator only runs with test key ids (rzp_test_...). Refusing to start.");
  }
  if (!keySecret) throw new Error("The Razorpay simulator needs a key secret.");
  if (!webhookSecret) throw new Error("The Razorpay simulator needs a webhook secret.");
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error("SIM_PORT must be a port number (0-65535).");
  const defaults: WebhookSettings = {
    webhookUrl: SIM_DEFAULT_WEBHOOK_URL,
    webhookMode: "immediate",
    duplicateDeliveries: 1,
    webhookDelayMs: 0,
    autoCapture: true,
  };
  const patch = parseSettingsPatch({
    webhookUrl: config.webhookUrl,
    webhookMode: config.webhookMode,
    duplicateDeliveries: config.duplicateDeliveries,
    webhookDelayMs: config.webhookDelayMs,
    autoCapture: config.autoCapture,
  });
  return {
    host: SIM_HOST,
    port,
    keyId,
    keySecret,
    webhookSecret,
    accountId: config.accountId ?? SIM_ACCOUNT_ID,
    defaults: { ...defaults, ...patch },
  };
}

/** CLI configuration from SIM_* variables (fixture defaults when unset). */
export function simulatorConfigFromEnv(source: Record<string, string | undefined>): SimulatorConfig {
  const port = source.SIM_PORT?.trim();
  return {
    port: port ? Number(port) : SIM_DEFAULT_PORT,
    keyId: source.SIM_KEY_ID?.trim() || E2E_RAZORPAY_KEY_ID,
    keySecret: source.SIM_KEY_SECRET?.trim() || E2E_RAZORPAY_KEY_SECRET,
    webhookSecret: source.SIM_WEBHOOK_SECRET?.trim() || E2E_RAZORPAY_WEBHOOK_SECRET,
    webhookUrl: source.SIM_WEBHOOK_URL?.trim() || SIM_DEFAULT_WEBHOOK_URL,
  };
}

// HTTP plumbing ---------------------------------------------------------------------

interface RequestContext {
  req: IncomingMessage;
  url: URL;
  params: Record<string, string>;
  body: RequestBody;
}

type Reply =
  | { kind: "json"; status: number; body: unknown }
  | { kind: "raw"; status: number; contentType: string; body: string };

interface Route {
  method: "GET" | "POST";
  pattern: RegExp;
  keys: string[];
  /** REST API routes need Basic auth with the key id and secret. */
  auth: boolean;
  /** Browser-facing routes answer CORS (checkout script, checkout calls, control endpoints, health). */
  cors: boolean;
  handler: (context: RequestContext) => Reply | Promise<Reply>;
}

function json(status: number, body: unknown): Reply {
  return { kind: "json", status, body };
}

function compile(path: string): { pattern: RegExp; keys: string[] } {
  const keys: string[] = [];
  const source = path
    .split("/")
    .map((segment) => {
      if (segment.startsWith(":")) {
        keys.push(segment.slice(1));
        return "([^/]+)";
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");
  return { pattern: new RegExp(`^${source}$`), keys };
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new RazorpayApiError(413, "The request body is too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function corsHeaders(req: IncomingMessage): Record<string, string> {
  const origin = req.headers.origin;
  if (!origin) return {};
  const requested = req.headers["access-control-request-headers"];
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": typeof requested === "string" && requested ? requested : "Content-Type",
    "Access-Control-Max-Age": "600",
    ...(req.headers["access-control-request-private-network"] === "true"
      ? { "Access-Control-Allow-Private-Network": "true" }
      : {}),
    Vary: "Origin, Access-Control-Request-Headers",
  };
}

function send(res: ServerResponse, reply: Reply, extraHeaders: Record<string, string>): void {
  const isJson = reply.kind === "json";
  const payload = isJson ? JSON.stringify(reply.body) : reply.body;
  res.writeHead(reply.status, {
    "Content-Type": isJson ? "application/json; charset=utf-8" : reply.contentType,
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(payload),
    ...extraHeaders,
  });
  res.end(payload);
}

function collection<T>(items: T[]): Collection<T> {
  return { entity: "collection", count: items.length, items };
}

function hasBasicAuth(req: IncomingMessage, keyId: string, keySecret: string): boolean {
  const header = req.headers.authorization ?? "";
  const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(header.trim());
  if (!match?.[1]) return false;
  const decoded = Buffer.from(match[1], "base64").toString("utf8");
  const separator = decoded.indexOf(":");
  if (separator === -1) return false;
  const idMatches = signaturesMatch(keyId, decoded.slice(0, separator));
  const secretMatches = signaturesMatch(keySecret, decoded.slice(separator + 1));
  return idMatches && secretMatches;
}

function scopeFrom(value: unknown): WebhookScope | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const scope: WebhookScope = {};
  if (typeof raw.orderId === "string" && raw.orderId) scope.orderId = raw.orderId;
  if (typeof raw.email === "string" && raw.email) scope.email = raw.email.trim().toLowerCase();
  return scope.orderId || scope.email ? scope : undefined;
}

function optionalQuery(url: URL, name: string): string | undefined {
  const value = url.searchParams.get(name);
  return value === null || value === "" ? undefined : value;
}

// The simulator -----------------------------------------------------------------------

export function createSimulatorServer(input: SimulatorConfig = {}): SimulatorServer {
  const config = resolveSimulatorConfig(input);
  const log = input.log ?? (() => undefined);
  const state = new SimulatorState();
  const settings = new WebhookSettingsStore(config.defaults);
  const webhooks = new WebhookDispatcher({
    webhookSecret: config.webhookSecret,
    accountId: config.accountId,
    settings,
    fetchImpl: input.fetchImpl,
    log,
  });
  let boundPort: number | null = null;

  const settingsFor = (payment: PaymentEntity): WebhookSettings =>
    settings.resolve({ orderId: payment.order_id, email: payment.email.toLowerCase() });

  // Payment transitions (each emits the events Razorpay would) ------------------------

  function capture(payment: PaymentEntity, amount?: { amount: number; currency: string }): void {
    const order = state.order(payment.order_id);
    const wasPaid = order.status === "paid";
    state.capturePayment(payment, amount);
    webhooks.emit("payment.captured", { payment });
    if (!wasPaid && order.status === "paid") webhooks.emit("order.paid", { payment, order });
  }

  function authorize(payment: PaymentEntity): void {
    state.authorizePayment(payment);
    webhooks.emit("payment.authorized", { payment });
    if (settingsFor(payment).autoCapture) capture(payment);
  }

  function fail(payment: PaymentEntity, description?: string): PaymentFailure {
    const failure = { ...PAYMENT_FAILURE, ...(description ? { description } : {}) };
    state.failPayment(payment, failure);
    webhooks.emit("payment.failed", { payment });
    return failure;
  }

  // Checkout -------------------------------------------------------------------------

  function checkoutOrder(request: CheckoutRequest): OrderEntity {
    if (!signaturesMatch(config.keyId, request.keyId)) {
      throw new RazorpayApiError(401, "The api key provided is invalid", { field: "key", source: "NA", step: "NA", reason: "NA" });
    }
    const order = state.order(request.orderId);
    if (order.status === "paid") throw new RazorpayApiError(400, "This order has already been paid", { field: "order_id" });
    if (request.amount !== null && request.amount !== order.amount) {
      throw validationError("amount", `The amount (${request.amount}) does not match the order amount (${order.amount}).`);
    }
    if (request.currency !== null && request.currency !== order.currency) {
      throw validationError("currency", `The currency (${request.currency}) does not match the order currency (${order.currency}).`);
    }
    return order;
  }

  function withCheckoutLog<T>(
    action: "session" | CheckoutOutcome,
    request: CheckoutRequest | null,
    run: () => { result: T; paymentId: string | null },
  ): T {
    try {
      const { result, paymentId } = run();
      state.recordCheckout({ orderId: request?.orderId ?? null, action, accepted: true, paymentId, email: request?.email ?? null, error: null });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      state.recordCheckout({ orderId: request?.orderId ?? null, action, accepted: false, paymentId: null, email: request?.email ?? null, error: message });
      throw error;
    }
  }

  function checkoutSession(body: RequestBody): Reply {
    const request = parseCheckoutRequest(body);
    return withCheckoutLog("session", request, () => {
      const order = checkoutOrder(request);
      return {
        paymentId: null,
        result: json(200, {
          order: { id: order.id, amount: order.amount, currency: order.currency, status: order.status, receipt: order.receipt },
          test_mode: true,
        }),
      };
    });
  }

  function checkoutPay(body: RequestBody): Reply {
    const request = parseCheckoutRequest(body);
    const outcome = parseCheckoutOutcome(body);
    return withCheckoutLog(outcome, request, () => {
      const order = checkoutOrder(request);
      if (outcome === "invalid_signature") {
        // A forged client-side success: the payment does not exist and the
        // signature is wrong. Nothing is stored and no webhook is sent.
        let fakePaymentId = randomId("pay");
        while (state.payments.has(fakePaymentId)) fakePaymentId = randomId("pay");
        return {
          paymentId: null,
          result: json(200, {
            outcome,
            razorpay_payment_id: fakePaymentId,
            razorpay_order_id: order.id,
            razorpay_signature: forgedSignature(`${order.id}|${fakePaymentId}`),
          }),
        };
      }
      const payment = state.createPayment(order, {
        email: request.email,
        contact: request.contact,
        description: request.description,
        notes: request.notes,
      });
      if (outcome === "pending") return { paymentId: payment.id, result: json(200, { outcome, payment_id: payment.id }) };
      if (outcome === "fail") {
        const failure = fail(payment);
        return {
          paymentId: payment.id,
          result: json(200, { outcome, error: { ...failure, metadata: { order_id: order.id, payment_id: payment.id } } }),
        };
      }
      authorize(payment);
      return {
        paymentId: payment.id,
        result: json(200, {
          outcome,
          razorpay_payment_id: payment.id,
          razorpay_order_id: order.id,
          razorpay_signature: checkoutSignature(config.keySecret, order.id, payment.id),
        }),
      };
    });
  }

  // State view -----------------------------------------------------------------------

  function eventView(event: SimEvent): SimEvent {
    return structuredClone(event);
  }

  function stateView(url: URL): unknown {
    const filter = {
      orderId: optionalQuery(url, "orderId"),
      paymentId: optionalQuery(url, "paymentId"),
      email: optionalQuery(url, "email"),
    };
    const snapshot = state.snapshot(filter);
    const filtered = Boolean(filter.orderId || filter.paymentId || filter.email);
    const orderIds = new Set(snapshot.orders.map((order) => order.id));
    const paymentIds = new Set(snapshot.payments.map((payment) => payment.id));
    const events = webhooks.events.filter(
      (event) =>
        !filtered ||
        (event.paymentId !== null && paymentIds.has(event.paymentId)) ||
        (event.orderId !== null && orderIds.has(event.orderId) && !filter.paymentId),
    );
    const eventIds = new Set(events.map((event) => event.id));
    const deliveries = webhooks.deliveries.filter((delivery) => !filtered || eventIds.has(delivery.eventId));
    return {
      config: settings.view(),
      ...snapshot,
      events: events.map(eventView),
      deliveries: deliveries.map((delivery) => ({ ...delivery })),
    };
  }

  // Routes ---------------------------------------------------------------------------

  const routes: Route[] = [];
  const add = (method: Route["method"], path: string, options: { auth: boolean; cors: boolean }, handler: Route["handler"]) => {
    routes.push({ method, ...compile(path), ...options, handler });
  };
  const rest = { auth: true, cors: false };
  const browser = { auth: false, cors: true };

  add("GET", "/health", browser, () =>
    json(200, { status: "ok", service: "razorpay-simulator", mode: "test", keyId: config.keyId }),
  );

  add("GET", "/v1/checkout.js", browser, ({ req }) => ({
    kind: "raw",
    status: 200,
    contentType: "application/javascript; charset=utf-8",
    body: checkoutScript(simulatorBaseUrl(req.headers.host, `${config.host}:${boundPort ?? config.port}`)),
  }));
  add("POST", "/v1/checkout/session", browser, ({ body }) => checkoutSession(body));
  add("POST", "/v1/checkout/pay", browser, ({ body }) => checkoutPay(body));

  add("POST", "/v1/orders", rest, ({ body }) => json(200, state.createOrder(parseCreateOrder(body))));
  add("GET", "/v1/orders/:id", rest, ({ params }) => json(200, structuredClone(state.order(params.id ?? ""))));
  add("GET", "/v1/orders/:id/payments", rest, ({ params }) => json(200, collection(state.orderPayments(params.id ?? ""))));
  add("GET", "/v1/payments/:id", rest, ({ params }) => json(200, structuredClone(state.payment(params.id ?? ""))));
  add("POST", "/v1/payments/:id/capture", rest, ({ params, body }) => {
    const payment = state.payment(params.id ?? "");
    capture(payment, parseCapture(body));
    return json(200, structuredClone(payment));
  });
  add("POST", "/v1/payments/:id/refund", rest, ({ params, body }) => {
    const payment = state.payment(params.id ?? "");
    const refund = state.refundPayment(payment, parseRefund(body));
    webhooks.emit("refund.processed", { payment, refund });
    return json(200, structuredClone(refund));
  });
  add("GET", "/v1/payments/:id/refunds", rest, ({ params }) => json(200, collection(state.paymentRefunds(params.id ?? ""))));
  add("GET", "/v1/refunds/:id", rest, ({ params }) => json(200, structuredClone(state.refund(params.id ?? ""))));

  add("POST", "/sim/reset", browser, () => {
    state.reset();
    webhooks.reset();
    settings.reset();
    return json(200, { ok: true, config: settings.view() });
  });
  add("GET", "/sim/config", browser, () => json(200, settings.view()));
  add("POST", "/sim/config", browser, ({ body }) => {
    const scope = scopeFrom(body.scope);
    if (body.clear === true) {
      if (!scope) throw validationError("scope", "clear needs a scope ({ orderId } or { email })");
      settings.clearScope(scope);
    } else {
      settings.update(parseSettingsPatch(body), scope);
    }
    return json(200, settings.view());
  });
  add("GET", "/sim/state", browser, ({ url }) => json(200, stateView(url)));
  add("POST", "/sim/payments/:id/complete", browser, ({ params }) => {
    const payment = state.payment(params.id ?? "");
    if (payment.status !== "created" && payment.status !== "authorized") {
      throw new RazorpayApiError(400, `Only created or authorized payments can be completed (this one is ${payment.status}).`);
    }
    if (payment.status === "created") {
      state.authorizePayment(payment);
      webhooks.emit("payment.authorized", { payment });
    }
    capture(payment);
    return json(200, structuredClone(payment));
  });
  add("POST", "/sim/payments/:id/fail", browser, ({ params, body }) => {
    const payment = state.payment(params.id ?? "");
    fail(payment, typeof body.description === "string" && body.description ? body.description : undefined);
    return json(200, structuredClone(payment));
  });
  add("POST", "/sim/webhooks/flush", browser, async ({ body }) => {
    const deliveries = await webhooks.flush(scopeFrom(body));
    return json(200, { deliveries });
  });
  add("POST", "/sim/webhooks/forge", browser, async ({ body }) => {
    const paymentId = typeof body.paymentId === "string" ? body.paymentId : null;
    const payment = paymentId ? state.payment(paymentId) : null;
    const orderId = typeof body.orderId === "string" ? body.orderId : (payment?.order_id ?? null);
    const order = orderId ? state.order(orderId) : null;
    let url: string | null = null;
    if (body.url !== undefined) url = parseSettingsPatch({ webhookUrl: body.url }).webhookUrl ?? null;
    const delivery = await webhooks.forge({
      event: typeof body.event === "string" && body.event ? body.event : "payment.captured",
      payment,
      order,
      body: body.body,
      url,
    });
    return json(200, { delivery });
  });
  add("POST", "/sim/webhooks/:eventId/replay", browser, async ({ params }) => {
    const delivery = await webhooks.replay(params.eventId ?? "");
    return json(200, { delivery });
  });
  add("GET", "/sim/test-page", browser, ({ url }) => {
    const orderId = optionalQuery(url, "orderId");
    if (!orderId) throw validationError("orderId", "Pass ?orderId=<an order id created with POST /v1/orders>");
    const order = state.orders.get(orderId);
    const amountParam = optionalQuery(url, "amount");
    const options: Record<string, unknown> = {
      key: optionalQuery(url, "key") ?? config.keyId,
      amount: amountParam !== undefined ? amountParam : (order?.amount ?? null),
      currency: optionalQuery(url, "currency") ?? order?.currency ?? "INR",
      name: optionalQuery(url, "name") ?? "FORGE (simulator test page)",
      description: optionalQuery(url, "description") ?? "Simulator test payment",
      order_id: orderId,
      prefill: { email: optionalQuery(url, "email") ?? "", contact: optionalQuery(url, "contact") ?? "" },
      notes: {},
      theme: { color: "#d4471d" },
      modal: { escape: optionalQuery(url, "escape") !== "0" },
    };
    return {
      kind: "raw",
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: testPageHtml({ orderId, options, autoOpen: optionalQuery(url, "autoOpen") !== "0" }),
    };
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", `http://${config.host}`);
    const pathMatches = routes.filter((route) => route.pattern.test(url.pathname));
    const cors = pathMatches.some((route) => route.cors) ? corsHeaders(req) : {};
    if (req.method === "OPTIONS") {
      if (pathMatches.length === 0) {
        send(res, json(404, new RazorpayApiError(404, "The requested URL was not found on the server.").toBody()), {});
        return;
      }
      res.writeHead(204, { ...cors, "Content-Length": "0" });
      res.end();
      return;
    }
    const route = pathMatches.find((candidate) => candidate.method === req.method);
    try {
      if (!route) {
        const status = pathMatches.length > 0 ? 405 : 404;
        const message = status === 405 ? "The requested method is not allowed for this URL." : "The requested URL was not found on the server.";
        throw new RazorpayApiError(status, message);
      }
      if (route.auth && !hasBasicAuth(req, config.keyId, config.keySecret)) throw authenticationError();
      const raw = req.method === "POST" ? await readBody(req) : "";
      const body = parseRequestBody(raw, req.headers["content-type"]);
      const match = route.pattern.exec(url.pathname);
      const params: Record<string, string> = {};
      route.keys.forEach((key, index) => {
        params[key] = decodeURIComponent(match?.[index + 1] ?? "");
      });
      send(res, await route.handler({ req, url, params, body }), cors);
    } catch (error) {
      if (error instanceof RazorpayApiError) {
        send(res, json(error.status, error.toBody()), cors);
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      log(`internal error on ${req.method} ${url.pathname}: ${message}`);
      send(res, json(500, { error: { code: "SERVER_ERROR", description: `Simulator error: ${message}`, source: "NA", step: "NA", reason: "NA", metadata: {} } }), cors);
    }
  }

  const server = createServer((req, res) => {
    void handle(req, res);
  });

  return {
    config,
    state,
    webhooks,
    settings,
    server,
    listen() {
      return new Promise((resolve, reject) => {
        const onError = (error: Error) => {
          server.off("listening", onListening);
          reject(error);
        };
        const onListening = () => {
          server.off("error", onError);
          boundPort = (server.address() as AddressInfo).port;
          resolve({ port: boundPort, url: `http://${config.host}:${boundPort}` });
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(config.port, config.host);
      });
    },
    url() {
      if (boundPort === null) throw new Error("The simulator is not listening yet.");
      return `http://${config.host}:${boundPort}`;
    },
    idle: () => webhooks.idle(),
    close() {
      return new Promise((resolve) => {
        webhooks.reset();
        if (!server.listening) {
          resolve();
          return;
        }
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
  };
}

// CLI ---------------------------------------------------------------------------------------

function isCliEntry(): boolean {
  return /(^|[\\/])razorpay-sim[\\/]server\.ts$/.test(process.argv[1] ?? "");
}

async function runCli(): Promise<void> {
  const say = (line: string) => process.stdout.write(`[razorpay-sim] ${line}\n`);
  const complain = (line: string) => process.stderr.write(`[razorpay-sim] ${line}\n`);
  let simulator: SimulatorServer;
  try {
    simulator = createSimulatorServer({ ...simulatorConfigFromEnv(process.env), log: say });
  } catch (error) {
    complain(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  try {
    const { url } = await simulator.listen();
    say(`listening on ${url} (key ${simulator.config.keyId}; webhooks to ${simulator.config.defaults.webhookUrl})`);
  } catch (error) {
    const code = error instanceof Error && "code" in error ? String(error.code) : "";
    complain(
      code === "EADDRINUSE"
        ? `Port ${simulator.config.port} on ${simulator.config.host} is already in use. Stop the other process, or reuse it with E2E_REUSE_SERVER=1.`
        : `Could not start: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
  const shutdown = () => {
    void simulator.close().then(() => process.exit(0));
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

if (isCliEntry()) void runCli();
