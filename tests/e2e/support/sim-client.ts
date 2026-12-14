// What: typed client for the Razorpay simulator: control endpoints (/sim/*), the REST API with the fixture test keys, polling helpers and test-page URLs.
// Inputs: the simulator base URL (default http://127.0.0.1:4010) and the fixture key id/secret.
// Outputs: simulator state, entities and webhook delivery records; SimulatorError (status + Razorpay error body) on non-2xx answers.
import type { CheckoutAttempt, Collection, OrderEntity, PaymentEntity, RefundEntity } from "../razorpay-sim/state";
import type {
  DeliveryKind,
  DeliveryRecord,
  EventStatus,
  ScopedSettings,
  SimEvent,
  WebhookScope,
  WebhookSettings,
} from "../razorpay-sim/webhooks";
import { E2E_RAZORPAY_KEY_ID, E2E_RAZORPAY_KEY_SECRET, SIM_URL } from "./constants";
import { waitFor, type WaitOptions } from "./wait";

export type { CheckoutAttempt, DeliveryRecord, OrderEntity, PaymentEntity, RefundEntity, SimEvent, WaitOptions, WebhookScope, WebhookSettings };

export interface SimConfigView {
  global: WebhookSettings;
  overrides: ScopedSettings[];
}

export interface SimStateView {
  config: SimConfigView;
  orders: OrderEntity[];
  payments: PaymentEntity[];
  refunds: RefundEntity[];
  checkouts: CheckoutAttempt[];
  events: SimEvent[];
  deliveries: DeliveryRecord[];
}

export interface SimStateFilter {
  orderId?: string;
  paymentId?: string;
  email?: string;
}

/** Global settings, or settings for one order / payer email when `scope` is given (safe with parallel workers). */
export type SimConfigInput = Partial<WebhookSettings> & { scope?: WebhookScope };

export interface TestPageParams {
  key?: string;
  amount?: number | string;
  currency?: string;
  name?: string;
  description?: string;
  email?: string;
  contact?: string;
  /** false: Escape does not close the modal (options.modal.escape). */
  escape?: boolean;
  /** false: the page waits for a click on "Open checkout". */
  autoOpen?: boolean;
}

export class SimulatorError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, body: unknown, request: string) {
    const description =
      typeof body === "object" && body !== null && "error" in body && typeof body.error === "object" && body.error !== null && "description" in body.error
        ? String(body.error.description)
        : JSON.stringify(body);
    super(`${request} failed with HTTP ${status}: ${description}`);
    this.name = "SimulatorError";
    this.status = status;
    this.body = body;
  }
}

export class SimulatorClient {
  readonly baseUrl: string;
  private readonly keyId: string;
  private readonly keySecret: string;

