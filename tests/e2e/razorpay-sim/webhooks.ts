// What: signed Razorpay webhook events for the simulator: event bodies, delivery (immediate or manual), duplicates, delays, replay, forged events, and a record of every attempt.
// Inputs: entities from state.ts, the fixture webhook secret, delivery settings (global or scoped to one order or payer email).
// Outputs: POSTs to the configured URL with X-Razorpay-Signature / X-Razorpay-Event-Id; SimEvent and DeliveryRecord lists for GET /sim/state.
import { RazorpayApiError, validationError } from "./errors";
import { forgedSignature, webhookSignature } from "./signatures";
import { randomId, unixNow, type OrderEntity, type PaymentEntity, type RefundEntity } from "./state";

export type WebhookMode = "immediate" | "manual";

export interface WebhookSettings {
  /** Where events are POSTed (the app's /api/webhooks/razorpay in E2E runs). */
  webhookUrl: string;
  /** immediate: delivered after `webhookDelayMs`; manual: queued until POST /sim/webhooks/flush. */
  webhookMode: WebhookMode;
  /** Each event is sent this many times with the SAME event id and body (Razorpay delivers at least once). */
  duplicateDeliveries: number;
  /** Delay between the event and its first delivery. */
  webhookDelayMs: number;
  /** Captures payments right after authorization (Razorpay's auto-capture setting). */
  autoCapture: boolean;
}

/** Settings can be narrowed to one order or one payer email, so parallel tests never change each other's webhooks. */
export interface WebhookScope {
  orderId?: string;
  email?: string;
}

export interface ScopedSettings {
  scope: WebhookScope;
  settings: Partial<WebhookSettings>;
}

export type WebhookEventName = "payment.authorized" | "payment.captured" | "payment.failed" | "order.paid" | "refund.processed";

export interface WebhookBody {
  entity: "event";
  account_id: string;
  event: string;
  contains: string[];
  payload: {
    payment?: { entity: PaymentEntity };
    order?: { entity: OrderEntity };
    refund?: { entity: RefundEntity };
  };
  created_at: number;
}

export type EventStatus = "queued" | "scheduled" | "delivered" | "failed";

export interface SimEvent {
  id: string;
  event: string;
  createdAt: string;
  orderId: string | null;
  paymentId: string | null;
  refundId: string | null;
  email: string | null;
  status: EventStatus;
  deliveryCount: number;
  body: WebhookBody;
  /** The exact bytes that are signed and sent (UTF-8 JSON). */
  rawBody: string;
  signature: string;
}

export type DeliveryKind = "initial" | "duplicate" | "flush" | "replay" | "forged";

export interface DeliveryRecord {
  id: string;
  eventId: string;
  event: string;
  kind: DeliveryKind;
  url: string;
  /** HTTP status of the receiver's response, or null when the request failed. */
  status: number | null;
  ok: boolean;
  error: string | null;
  /** False only for forged deliveries (signed with a wrong secret). */
  signatureValid: boolean;
  startedAt: string;
  durationMs: number;
  responseBody: string | null;
}

const MAX_RECORDS = 10_000;
const DELIVERY_TIMEOUT_MS = 15_000;
const USER_AGENT = "Razorpay-Webhook/v1 (FORGE Razorpay simulator)";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function matchesScope(event: { orderId: string | null; email: string | null }, scope: WebhookScope | undefined): boolean {
  if (!scope) return true;
  if (scope.orderId && event.orderId !== scope.orderId) return false;
  if (scope.email && event.email !== scope.email.trim().toLowerCase()) return false;
  return true;
}

function sameScope(a: WebhookScope, b: WebhookScope): boolean {
  return (a.orderId ?? null) === (b.orderId ?? null) && (a.email?.toLowerCase() ?? null) === (b.email?.toLowerCase() ?? null);
}

