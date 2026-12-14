# Razorpay simulator (E2E only)

A local stand-in for Razorpay that FORGE's Playwright suite uses instead of the real service. It implements the parts of Razorpay the app relies on: the Orders and Payments REST API (Basic auth), Standard Checkout (`checkout.js`), Checkout signatures and signed webhooks. Control endpoints under `/sim/*` let tests choose outcomes and delivery behaviour.

It is a test tool. It binds to `127.0.0.1` only, refuses to start unless the key id starts with `rzp_test_`, and uses the obviously fake fixture keys in `tests/e2e/support/constants.ts`. It never runs in production, and no production code path fakes a payment (docs/ARCHITECTURE.md §21).

## Running it

`playwright.config.ts` starts it for every run, as the first web server. To start it by hand (for example with `E2E_REUSE_SERVER=1`):

```bash
pnpm exec tsx tests/e2e/razorpay-sim/server.ts
```

| Variable | Default |
| --- | --- |
| `SIM_PORT` | `4010` |
| `SIM_KEY_ID` | `rzp_test_FORGEe2e000001` (must start with `rzp_test_`) |
| `SIM_KEY_SECRET` | fixture secret |
| `SIM_WEBHOOK_SECRET` | fixture secret |
| `SIM_WEBHOOK_URL` | `http://127.0.0.1:3200/api/webhooks/razorpay` |

`GET /health` answers 200. In-process (Vitest): `createSimulatorServer({ port: 0, webhookUrl })`, then `await sim.listen()`. See `tests/unit/e2e-harness/sim-harness.ts`.

The app reaches it through `RAZORPAY_API_BASE_URL=http://127.0.0.1:4010` and `RAZORPAY_CHECKOUT_URL=http://127.0.0.1:4010/v1/checkout.js`, which the hermetic E2E environment sets (`tests/e2e/support/env.ts`).

## REST API

Every `/v1` route except Checkout needs `Authorization: Basic base64(key_id:key_secret)`. Bodies can be JSON or form-encoded (`notes[key]=value`). Errors use Razorpay's shape:

```json
{ "error": { "code": "BAD_REQUEST_ERROR", "description": "...", "source": "...", "step": "...", "reason": "...", "metadata": {}, "field": "amount" } }
```

These are the most common errors:

- Missing or wrong credentials: 401 `Authentication failed`.
- Unknown ids: 400 `The id provided does not exist`.
- Validation errors: 400 with `field` set.

| Route | Behaviour |
| --- | --- |
| `POST /v1/orders` | Takes `amount` (integer paise, ≥ 100), `currency` (`INR` only), `receipt` (≤ 40 characters) and `notes` (an object with ≤ 15 keys). Returns an order: `order_` plus 14 alphanumerics, with `amount_paid`, `amount_due`, `status` (`created`, then `attempted`, then `paid`), `attempts`, `offer_id: null` and `created_at` in unix seconds. Empty notes come back as `[]`, as Razorpay returns them. |
| `GET /v1/orders/:id` | The order. |
| `GET /v1/orders/:id/payments` | `{ entity: "collection", count, items }`. |
| `GET /v1/payments/:id` | The payment entity. Its fields: `pay_` plus 14 alphanumerics, `status` (`created`, `authorized`, `captured`, `refunded` or `failed`), `order_id`, `method: "card"`, `amount_refunded`, `refund_status`, `captured`, `email`, `contact`, `notes`, `fee` and `tax` (set at capture: 2% plus 18% GST), and the `error_*` fields. |
| `POST /v1/payments/:id/capture` | Takes `{ amount, currency }`, both required. Returns 400 when the payment is not authorized (`Only payments which have been authorized and not yet captured can be captured`), when it is already captured, or when the amount or currency differs. Marks the order `paid`. |
| `POST /v1/payments/:id/refund` | Takes `{ amount?, notes?, receipt?, speed? }`. No amount means a full refund of the remainder. The refund is `processed` at once. It updates `amount_refunded` and `refund_status` (`partial` or `full`), and sets the payment `refunded` when the refund is full. Emits `refund.processed`. |
| `GET /v1/payments/:id/refunds`, `GET /v1/refunds/:id` | Refund collection and entity. |

## Checkout (`GET /v1/checkout.js`)

The script defines `window.Razorpay(options)` and supports these options: `key`, `amount`, `currency`, `name`, `description`, `image`, `order_id`, `handler`, `prefill` (`email`, `contact`), `notes`, `theme`, and `modal.ondismiss` / `modal.escape`. It also provides `rzp.on("payment.failed", cb)`, `rzp.open()` and `rzp.close()`.

`open()` renders an accessible in-page modal inside an open shadow root. Playwright role locators reach it:

```ts
const checkout = page.getByRole("dialog", { name: "Razorpay test checkout (simulator)" });
await expect(checkout).toContainText("₹499.00");
await checkout.getByRole("button", { name: "Pay successfully" }).click();
```