  constructor(baseUrl: string = SIM_URL, credentials: { keyId: string; keySecret: string } = { keyId: E2E_RAZORPAY_KEY_ID, keySecret: E2E_RAZORPAY_KEY_SECRET }) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.keyId = credentials.keyId;
    this.keySecret = credentials.keySecret;
  }

  /** Basic auth header for the REST API (key id and secret), as Razorpay expects. */
  authorizationHeader(): string {
    return `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString("base64")}`;
  }

  async request<T>(method: "GET" | "POST", path: string, options: { body?: unknown; auth?: boolean } = {}): Promise<T> {
    const headers: Record<string, string> = {};
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    if (options.auth) headers.Authorization = this.authorizationHeader();
    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await response.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    if (!response.ok) throw new SimulatorError(response.status, body, `${method} ${path}`);
    return body as T;
  }

  // Control ----------------------------------------------------------------------

  async health(): Promise<boolean> {
    try {
      await this.request("GET", "/health");
      return true;
    } catch {
      return false;
    }
  }

  /** Clears ALL simulator state and restores the startup settings. Only the global setup should call it during a run. */
  async reset(): Promise<void> {
    await this.request("POST", "/sim/reset");
  }

  configure(input: SimConfigInput): Promise<SimConfigView> {
    return this.request("POST", "/sim/config", { body: input });
  }

  clearScope(scope: WebhookScope): Promise<SimConfigView> {
    return this.request("POST", "/sim/config", { body: { scope, clear: true } });
  }

  state(filter: SimStateFilter = {}): Promise<SimStateView> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filter)) if (value) query.set(key, value);
    const search = query.toString();
    return this.request("GET", `/sim/state${search ? `?${search}` : ""}`);
  }

  /** created/authorized → captured, with payment.authorized (if needed), payment.captured and order.paid webhooks. */
  completePayment(paymentId: string): Promise<PaymentEntity> {
    return this.request("POST", `/sim/payments/${encodeURIComponent(paymentId)}/complete`);
  }

  /** created/authorized → failed, with a payment.failed webhook. */
  failPayment(paymentId: string, description?: string): Promise<PaymentEntity> {
    return this.request("POST", `/sim/payments/${encodeURIComponent(paymentId)}/fail`, { body: description ? { description } : {} });
  }

  /** Delivers queued events (manual mode); pass a scope so a test only flushes its own events. */
  async flushWebhooks(scope?: WebhookScope): Promise<DeliveryRecord[]> {
    const result = await this.request<{ deliveries: DeliveryRecord[] }>("POST", "/sim/webhooks/flush", { body: scope ?? {} });
    return result.deliveries;
  }

  async replayWebhook(eventId: string): Promise<DeliveryRecord> {
    const result = await this.request<{ delivery: DeliveryRecord }>("POST", `/sim/webhooks/${encodeURIComponent(eventId)}/replay`);
    return result.delivery;
  }

  /** Sends an event signed with a WRONG secret to the webhook URL (the app must reject it). */
  async forgeWebhook(input: { event?: string; paymentId?: string; orderId?: string; body?: unknown; url?: string } = {}): Promise<DeliveryRecord> {
    const result = await this.request<{ delivery: DeliveryRecord }>("POST", "/sim/webhooks/forge", { body: input });
    return result.delivery;
  }

  /** URL of the simulator's own test page that opens Checkout for `orderId`. */
  testPageUrl(orderId: string, params: TestPageParams = {}): string {
    const query = new URLSearchParams({ orderId });
    if (params.key !== undefined) query.set("key", params.key);
    if (params.amount !== undefined) query.set("amount", String(params.amount));
    if (params.currency !== undefined) query.set("currency", params.currency);
    if (params.name !== undefined) query.set("name", params.name);
    if (params.description !== undefined) query.set("description", params.description);
    if (params.email !== undefined) query.set("email", params.email);
    if (params.contact !== undefined) query.set("contact", params.contact);
    if (params.escape === false) query.set("escape", "0");
    if (params.autoOpen === false) query.set("autoOpen", "0");
    return `${this.baseUrl}/sim/test-page?${query.toString()}`;
  }

  // REST API (what the app calls, with the fixture keys) ------------------------------

  createOrder(input: { amount: number; currency?: string; receipt?: string; notes?: Record<string, string | number> }): Promise<OrderEntity> {
    return this.request("POST", "/v1/orders", { auth: true, body: { currency: "INR", ...input } });
  }

  getOrder(orderId: string): Promise<OrderEntity> {
    return this.request("GET", `/v1/orders/${encodeURIComponent(orderId)}`, { auth: true });
  }

  async orderPayments(orderId: string): Promise<PaymentEntity[]> {
    const result = await this.request<Collection<PaymentEntity>>("GET", `/v1/orders/${encodeURIComponent(orderId)}/payments`, { auth: true });
    return result.items;
  }

  getPayment(paymentId: string): Promise<PaymentEntity> {
    return this.request("GET", `/v1/payments/${encodeURIComponent(paymentId)}`, { auth: true });
  }

  capturePayment(paymentId: string, amount: number, currency = "INR"): Promise<PaymentEntity> {
    return this.request("POST", `/v1/payments/${encodeURIComponent(paymentId)}/capture`, { auth: true, body: { amount, currency } });
  }

  refundPayment(paymentId: string, input: { amount?: number; notes?: Record<string, string>; receipt?: string } = {}): Promise<RefundEntity> {
    return this.request("POST", `/v1/payments/${encodeURIComponent(paymentId)}/refund`, { auth: true, body: input });
  }

  // Polling helpers --------------------------------------------------------------------

  waitFor<T>(probe: () => Promise<T | null | undefined | false>, options?: WaitOptions): Promise<T> {
    return waitFor(probe, options);
  }

  /** Waits until at least `count` events match (for example 3 events after a successful payment). */
  waitForEvents(
    filter: SimStateFilter & { event?: string; status?: EventStatus },
    count = 1,
    options: WaitOptions = {},
  ): Promise<SimEvent[]> {
    const { event, status, ...scope } = filter;
    return waitFor(
      async () => {
        const { events } = await this.state(scope);
        const matching = events.filter((item) => (!event || item.event === event) && (!status || item.status === status));
        return matching.length >= count ? matching : null;
      },
      { message: `${count} simulator event(s) matching ${JSON.stringify(filter)}`, ...options },
    );
  }

  /** Waits until at least `count` delivery attempts match (the receiver's HTTP status is on each record). */
  waitForDeliveries(
    filter: SimStateFilter & { event?: string; kind?: DeliveryKind },
    count = 1,
    options: WaitOptions = {},
  ): Promise<DeliveryRecord[]> {
    const { event, kind, ...scope } = filter;
    return waitFor(
      async () => {
        const { deliveries } = await this.state(scope);
        const matching = deliveries.filter((item) => (!event || item.event === event) && (!kind || item.kind === kind));
        return matching.length >= count ? matching : null;
      },
      { message: `${count} webhook deliver(ies) matching ${JSON.stringify(filter)}`, ...options },
    );
  }

  /** Waits for an order (newest first) that satisfies `predicate`, e.g. the one the app created for a receipt. */
  waitForOrder(predicate: (order: OrderEntity) => boolean, options: WaitOptions = {}): Promise<OrderEntity> {
    return waitFor(
      async () => {
        const { orders } = await this.state();
        return [...orders].sort((a, b) => b.created_at - a.created_at).find(predicate) ?? null;
      },
      { message: "a matching simulator order", ...options },
    );
  }

  /** Payments of one payer email (prefill.email at checkout), newest first. */
  async paymentsFor(email: string): Promise<PaymentEntity[]> {
    const { payments } = await this.state({ email });
    return [...payments].sort((a, b) => b.created_at - a.created_at);
  }
}