/** Validates a settings patch from POST /sim/config (400 with Razorpay's error shape when invalid). */
export function parseSettingsPatch(input: Record<string, unknown>): Partial<WebhookSettings> {
  const patch: Partial<WebhookSettings> = {};
  if (input.webhookUrl !== undefined) {
    if (typeof input.webhookUrl !== "string") throw validationError("webhookUrl", "webhookUrl must be an http(s) URL");
    let url: URL;
    try {
      url = new URL(input.webhookUrl);
    } catch {
      throw validationError("webhookUrl", "webhookUrl must be an http(s) URL");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw validationError("webhookUrl", "webhookUrl must be an http(s) URL");
    }
    patch.webhookUrl = url.toString();
  }
  if (input.webhookMode !== undefined) {
    if (input.webhookMode !== "immediate" && input.webhookMode !== "manual") {
      throw validationError("webhookMode", 'webhookMode must be "immediate" or "manual"');
    }
    patch.webhookMode = input.webhookMode;
  }
  if (input.duplicateDeliveries !== undefined) {
    const value = input.duplicateDeliveries;
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 10) {
      throw validationError("duplicateDeliveries", "duplicateDeliveries must be an integer from 1 to 10");
    }
    patch.duplicateDeliveries = value;
  }
  if (input.webhookDelayMs !== undefined) {
    const value = input.webhookDelayMs;
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 120_000) {
      throw validationError("webhookDelayMs", "webhookDelayMs must be an integer from 0 to 120000");
    }
    patch.webhookDelayMs = value;
  }
  if (input.autoCapture !== undefined) {
    if (typeof input.autoCapture !== "boolean") throw validationError("autoCapture", "autoCapture must be a boolean");
    patch.autoCapture = input.autoCapture;
  }
  return patch;
}

export class WebhookSettingsStore {
  private readonly defaults: WebhookSettings;
  private current: WebhookSettings;
  private overrides: ScopedSettings[] = [];

  constructor(defaults: WebhookSettings) {
    this.defaults = { ...defaults };
    this.current = { ...defaults };
  }

  reset(): void {
    this.current = { ...this.defaults };
    this.overrides = [];
  }

  update(patch: Partial<WebhookSettings>, scope?: WebhookScope): void {
    if (!scope || (!scope.orderId && !scope.email)) {
      this.current = { ...this.current, ...patch };
      return;
    }
    const normalised: WebhookScope = {
      ...(scope.orderId ? { orderId: scope.orderId } : {}),
      ...(scope.email ? { email: scope.email.trim().toLowerCase() } : {}),
    };
    const existing = this.overrides.find((entry) => sameScope(entry.scope, normalised));
    if (existing) existing.settings = { ...existing.settings, ...patch };
    else this.overrides.push({ scope: normalised, settings: { ...patch } });
  }

  clearScope(scope: WebhookScope): void {
    this.overrides = this.overrides.filter((entry) => !sameScope(entry.scope, scope));
  }

  /** Global settings, overlaid by the email override, overlaid by the order override (most specific wins). */
  resolve(context: { orderId: string | null; email: string | null }): WebhookSettings {
    const email = context.email?.toLowerCase() ?? null;
    const byEmail = this.overrides.find((entry) => entry.scope.email && !entry.scope.orderId && entry.scope.email === email);
    const byOrder = this.overrides.find((entry) => entry.scope.orderId && entry.scope.orderId === context.orderId);
    return { ...this.current, ...(byEmail?.settings ?? {}), ...(byOrder?.settings ?? {}) };
  }

  view(): { global: WebhookSettings; overrides: ScopedSettings[] } {
    return { global: { ...this.current }, overrides: this.overrides.map((entry) => structuredClone(entry)) };
  }
}

export interface WebhookDispatcherOptions {
  webhookSecret: string;
  accountId: string;
  settings: WebhookSettingsStore;
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
}

export class WebhookDispatcher {
  readonly events: SimEvent[] = [];
  readonly deliveries: DeliveryRecord[] = [];
  private readonly byId = new Map<string, SimEvent>();
  /** One delivery chain per destination URL and order keeps an order's events in sequence without blocking other orders. */
  private chains = new Map<string, Promise<void>>();
  private readonly inFlight = new Set<Promise<unknown>>();
  private generation = 0;
  private readonly options: WebhookDispatcherOptions;

  constructor(options: WebhookDispatcherOptions) {
    this.options = options;
  }

  reset(): void {
    this.generation += 1;
    this.events.length = 0;
    this.deliveries.length = 0;
    this.byId.clear();
    this.chains = new Map();
  }