The modal shows the description and the order amount in INR. It traps Tab, and Escape closes it unless `modal.escape === false`. It calls the simulator over CORS: the preflight is answered and `Access-Control-Allow-Origin` echoes the page origin.

| Button | What happens |
| --- | --- |
| **Pay successfully** | The payment is created, authorized and auto-captured, and the order becomes `paid`. `handler({ razorpay_payment_id, razorpay_order_id, razorpay_signature })` is called, where the signature is the hex HMAC-SHA256 of `order_id + "\|" + payment_id` with the key secret. Webhooks: `payment.authorized`, `payment.captured`, `order.paid`. |
| **Fail payment** | The payment `failed`. The `payment.failed` listeners get `{ error: { code: "BAD_REQUEST_ERROR", description, source: "bank", step: "payment_authorization", reason: "payment_failed", metadata: { order_id, payment_id } } }`. A `payment.failed` webhook is sent. The modal stays open for a retry. |
| **Pay with invalid signature** | The handler gets a payment id that does not exist and a wrong signature. Nothing is stored and no webhook is sent. The app's server verification must reject it. |
| **Leave payment pending** | A payment is created with status `created` and the order becomes `attempted`. The modal closes, `ondismiss` fires, and the handler is not called. Complete it later with `POST /sim/payments/:id/complete` or fail it with `POST /sim/payments/:id/fail`. |
| **Close** | `ondismiss` only. |

The modal refuses, showing an alert and disabling the pay buttons, when:

- `options.key` is not the configured key (`The api key provided is invalid`);
- `options.amount` or `options.currency` differs from the order;
- the order is already paid.

Not simulated: `callback_url`/`redirect` mode, payment-method screens, and payments without an `order_id`.

## Webhooks

The simulator POSTs each event to the webhook URL with these headers:

- `Content-Type: application/json`
- `X-Razorpay-Signature`: the hex HMAC-SHA256 of the exact raw body with the webhook secret
- `X-Razorpay-Event-Id`: `evt_` plus 14 alphanumerics, the same for every copy of one event

The body is `{ entity: "event", account_id: "acc_SimE2E0000001", event, contains, payload: { payment: { entity }, order?: { entity }, refund?: { entity } }, created_at }`.

The app must verify the signature over the raw body, before parsing it, and must deduplicate on the event id. The events of one order are delivered in order. Other orders never wait behind them. Every delivery attempt is recorded with the receiver's status. Failed deliveries are not retried automatically; use replay.

## Control endpoints (tests only)

| Endpoint | Purpose |
| --- | --- |
| `POST /sim/reset` | Clears all state and restores the startup settings. Only the global setup calls it during a run. |
| `GET /sim/config` | Shows the global settings and the scoped overrides. |
| `POST /sim/config` | Takes `{ webhookUrl?, webhookMode?: "immediate" \| "manual", duplicateDeliveries?: 1-10, webhookDelayMs?: 0-120000, autoCapture?, scope?: { orderId? } \| { email? } }`. With a `scope`, the settings apply only to that order or payer email (the most specific wins: order, then email, then global). `{ scope, clear: true }` removes an override. |
| `GET /sim/state?orderId=&paymentId=&email=` | Orders, payments, refunds, Checkout attempts, events (with `rawBody` and `signature`) and deliveries, filtered by the query. |
| `POST /sim/payments/:id/complete` | Moves a `created` or `authorized` payment to `captured`, with the webhooks. |
| `POST /sim/payments/:id/fail` | Moves a `created` or `authorized` payment to `failed`, with `payment.failed`. Takes `{ description? }`. |
| `POST /sim/webhooks/flush` | Takes `{ orderId? , email? }`. Delivers queued (manual mode) events of that scope and returns the delivery records. |
| `POST /sim/webhooks/:eventId/replay` | Sends an event again with the same id, body and signature. |
| `POST /sim/webhooks/forge` | Takes `{ paymentId?, orderId?, event?, body?, url? }`. Sends an event signed with a WRONG secret. It is recorded as a delivery (`signatureValid: false`), never as an event. |
| `GET /sim/test-page?orderId=...` | A page that loads `checkout.js` and opens Checkout for the order (query: `key`, `amount`, `currency`, `name`, `description`, `email`, `contact`, `escape=0`, `autoOpen=0`). Results land on `window.__rzpSim` (`{ handlerCalls, failures, dismissals, errors }`). |

`tests/e2e/support/sim-client.ts` (`SimulatorClient`, the `sim` fixture) wraps all of these. It also offers waits: `waitForEvents`, `waitForDeliveries`, `waitForOrder` and `paymentsFor(email)`.

## Parallel tests

Workers share one simulator, so follow these rules:

- Never call `sim.reset()` from a spec.
- Scope settings to your own order or payer email (`sim.configure({ scope: { email }, webhookMode: "manual" })`), and filter state the same way (`sim.state({ email })`).
- `clearScope` in your own teardown when a scope could outlive the test.
