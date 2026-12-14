# Razorpay in FORGE

How FORGE takes membership payments and (optionally) milestone payments through Razorpay, how to configure it, and how to check that it works. The binding rules are in `docs/ARCHITECTURE.md` §18 (membership and the Payment Shield) and §21 (payments); deployment steps are in `docs/DEPLOY-TELOSFORGE.md` §8. This document never contains a key or a secret, and none may be added to it.

## 1. Membership model

- Clients and freelancers use the marketplace with one FORGE membership. Staff accounts (Admin, Super Admin) never pay. Demo accounts never pay: they explore the simulated marketplace.
- A membership is prepaid for a month (`MONTHLY`) or a year (`ANNUAL`) at a time through Razorpay Standard Checkout. Nothing renews or charges automatically; one renewal reminder is sent in the last 3 days of a period.
- The next period can be bought in the last 31 days of a running one; it starts when the current period ends.
- Each account has at most one membership record (`subscriptions`): `PENDING` or `FAILED` until its first payment is captured, `ACTIVE` while a period runs, `EXPIRED` once it ends, is refunded or is revoked. A Super Admin can also grant complimentary periods (section 9).
- The Payment Shield (`getMembership()` in `src/server/billing/entitlements.ts`) reads the membership from the database on every request. `STAFF`, `DEMO` and `ACTIVE` have access; `PENDING` (an open checkout under 24 hours old), `FAILED`, `EXPIRED` and `NONE` do not. Pending and failed payments never unlock anything, and nothing in the browser can grant access.

## 2. What runs where

| Part | Location |
| --- | --- |
| Provider boundary (REST calls, signatures) | `src/server/payments/razorpay.ts` |
| Membership checkout, cancel, resume, complimentary grants, revocation | `src/server/services/billing/membership.ts` |
| Fulfilment (the only place a payment activates anything) | `src/server/services/payments/fulfilment.ts` |
| Webhooks | `src/server/services/payments/webhooks.ts`, route `src/app/api/webhooks/razorpay/route.ts` |
| Refunds | `src/server/services/payments/refunds.ts` |
| Milestone payments | `src/server/services/payments/milestones.ts` |
| Invoices | `src/server/services/billing/invoices.ts`, page `/invoices/[id]` |
| Earnings and withdrawals | `src/server/services/billing/earnings.ts`, `withdrawals.ts` |
| Lifecycle jobs | `src/server/services/billing/subscriptions.ts`, `maintenance.ts`, route `src/app/api/cron/maintenance/route.ts`, `pnpm maintenance:run` |
| Credential check | `src/server/payments/credentials-check.ts`, `pnpm razorpay:check` |
| Browser Checkout | `src/components/billing/use-razorpay-checkout.ts` (shared by `CheckoutButton` and `MilestonePayButton`) |

## 3. Configuration

All Razorpay settings are environment variables read through `env()` (`src/lib/env.ts`). Keys live only in the hosting platform's secrets (production) or `.env.local` (development, never committed).

| Variable | Purpose |
| --- | --- |
| `RAZORPAY_KEY_ID` | Key id from the Razorpay Dashboard (`rzp_test_…` or `rzp_live_…`). |
| `RAZORPAY_KEY_SECRET` | Key secret. Used for Basic auth and payment signatures. |
| `RAZORPAY_WEBHOOK_SECRET` | The secret entered when the webhook was created in the Dashboard. |
| `RAZORPAY_LIVE_CHECKOUT_ENABLED` | `true` opens new checkouts with live keys in a real production deployment. Leave unset until the merchant account, domain and webhook are confirmed. |
| `RAZORPAY_API_BASE_URL`, `RAZORPAY_CHECKOUT_URL` | Overrides for the local Razorpay simulator only. Refused in production and with live keys. |
| `CRON_SECRET` | Bearer token for `/api/cron/maintenance` (at least 24 characters; required in production). |