  event(id: string): SimEvent {
    const event = this.byId.get(id);
    if (!event) throw new RazorpayApiError(400, "The id provided does not exist", { field: "eventId" });
    return event;
  }

  /** Creates an event from entity snapshots and delivers or queues it according to its settings. */
  emit(name: WebhookEventName, entities: { payment: PaymentEntity; order?: OrderEntity; refund?: RefundEntity }): SimEvent {
    const contains: string[] = [];
    const payload: WebhookBody["payload"] = {};
    if (entities.refund) {
      contains.push("refund");
      payload.refund = { entity: structuredClone(entities.refund) };
    }
    contains.push("payment");
    payload.payment = { entity: structuredClone(entities.payment) };
    if (entities.order) {
      contains.push("order");
      payload.order = { entity: structuredClone(entities.order) };
    }
    const body: WebhookBody = {
      entity: "event",
      account_id: this.options.accountId,
      event: name,
      contains,
      payload,
      created_at: unixNow(),
    };
    const rawBody = JSON.stringify(body);
    const event: SimEvent = {
      id: randomId("evt"),
      event: name,
      createdAt: new Date().toISOString(),
      orderId: entities.payment.order_id,
      paymentId: entities.payment.id,
      refundId: entities.refund?.id ?? null,
      email: entities.payment.email.toLowerCase(),
      status: "scheduled",
      deliveryCount: 0,
      body,
      rawBody,
      signature: webhookSignature(this.options.webhookSecret, rawBody),
    };
    this.events.push(event);
    this.byId.set(event.id, event);
    if (this.events.length > MAX_RECORDS) {
      const removed = this.events.splice(0, this.events.length - MAX_RECORDS);
      for (const old of removed) this.byId.delete(old.id);
    }

    const settings = this.options.settings.resolve(event);
    if (settings.webhookMode === "manual") {
      event.status = "queued";
    } else {
      void this.schedule(event, settings, { kind: "initial", delayMs: settings.webhookDelayMs, copies: settings.duplicateDeliveries });
    }
    return event;
  }

  /** Delivers queued (manual mode) events, optionally only those of one order or payer email. */
  async flush(scope?: WebhookScope): Promise<DeliveryRecord[]> {
    const queued = this.events.filter((event) => event.status === "queued" && matchesScope(event, scope));
    const runs = queued.map((event) => {
      event.status = "scheduled";
      const settings = this.options.settings.resolve(event);
      return this.schedule(event, settings, { kind: "flush", delayMs: 0, copies: settings.duplicateDeliveries });
    });
    return (await Promise.all(runs)).flat();
  }

  /** Sends an existing event again: same event id, same body, same signature. */
  async replay(eventId: string): Promise<DeliveryRecord> {
    const event = this.event(eventId);
    const settings = this.options.settings.resolve(event);
    const [record] = await this.schedule(event, settings, { kind: "replay", delayMs: 0, copies: 1 });
    if (!record) throw new RazorpayApiError(409, "The simulator was reset while the replay was queued");
    return record;
  }

  /**
   * Sends an event signed with a WRONG secret (negative tests): the receiver
   * must reject it. Forged events are recorded as deliveries only, never as
   * events.
   */
  async forge(input: {
    event: string;
    payment: PaymentEntity | null;
    order: OrderEntity | null;
    body: unknown;
    url: string | null;
  }): Promise<DeliveryRecord> {
    let rawBody: string;
    if (input.body !== undefined && input.body !== null) {
      rawBody = JSON.stringify(input.body);
    } else {
      const forgedPayment = input.payment
        ? { ...structuredClone(input.payment), status: "captured" as const, captured: true }
        : null;
      const contains = ["payment"];
      const payload: WebhookBody["payload"] = forgedPayment ? { payment: { entity: forgedPayment } } : {};
      if (input.order) {
        contains.push("order");
        payload.order = { entity: { ...structuredClone(input.order), status: "paid", amount_paid: input.order.amount, amount_due: 0 } };
      }
      const body: WebhookBody = {
        entity: "event",
        account_id: this.options.accountId,
        event: input.event,
        contains,
        payload,
        created_at: unixNow(),
      };
      rawBody = JSON.stringify(body);
    }
    const settings = this.options.settings.resolve({
      orderId: input.payment?.order_id ?? input.order?.id ?? null,
      email: input.payment?.email ?? null,
    });
    const url = input.url ?? settings.webhookUrl;
    const generation = this.generation;
    const forged = { id: randomId("evt"), event: input.event, rawBody, signature: forgedSignature(rawBody) };
    const run = this.deliver(forged, url, "forged", false, generation);
    this.track(run);
    return run;
  }