The three Razorpay keys are set together or not at all; env validation names the variable at fault and never prints a value.

### Test and live keys

- Test keys (`rzp_test_…`) come from the Razorpay Dashboard in Test Mode (Account & Settings → API Keys). They take no real money, work in every environment, and mark what they create as `TEST`: a `TEST MODE` badge shows on checkout, payment history and invoices.
- Live keys (`rzp_live_…`) are issued once Razorpay has verified the website. They belong only in the production hosting secrets. Outside a real production deployment FORGE ignores them, and in production new checkouts stay closed until `RAZORPAY_LIVE_CHECKOUT_ENABLED=true`.
- Test Mode and Live Mode have their own keys and their own webhooks in the Dashboard. Create the webhook (section 8) in each mode you use; each has its own secret.

### The four states

`razorpayState()` decides what the site offers. Admin → Payments shows the state and the next step.

| State | When | What users see |
| --- | --- | --- |
| `not-configured` | No keys. | "Payments are not configured yet." Pay buttons are disabled; prices and terms still show. |
| `live-keys-ignored` | Live keys outside a real production deployment (development, tests, local production builds). | Same as not configured. No real payment can start outside production. |
| `checkout-closed` | Live keys in production, `RAZORPAY_LIVE_CHECKOUT_ENABLED` not set. | "Checkout is not open yet" with "Membership checkout is not open yet. You can finish your profile now and come back here once payments open." Existing payments are still verified and webhooks still processed. |
| `ready` | Test keys anywhere, or live keys in production with the flag set. | Checkout opens. Test keys show a `TEST MODE` badge on checkout, history and invoices. |

Every order-creating path (`createMembershipOrder`, `createMilestonePaymentOrder`) checks this on the server (`requireOpenCheckout()`), whatever the browser shows.

## 4. Prices and tax

- Prices come only from `platformSettings.pricing` (paise): `monthly`, `introMonthly` for the first `introPeriods` monthly purchases, and `annual`. The browser never sends an amount.
- Introductory payments are counted per Razorpay environment, and refunded introductory payments still count, so a refund cannot reset the offer.
- `platformSettings.billing.taxRatePercent` and `pricesIncludeTax` decide the charged total: when prices include tax the total is the plan price; otherwise tax is added on top. The order stores the subtotal and tax (`transactions.breakdown`); the invoice copies them.
- The plan cards, the pay button ("Pay ₹<amount> with Razorpay") and the annual saving all use the charged totals.

## 5. Membership checkout

1. `/membership` (or the setup wizard's membership step, or the billing pages) shows the plans. Accessible names: "Choose monthly", "Choose annual", "Pay ₹<amount> with Razorpay".
2. `membership.create_order` (membership exempt, verified email, CLIENT or FREELANCER, not demo, not staff) creates the Razorpay order, a `CREATED` transaction with the plan and whether the introductory price applied, and a `PENDING` membership record for a first purchase. A running membership can be renewed only in its last 31 days.
3. The browser loads Checkout from the server-provided URL and opens it with the server's order id, key id and amount.
4. On success, `membership.verify_payment` sends the order id, payment id and signature to the server, which runs fulfilment (section 6).
5. If the signature is invalid, nothing is fulfilled. When Razorpay itself holds a payment attempt on the order that may still complete, the answer is `PENDING`: the browser goes to the status page and the webhook confirms the payment. Otherwise the checkout is marked `FAILED` ("We could not verify this payment.") and the customer sees the error with "Try again".
6. If the verify call gets no answer after Razorpay reported success (a network or server error, an expired session), the browser goes to the status page instead of offering a new checkout, so nobody pays twice.
7. On `payment.failed`, `membership.report_failure` marks the attempt `FAILED` with Razorpay's reason. Razorpay keeps its window open, so the customer can retry on the same order; a retry that is still in flight moves the checkout back to `PENDING`, and a captured retry is fulfilled as usual.
8. When the window closes without success, `membership.check_status` asks Razorpay about the order's payments: `PAID` (already fulfilled), `PENDING` (a payment attempt may still complete; the browser goes to the status page) or `NOT_PAID` (the checkout is closed as `FAILED` with Razorpay's reason for a failed attempt, or "Checkout was closed before a payment was made."; the customer sees the failure reason with "Try again", or "Checkout closed. You have not been charged." when no payment was attempted).