  /** Resolves when no delivery is in flight (tests, graceful shutdown). */
  async idle(): Promise<void> {
    while (this.inFlight.size > 0) {
      await Promise.allSettled([...this.inFlight]);
    }
  }

  private track(promise: Promise<unknown>): void {
    this.inFlight.add(promise);
    void promise.finally(() => this.inFlight.delete(promise));
  }

  private schedule(
    event: SimEvent,
    settings: WebhookSettings,
    plan: { kind: Exclude<DeliveryKind, "duplicate" | "forged">; delayMs: number; copies: number },
  ): Promise<DeliveryRecord[]> {
    const generation = this.generation;
    const url = settings.webhookUrl;
    const notBefore = Date.parse(event.createdAt) + plan.delayMs;
    // Events of one order arrive in order (authorized, captured, order.paid,
    // later refunds); other orders (other tests) never wait behind them.
    const chainKey = `${url}|${event.orderId ?? ""}`;
    const previous = this.chains.get(chainKey) ?? Promise.resolve();
    const run = previous.then(async () => {
      const wait = notBefore - Date.now();
      if (wait > 0) await sleep(wait);
      const records: DeliveryRecord[] = [];
      const copies = Math.max(1, plan.copies);
      for (let index = 0; index < copies; index += 1) {
        if (generation !== this.generation) break;
        records.push(await this.deliver(event, url, index === 0 ? plan.kind : "duplicate", true, generation));
      }
      return records;
    });
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    this.chains.set(chainKey, tail);
    void tail.then(() => {
      if (this.chains.get(chainKey) === tail) this.chains.delete(chainKey);
    });
    this.track(run);
    return run;
  }

  private async deliver(
    event: { id: string; event: string; rawBody: string; signature: string },
    url: string,
    kind: DeliveryKind,
    signatureValid: boolean,
    generation: number,
  ): Promise<DeliveryRecord> {
    const startedAt = new Date();
    const record: DeliveryRecord = {
      id: randomId("dlv"),
      eventId: event.id,
      event: event.event,
      kind,
      url,
      status: null,
      ok: false,
      error: null,
      signatureValid,
      startedAt: startedAt.toISOString(),
      durationMs: 0,
      responseBody: null,
    };
    const fetchImpl = this.options.fetchImpl ?? fetch;
    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Razorpay-Signature": event.signature,
          "X-Razorpay-Event-Id": event.id,
          "User-Agent": USER_AGENT,
        },
        body: event.rawBody,
        redirect: "manual",
        signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
      });
      record.status = response.status;
      record.ok = response.status >= 200 && response.status < 300;
      record.responseBody = (await response.text()).slice(0, 500);
    } catch (error) {
      const cause = error instanceof Error && error.cause instanceof Error ? `: ${error.cause.message}` : "";
      record.error = `${error instanceof Error ? error.message : String(error)}${cause}`;
    }
    record.durationMs = Date.now() - startedAt.getTime();
    if (generation !== this.generation) return record;

    this.deliveries.push(record);
    if (this.deliveries.length > MAX_RECORDS) this.deliveries.splice(0, this.deliveries.length - MAX_RECORDS);
    const stored = this.byId.get(event.id);
    if (stored && kind !== "forged") {
      stored.deliveryCount += 1;
      if (record.ok) stored.status = "delivered";
      else if (stored.status !== "delivered") stored.status = "failed";
    }
    if (!record.ok) {
      this.options.log?.(
        `webhook ${event.event} (${event.id}, ${kind}) to ${url}: ${record.status ?? "no response"}${record.error ? ` (${record.error})` : ""}`,
      );
    }
    return record;
  }
}