Nothing renews or charges automatically. Cancel stops renewal reminders; access continues until the paid period ends; resume undoes it while the period runs.

## 6. Fulfilment rules

`fulfilOrder()` is the only function that activates a membership or settles a milestone. It is reached from the Checkout callback and from the webhook, and both may race. A payment counts only when all of these hold:

- (a) Signature: the Checkout callback's `razorpay_signature` equals HMAC-SHA256(`order_id|payment_id`, key secret), compared in constant time. Webhooks are authenticated by their own signature (section 8).
- (b) Provider fetch: the payment fetched from Razorpay belongs to the order and matches the transaction's amount and currency, and the order fetched from Razorpay matches the transaction's amount, currency and receipt (the transaction id). An authorized payment is captured first; a payment that is not captured leaves the checkout `PENDING`.
- (c) Ownership: the order's notes carry the transaction's user id (FORGE writes it into every order it creates; a missing or different id is refused), and the verify action only accepts the caller's own checkout.

Any mismatch refuses the payment ("We could not match this payment to your checkout") and logs `payments.provider_mismatch` with the fields that differ; nothing is granted.

Then, in one database transaction: a conditional update moves the transaction from `CREATED`, `PENDING` or `FAILED` to `CAPTURED` (a second caller finds nothing to claim; `FAILED` is included because Razorpay accepts retries on the same order), the membership period is extended from the later of now and the current period end, the invoice is issued, and the user is notified and sent a receipt. Records from the other Razorpay environment are ignored (section 13).

## 7. Payment status page

`/membership/status?tx=<transactionId>` shows a checkout's state from the server, for its owner only:

- waiting (`CREATED` or `PENDING`): refreshes every 3 seconds for up to 2 minutes, then offers "Check again" and support;
- active (`CAPTURED`): "Payment received", with links to continue, the invoice and billing;
- failed: Razorpay's reason, "Your membership was not changed", and "Try again".

The page never activates anything itself: confirmation arrives through the verify action or the webhook.

## 8. Webhooks

Register one webhook in the Razorpay Dashboard (Account & Settings → Webhooks), in each mode you use:

- URL: `<APP_URL>/api/webhooks/razorpay` (Admin → Payments shows the exact URL).
- Secret: a long random value, stored as `RAZORPAY_WEBHOOK_SECRET`.
- Events: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`.
- Enable automatic capture of payments in the Dashboard (FORGE also captures authorized payments itself).

Handling:

- The signature header `X-Razorpay-Signature` must be the HMAC-SHA256 of the exact raw body with the webhook secret.
- Deliveries are deduplicated on `X-Razorpay-Event-Id` in `webhookEvents`; a delivery already handled has no effect.
- `payment.authorized`, `payment.captured` and `order.paid` run fulfilment; `payment.failed` marks the checkout failed and notifies the user; `refund.processed` records the refund; any other event is stored as `IGNORED`.

| Case | Response |
| --- | --- |
| Razorpay not configured | 503 `payments_not_configured` |
| Missing or invalid signature | 400 `invalid_signature` (nothing changes) |
| Body over 1 MB | 413 |
| Signed body that is not a Razorpay event | 400 `invalid_body` |
| Already handled | 200 `{ received: true, duplicate: true }` |
| Handled | 200 `{ received: true, status: "PROCESSED" \| "IGNORED" }` |
| Temporary failure (database, Razorpay unavailable) | 500, so Razorpay retries; the retry is handled again |
| Permanent failure | 200 with status `FAILED`, recorded in `webhookEvents.error` |

## 9. Refunds, complimentary memberships and revocations

- Refunds (`refundTransaction`, permission `admin.payments.manage`, Admin → Payments): a full refund of a captured Razorpay membership or milestone payment through the Refunds API. FORGE records a `REFUND` transaction, marks the payment `REFUNDED`, voids its invoice, ends the membership it paid for immediately (`EXPIRED`, reason `REFUNDED`), audits and notifies. A refund started in the Razorpay Dashboard arrives as `refund.processed` and is recorded the same way. The Razorpay refund id is unique, so nothing is recorded twice.
- Partial refunds (possible only from the Razorpay Dashboard) are each recorded as a `REFUND` transaction. Once the refunds of a payment add up to its amount, the payment is treated as fully refunded: `REFUNDED`, invoice voided, membership ended. Until then the membership keeps running, and the refunded part no longer counts as paid through FORGE (section 11).
- A milestone payment refunded in full puts the milestone back to unpaid (`markMilestonePaymentRefunded`, in the same database transaction), so the approved milestone can be paid again; the client and the freelancer are notified, and the refund shows in the client's payment history. A partial refund leaves the milestone marked as paid; the refunded part no longer counts as paid through FORGE (section 11).
- Complimentary memberships (`grantComplimentaryMembership`, Super Admin only): 1 to 24 months from the end of a running period or from now, with a reason. No transaction, no invoice, never revenue; source `COMPLIMENTARY`, environment `NONE`. Audited and notified.
- Revocation (`revokeMembership`, Super Admin only): ends a running membership now (`EXPIRED`, reason `REVOKED`), with a reason. Audited and notified.

Refunds and revocations end access on the next request: the Payment Shield reads the membership from the database every time.

## 10. Milestone payments

Off by default: contracts copy `features.milestonePaymentsMode` when they are created, and only `RAZORPAY` contracts can be paid through FORGE (`OFF_PLATFORM` contracts record payments made directly).

- Only the contract's client, with a membership and a verified email, can pay an `APPROVED`, unpaid milestone of an active or completed contract. The amount is the milestone's, read on the server. Demo contracts and demo accounts never pay or receive payments.
- An open order for the same milestone is reused, and a payment being confirmed blocks a second checkout.
- Verification, failures and closing the window work as for memberships (sections 5 and 6).
- Fulfilment calls the contracts domain's `markMilestonePaidOnPlatform(milestoneId, transactionId, session)`, issues the client's invoice and notifies the freelancer.
- FORGE never claims escrow, payment protection or guaranteed payouts.

## 11. Earnings and withdrawals

- Earnings (`getFreelancerEarningsSummary`, `getClientSpendingSummary`) separate money paid through FORGE (captured milestone payments less their partial refunds; fully refunded payments drop out) from records of payments made outside FORGE, and never include membership payments.
- Withdrawals are off by default (`features.withdrawalsEnabled`). When on, a freelancer can ask for a payout of money collected through FORGE, up to the available balance; requests are serialised per freelancer so they cannot overdraw.
- Payout details (a UPI id, or a bank account number and IFSC) are encrypted (AES-256-GCM, key derived from `BETTER_AUTH_SECRET`); only a masked copy is shown. A Super Admin can view the full details; every view is audited.
- An admin approves, rejects (with a reason) or marks a request paid (with the bank reference). Marking it paid records a `WITHDRAWAL_PAYOUT` transaction (`RECORDED`, provider `MANUAL`); the transfer itself is made outside FORGE.

## 12. Maintenance

The maintenance run expires ended memberships, sends one renewal reminder per period in its last 3 days (not for cancelled memberships), marks checkouts left `CREATED` for more than 24 hours as failed ("Checkout expired"), and retries queued emails. Every job is idempotent; one failing job does not stop the others.

- Cron route: `GET` or `POST /api/cron/maintenance` with `Authorization: Bearer <CRON_SECRET>`. 401 without a valid token, 503 when `CRON_SECRET` is not set, 200 with counts, 500 when a job failed (the response names it). Call it hourly.
- From a shell: `pnpm maintenance:run` (uses the environment the script is given; prints the counts and exits with 1 when a job failed).

## 13. Test and live never mix

- Every transaction, membership record and invoice stores its Razorpay environment (`TEST`, `LIVE`, or `NONE` for complimentary memberships and manual records).
- Fulfilment ignores a transaction from the other environment (`environment_mismatch`), and refunds refuse one.
- Introductory payments are counted per environment.
- With live keys, only `LIVE` and complimentary memberships grant access; test payments never count next to live keys.
- Live keys are never used outside a real production deployment, and the simulator overrides are refused with live keys.

## 14. Checking the keys

`pnpm razorpay:check` checks the test keys in `.env.local` against Razorpay (`GET /v1/orders?count=1`), without touching the database. It prints the result and the API host it called, never any part of the keys.

| Exit code | Meaning |
| --- | --- |
| 0 | The test keys were accepted. |
| 1 | No keys, rejected keys, Razorpay unreachable, or another failure (the message says which). |
| 2 | Live keys are configured: the check refuses to use them. |

Run it only when you intend to contact Razorpay with your own test keys. Automated tests never run it.

## 15. Test payments: cards, UPI and the simulator

With test keys, Razorpay Checkout accepts only test payment details and no money moves:

- Cards: a test card number from Razorpay's documentation ("Test card details"), any future expiry date and any CVV. Razorpay's test bank page then lets you choose success or failure.
- UPI: the UPI id `success@razorpay` completes the payment; `failure@razorpay` fails it.
- Other methods (netbanking, wallets) show Razorpay's test page, where you choose the outcome.

Try each FORGE path at least once: a successful payment (membership active, receipt and invoice), a failed one ("Your last checkout did not complete" with Razorpay's reason and "Try again"), a closed window ("Checkout closed. You have not been charged.") and a refund from Admin → Payments (access ends).

Automated tests never contact Razorpay. They use the local simulator in `tests/e2e/razorpay-sim` (see its README):

- It implements the Orders, Payments and Refunds REST API with Basic auth, Standard Checkout (`checkout.js`), Checkout signatures and signed webhooks. It binds to 127.0.0.1 and accepts only the `rzp_test_` fixture keys from `tests/e2e/support/constants.ts`.
- Its checkout window offers "Pay successfully", "Fail payment", "Pay with invalid signature", "Leave payment pending" and "Close", so every branch of sections 5 and 6 can be exercised. Control endpoints under `/sim/*` complete or fail pending payments and change how webhooks are delivered.
- Playwright starts it and points the app at it with `RAZORPAY_API_BASE_URL` and `RAZORPAY_CHECKOUT_URL` (`tests/e2e/support/env.ts`); both overrides are refused in production and with live keys. Integration tests start it in-process through `tests/integration/billing/razorpay-harness.ts`.

## 16. Testing

- Unit tests (`tests/unit/billing`, `tests/unit/payments`) cover prices, periods, copy, signatures, the credential check and the REST client with a mocked `fetch`.
- Integration tests (`tests/integration/billing`, `tests/integration/payments`) run against the in-process Razorpay simulator with the fixture test keys. They cover checkout, verification, provider and ownership mismatches, races between the callback and the webhook, duplicate events, invalid signatures, retries after a failed attempt, refunds (full and partial), revocations, complimentary grants, test and live separation, lifecycle jobs, invoices, the cron route, earnings, withdrawals, milestone payments and the Payment Shield.
- Command: `pnpm vitest run --maxWorkers=2 tests/unit/billing tests/integration/billing tests/unit/payments tests/integration/payments tests/unit/access`.
- Nothing in development or testing calls the live Razorpay API or starts a real payment.

## 17. Reconciliation

Every FORGE payment can be matched with Razorpay's records:

| FORGE | Razorpay |
| --- | --- |
| Transaction id | The order's `receipt` and `notes.transactionId` |
| `razorpayOrderId` | Order id (`order_…`) |
| `razorpayPaymentId` | Id of the captured payment (`pay_…`) |
| `razorpayRefundId` of a `REFUND` transaction | Refund id (`rfnd_…`) |
| The transaction's user | The order's `notes.userId` |
| `environment` (`TEST` or `LIVE`) | Test Mode or Live Mode |

- Admin → Payments lists every transaction with these ids, and every webhook delivery (`webhookEvents`) with its status (`PROCESSED`, `IGNORED` or `FAILED`) and error.
- To reconcile a period, compare the captured payments and refunds in the Razorpay Dashboard (Transactions, in the matching mode) with FORGE's `CAPTURED` and `REFUNDED` transactions and `REFUND` transactions of that environment. FORGE stores amounts in paise.
- A payment captured in Razorpay that FORGE has not fulfilled: check the transaction's environment, and the webhook deliveries for a `FAILED` one and its error. Razorpay retries deliveries that do not succeed. FORGE activates nothing on the Dashboard's word alone; if the payment cannot be fulfilled, refund it in the Razorpay Dashboard.

## 18. Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| "Payments are not configured yet" in development | No test keys in `.env.local`, or live keys (ignored outside production). Add `rzp_test_` keys and all three variables. |
| "Checkout is not open yet" in production | `RAZORPAY_LIVE_CHECKOUT_ENABLED` is not `true`. Set it after the merchant account and webhook are confirmed, then redeploy. |
| Startup fails naming a `RAZORPAY_*` variable | Keys set partly, a malformed key id, or a simulator override in production or with live keys. Fix the named variable. |
| Payments stay "being confirmed" | The webhook is not reaching FORGE. Check the URL, the secret and the enabled events in the Dashboard, and the last webhook time in Admin → Payments. |
| Webhooks answer 400 | The webhook secret differs from the Dashboard's, or a proxy changes the body. FORGE verifies the exact raw bytes. |
| Webhooks answer 503 | Razorpay is not configured in this deployment. |
| "We could not match this payment to your checkout" | The payment or order differs from the FORGE transaction (the `payments.provider_mismatch` log names the fields). Nothing was activated; refund the payment if money was taken. |
| A payment was captured but the membership is not active | Check the transaction's environment (test and live never mix) and `webhookEvents` for a `FAILED` delivery with its error (section 17). |
| Renewal reminders or expiry do not happen | The cron job is not calling `/api/cron/maintenance` with the right bearer token. |

## 19. Go-live checklist

1. Site live on its domain with the legal and contact pages (see `docs/DEPLOY-TELOSFORGE.md` §7 and §8).
2. With test keys, the payments in section 15 work on the deployed site, and the webhook shows as received in Admin → Payments.
3. Razorpay website verification approved and live keys issued.
4. Live Mode webhook created with the URL, its own secret and the five events above; automatic capture enabled.
5. `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` and `CRON_SECRET` set as hosting secrets; no `RAZORPAY_API_BASE_URL` or `RAZORPAY_CHECKOUT_URL`. Admin → Payments says "checkout closed".
6. Hourly cron calling `/api/cron/maintenance` with the bearer token.
7. `RAZORPAY_LIVE_CHECKOUT_ENABLED=true` and redeploy. Admin → Payments says "ready".
8. One small real membership purchase: the membership activates, the receipt and invoice arrive, the webhook shows as received. Refund it from Admin → Payments and confirm access ends.

To stop taking payments at any time, unset `RAZORPAY_LIVE_CHECKOUT_ENABLED` and redeploy: checkout closes while existing memberships, verification and webhooks keep working.
