# Razorpay in FORGE

How FORGE takes membership payments and (optionally) milestone payments through Razorpay, how to configure it, and how to check that it works. The binding rules are in `docs/ARCHITECTURE.md` §18 (membership and the Payment Shield) and §21 (payments); deployment steps are in `docs/DEPLOY-TELOSFORGE.md` §8. This document never contains a key or a secret, and none may be added to it.

## 1. Membership model

- Clients and freelancers use the marketplace with one FORGE membership. Staff accounts (Admin, Super Admin) never pay. Demo accounts never pay: they explore the simulated marketplace.
- A membership is prepaid for a month (`MONTHLY`) or a year (`ANNUAL`) at a time through Razorpay Standard Checkout. Nothing renews or charges automatically; one renewal reminder is sent in the last 3 days of a period.
- The next period can be bought in the last 31 days of a running one; it starts when the current period ends.
- Each account has at most one membership record (`subscriptions`): `PENDING` or `FAILED` until its first payment is captured, `ACTIVE` while a period runs, `EXPIRED` once it ends, is revoked, or a refund leaves no paid or complimentary time (section 9). A Super Admin can also grant complimentary periods (section 9).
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
| Reconciliation with Razorpay ("Check again", hourly job) | `src/server/services/payments/reconciliation.ts` |
| Payments flagged for review | `src/server/services/payments/review.ts`, Admin → Payments |
| Lifecycle jobs | `src/server/services/billing/subscriptions.ts`, `maintenance.ts`, route `src/app/api/cron/maintenance/route.ts`, `pnpm maintenance:run` |
| Configuration report (no network) | `src/server/payments/configuration.ts`, `pnpm razorpay:check`, Admin → Payments |
| Browser Checkout | `src/components/billing/use-razorpay-checkout.ts` (shared by `CheckoutButton` and `MilestonePayButton`) |

## 3. Configuration

All Razorpay settings are environment variables read through `env()` (`src/lib/env.ts`).

**Payment position (owner decision, 2026-12-14):** production uses Razorpay **live mode**, and the keys live only in the hosting platform's environment variables (encrypted; never a file). The owner has no live keys yet. New checkouts stay closed until `RAZORPAY_LIVE_CHECKOUT_ENABLED=true`, which is set after merchant activation and the webhook setup (section 19). Development runs without Razorpay keys. The local Razorpay simulator and its fixture `rzp_test_` keys exist only for the automated tests (sections 15 and 16); Razorpay test mode is not part of development, deployment or go-live. **Update (owner decision, 2026-12-18):** one checkout switch for both key types. In a real production deployment `RAZORPAY_LIVE_CHECKOUT_ENABLED=true` opens checkout with the keys it holds: live keys take real payments; test keys run Razorpay test mode, so the payment flow can be tried on the live site before the live keys exist (the owner's development copy may use the same test keys). In test mode anyone can get a membership with a test payment (no money moves). To go live, replace the test keys with the live keys; test memberships stop giving access next to live keys (section 13).

| Variable | Purpose |
| --- | --- |
| `RAZORPAY_KEY_ID` | In production, the live key id from the Razorpay Dashboard (`rzp_live_…`). The automated tests use a fixture `rzp_test_…` id. |
| `RAZORPAY_KEY_SECRET` | Key secret. Used for Basic auth and payment signatures. |
| `RAZORPAY_WEBHOOK_SECRET` | The secret entered when the Live Mode webhook was created in the Dashboard (section 8). |
| `RAZORPAY_LIVE_CHECKOUT_ENABLED` | `true` opens new checkouts in a real production deployment, with the keys it holds (owner decision 2026-12-18: one switch for both key types). With live keys members pay for real: leave it unset until the merchant account, domain and webhook are confirmed. With test keys the live site runs Razorpay test mode and anyone can get a membership with a test payment. |
| `RAZORPAY_API_BASE_URL`, `RAZORPAY_CHECKOUT_URL` | Overrides for the local Razorpay simulator only. Refused in production and with live keys. |
| `CRON_SECRET` | Bearer token for `/api/cron/maintenance` (at least 24 characters; required in production). |

The three Razorpay keys are set together or not at all; env validation names the variable at fault and never prints a value.

### Live keys and the test fixtures

- Live keys (`rzp_live_…`) are issued once Razorpay has verified the website and activated the merchant account; the owner has none yet. They belong only in the production hosting platform's environment variables. Outside a real production deployment FORGE ignores them, and in production new checkouts stay closed until `RAZORPAY_LIVE_CHECKOUT_ENABLED=true`.
- Test keys (`rzp_test_…`) appear as the automated tests' fixtures, against the local simulator (section 15), and, by owner decision 2026-12-18, as the owner's own Razorpay test keys for trying the payment flow (in development, and on the live site with `RAZORPAY_LIVE_CHECKOUT_ENABLED=true`). FORGE accepts the prefix so the tests run the same code path as production, and records what they create as `TEST`. Members never see environment wording (checkout, the status page, payment history, invoices and receipt emails look the same); admin pages label every record's environment (Live, Test mode, Off-platform), and staff see it on invoices.
- The Live Mode webhook (section 8) has its own secret, `RAZORPAY_WEBHOOK_SECRET`.

### The five states

`razorpayState()` decides what the site offers. Admin → Payments shows the state and the next step.

| State | When | What users see |
| --- | --- | --- |
| `not-configured` | No keys: development, and production until the live keys are set. | The membership pages show the same "Checkout is not open yet" notice as `checkout-closed` below; a milestone payment says "Payments are not configured yet." Pay buttons are disabled; prices and terms still show. |
| `live-keys-ignored` | Live keys outside a real production deployment (development, tests, local production builds). | Same as not configured. No real payment can start outside production. |
| `test-keys-ignored` | Test keys (`rzp_test_…`) in a real production deployment without `RAZORPAY_LIVE_CHECKOUT_ENABLED=true`. | Same as not configured: no checkout opens, and test payments never count toward access, so a test card never buys access by accident. Set the switch to try the flow in test mode, or replace the test keys with the live keys after merchant approval. |
| `checkout-closed` | Live keys in production, `RAZORPAY_LIVE_CHECKOUT_ENABLED` not set. | "Checkout is not open yet" with "Membership checkout is not open yet. Your account is saved, so you can come back here once payments open." (signed-out visitors on /pricing read "Membership checkout is not open yet. You can create an account and set up your profile now, and buy a membership once payments open."). Pay buttons are disabled; prices and terms still show. No link, banner or card says "Become a member", "Choose a plan" or "Renew membership" (the header link reads "About membership"). Existing payments are still verified, webhooks still processed and unfinished checkouts still reconciled. |
| `ready` | Live keys in production with `RAZORPAY_LIVE_CHECKOUT_ENABLED=true`; test keys outside a real production deployment (the automated tests' fixtures, or the owner's own test keys in development; the flag is not needed); or test keys in production with `RAZORPAY_LIVE_CHECKOUT_ENABLED=true` (test mode). | Checkout opens. In production test mode Admin → Payments says "Checkout is open in test mode" and warns that anyone can get a membership with a test payment. |

Every order-creating path (`createMembershipOrder`, `createMilestonePaymentOrder`) checks this on the server (`requireOpenCheckout()`), whatever the browser shows.

## 4. Prices and tax

- Prices come only from `platformSettings.pricing` (paise): `monthly`, `introMonthly` for the first `introPeriods` monthly purchases, and `annual`. The browser never sends an amount.
- Introductory payments are counted per Razorpay environment, and refunded introductory payments still count, so a refund cannot reset the offer.
- `platformSettings.billing.taxRatePercent` and `pricesIncludeTax` decide the charged total: when prices include tax the total is the plan price; otherwise tax is added on top. The order stores the subtotal and tax (`transactions.breakdown`); the invoice copies them.
- The plan cards, the pay button ("Pay ₹<amount> with Razorpay") and the annual saving all use the charged totals.

## 5. Membership checkout

1. `/membership` (or the setup wizard's membership step, or the billing pages) shows the plans. Accessible names: "Choose monthly", "Choose annual", "Pay ₹<amount> with Razorpay".
2. `membership.create_order` (membership exempt, verified email, CLIENT or FREELANCER, not demo, not staff) creates the Razorpay order, a `CREATED` transaction with the plan and whether the introductory price applied, and a `PENDING` membership record for a first purchase. A running membership can be renewed only in its last 31 days. A member has at most one open checkout (section 5.1).
3. The browser loads Checkout from the server-provided URL and opens it with the server's order id, key id and amount.
4. On success, `membership.verify_payment` sends the order id, payment id and signature to the server, which runs fulfilment (section 6).
5. If the signature is invalid, nothing is fulfilled. When Razorpay itself holds a payment attempt on the order that may still complete, the answer is `PENDING`: the browser goes to the status page and the webhook confirms the payment. Otherwise the checkout is marked `FAILED` ("We could not verify this payment.") and the customer sees the error with "Try again".
6. If the verify call gets no answer after Razorpay reported success (a network or server error, an expired session), the browser goes to the status page instead of offering a new checkout, so nobody pays twice.
7. On `payment.failed`, `membership.report_failure` marks the attempt `FAILED` with Razorpay's reason. Razorpay keeps its window open, so the customer can retry on the same order; a retry that is still in flight moves the checkout back to `PENDING`, and a captured retry is fulfilled as usual.
8. When the window closes without success, `membership.check_status` asks Razorpay about the order's payments: `PAID` (already fulfilled), `PENDING` (a payment attempt may still complete; the browser goes to the status page) or `NOT_PAID` (the checkout is closed as `FAILED` with Razorpay's reason for a failed attempt, or "Checkout was closed before a payment was made."; the customer sees the failure reason with "Try again", or "Checkout closed. You have not been charged." when no payment was attempted).

Nothing renews or charges automatically. Cancel stops renewal reminders; access continues until the paid period ends; resume undoes it while the period runs.

### 5.1 One open checkout per member

- A member has at most one open (`CREATED` or `PENDING`) membership checkout. The database enforces it with the unique partial index `one_open_membership_checkout` on `transactions` (`{ user: 1 }` where `kind` is `SUBSCRIPTION_PAYMENT`, `status` is `CREATED` or `PENDING` and `isDemo` is false). Partial indexes with `$in` need MongoDB 6.0 or later; `pnpm db:init` builds it, after closing the extra open checkouts a database written before the index may hold (the newest stays open, the older ones are replaced by it).
- Starting a checkout while one is open hands out the open one again when it is `CREATED` (no payment attempt in flight), for the same plan, amount and Razorpay mode, and less than 30 minutes old. Otherwise the open one is marked `FAILED` ("Replaced by a newer checkout.", with `supersededBy` pointing at the new one) in the same database transaction that records the new checkout. Checkouts started at the same moment (two tabs, a double click) end with exactly one open.
- The price, the introductory price and the renewal window are decided when the order is created and checked again at fulfilment.
- Money Razorpay has captured is never lost. If a payment still arrives for a replaced checkout, a checkout the stale-checkout job closed ("Checkout expired"), or one that no longer fits (the introductory payments were used up meanwhile, or another payment already took the membership beyond the 31-day renewal window), FORGE records it, grants the period it paid for at the price actually paid, and flags it for review. Admin → Payments shows how many payments need review ("Show payments to review"), marks them "Needs review", and the payment drawer shows why, the period it bought and "Mark as reviewed" (audited). Whether to refund is the admin's decision (section 9).
- The status page of a replaced checkout says it was replaced, and that a payment made on it anyway still counts.

## 6. Fulfilment rules

`fulfilOrder()` is the only function that activates a membership or settles a milestone. It is reached from the Checkout callback and from the webhook, and both may race. A payment counts only when all of these hold:

- (a) Signature: the Checkout callback's `razorpay_signature` equals HMAC-SHA256(`order_id|payment_id`, key secret), compared in constant time. Webhooks are authenticated by their own signature (section 8).
- (b) Provider fetch: the payment fetched from Razorpay belongs to the order and matches the transaction's amount and currency, and the order fetched from Razorpay matches the transaction's amount, currency and receipt (the transaction id). An authorized payment is captured first; a payment that is not captured leaves the checkout `PENDING`.
- (c) Ownership: the order's notes carry the transaction's user id (FORGE writes it into every order it creates; a missing or different id is refused), and the verify action only accepts the caller's own checkout.

Any mismatch refuses the payment ("We could not match this payment to your checkout") and logs `payments.provider_mismatch` with the fields that differ; nothing is granted.

Then, in one database transaction: a conditional update moves the transaction from `CREATED`, `PENDING` or `FAILED` to `CAPTURED` (a second caller finds nothing to claim; `FAILED` is included because Razorpay accepts retries on the same order, and because a payment on a replaced or expired checkout still counts), the membership period is extended from the later of now and the current period end and recorded on the payment (`membership.periodStart` and `periodEnd`, used by refunds), the review checks of section 5.1 run, the invoice is issued, and the user is notified and sent a receipt. Fulfilments for one member are serialised by the write to their membership record, so two payments confirmed at the same moment see each other. Records from the other Razorpay environment are ignored (section 13). It is reached from the Checkout callback, the webhook and reconciliation (section 17).

## 7. Payment status page

`/membership/status?tx=<transactionId>` shows a checkout's state from the server, for its owner only:

- waiting (`CREATED` or `PENDING`): refreshes every 3 seconds for up to 2 minutes, then offers "Check again" and support. "Check again" (`membership.recheck_payment`, the checkout's owner only, 6 checks per 10 minutes) asks Razorpay about the order now and settles it like the webhook would (section 17);
- active (`CAPTURED`): "Payment received", with links to continue, the invoice and billing;
- failed: Razorpay's reason, "Your membership was not changed", and "Try again"; a replaced checkout says so instead (section 5.1).

The page never activates anything itself: confirmation arrives through the verify action, the webhook or reconciliation.

## 8. Webhooks

Register one webhook in the Razorpay Dashboard in Live Mode (Account & Settings → Webhooks) once the merchant account is activated (`docs/DEPLOY-TELOSFORGE.md` §8):

- URL: `<APP_URL>/api/webhooks/razorpay` (Admin → Payments shows the exact URL).
- Secret: a long random value, stored as `RAZORPAY_WEBHOOK_SECRET` (an encrypted hosting variable).
- Events: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`.
- Enable automatic capture of payments in the Dashboard (FORGE also captures authorized payments itself).

Handling:

- The signature header `X-Razorpay-Signature` must be the HMAC-SHA256 of the exact raw body with the webhook secret.
- Deliveries are deduplicated on `X-Razorpay-Event-Id` in `webhookEvents`; a delivery already handled has no effect except that the event's `duplicateCount` goes up by one and `lastDuplicateAt` is set. Admin → Payments → Webhook events shows the count ("Repeat deliveries").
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

- Refunds (`refundTransaction`, permission `admin.payments.manage`, Admin → Payments): a full refund of a captured Razorpay membership or milestone payment through the Refunds API. FORGE records a `REFUND` transaction, marks the payment `REFUNDED`, voids its invoice, removes the membership period it bought (below), audits and notifies. A refund started in the Razorpay Dashboard arrives as `refund.processed` and is recorded the same way. The Razorpay refund id is unique, so nothing is recorded twice.
- Partial refunds (possible only from the Razorpay Dashboard) are each recorded as a `REFUND` transaction. A partial refund keeps the membership as it is. Once the refunds of a payment add up to its amount, the payment is treated as fully refunded: `REFUNDED`, invoice voided, period removed. Until then the refunded part no longer counts as paid through FORGE (section 11).
- What a full refund does to a membership: it removes exactly the period that payment bought (recorded on the payment at fulfilment). The part of that period still to come is taken out and the membership end moves back by that much:
  - a prepaid renewal that has not started disappears whole, and the membership ends when the current period ends, as before the renewal;
  - for the period running now, the rest of it goes; a later paid period, or complimentary days a Super Admin granted, move forward and start now;
  - access ends at once (`EXPIRED`, reason `REFUNDED`) only when nothing paid or complimentary is left;
  - a period that has already ended changes nothing; a payment captured before FORGE recorded periods ends the membership at once.
  The member is told the new end date, or that the membership has ended.
- A milestone payment refunded in full puts the milestone back to unpaid (`markMilestonePaymentRefunded`, in the same database transaction), so the approved milestone can be paid again; the client and the freelancer are notified, and the refund shows in the client's payment history. A partial refund leaves the milestone marked as paid; the refunded part no longer counts as paid through FORGE (section 11).
- Complimentary memberships (`grantComplimentaryMembership`, Super Admin only): 1 to 24 months from the end of a running period or from now, with a reason. No transaction, no invoice, never revenue; source `COMPLIMENTARY`, environment `NONE`. Audited and notified.
- Revocation (`revokeMembership`, Super Admin only): ends a running membership now (`EXPIRED`, reason `REVOKED`), with a reason. Audited and notified.

When a refund or a revocation ends or shortens a membership, the change applies on the next request: the Payment Shield reads the membership from the database every time.

## 10. Milestone payments

Off by default: contracts copy `features.milestonePaymentsMode` when they are created, and only `RAZORPAY` contracts can be paid through FORGE (`OFF_PLATFORM` contracts record payments made directly).

- Only the contract's client, with a membership and a verified email, can pay an `APPROVED`, unpaid milestone of an active, completed or cancelled contract. Cancelling a contract cancels its milestones that were not approved, so on a cancelled contract only the approved, unpaid milestones can be paid, and nothing else; the cancel dialog and the contract page say so. The amount is the milestone's, read on the server. Demo contracts and demo accounts never pay or receive payments.
- An open order for the same milestone is reused, and a payment being confirmed blocks a second checkout until it is settled (by the webhook, or by the hourly reconciliation if the webhook never arrives, section 17).
- Verification, failures and closing the window work as for memberships (sections 5 and 6).
- Fulfilment calls the contracts domain's `markMilestonePaidOnPlatform(milestoneId, transactionId, session)`, issues the client's invoice and notifies the freelancer.
- FORGE never claims escrow, payment protection or guaranteed payouts.

## 11. Earnings and withdrawals

- Earnings (`getFreelancerEarningsSummary`, `getClientSpendingSummary`) separate money paid through FORGE (captured milestone payments less their partial refunds; fully refunded payments drop out) from records of payments made outside FORGE, and never include membership payments. The amounts paid through FORGE and the withdrawable balance are summed by one aggregation that joins each payment's refunds through the `refundOf` index.
- Refunds of milestone payments show on the contract page (to both parties), in the client's payment history (`/client/payments`) and in the freelancer's ("Payments through FORGE" on `/dashboard/earnings`).
- Withdrawals are off by default (`features.withdrawalsEnabled`). When on, a freelancer can ask for a payout of money collected through FORGE, up to the available balance; requests are serialised per freelancer so they cannot overdraw.
- Payout details (a UPI id, or a bank account number and IFSC) are encrypted (AES-256-GCM, key derived from `BETTER_AUTH_SECRET`); only a masked copy is shown. A Super Admin can view the full details; every view is audited.
- An admin approves, rejects (with a reason) or marks a request paid (with the bank reference). Marking it paid records a `WITHDRAWAL_PAYOUT` transaction (`RECORDED`, provider `MANUAL`); the transfer itself is made outside FORGE.

## 12. Maintenance

The maintenance run, in this order: expires ended memberships, sends one renewal reminder per period in its last 3 days (not for cancelled memberships), reconciles unfinished checkouts with Razorpay (section 17), marks checkouts left `CREATED` for more than 24 hours as failed ("Checkout expired"), writes `EXPIRED` on job invitations past their expiry, and retries queued emails. Every job is idempotent; one failing job does not stop the others.

- Cron route: `GET` or `POST /api/cron/maintenance` with `Authorization: Bearer <CRON_SECRET>`. 401 without a valid token, 503 when `CRON_SECRET` is not set, 200 with counts, 500 when a job failed (the response names it). Call it hourly.
- From a shell: `pnpm maintenance:run` (uses the environment the script is given; prints the counts and exits with 1 when a job failed).

## 13. Test and live never mix

- Every transaction, membership record and invoice stores its Razorpay environment (`TEST`, `LIVE`, or `NONE` for complimentary memberships and manual records).
- Fulfilment ignores a transaction from the other environment (`environment_mismatch`), and refunds refuse one.
- Introductory payments are counted per environment.
- With live keys, only `LIVE` and complimentary memberships grant access; test payments never count next to live keys.
- A real production deployment uses test keys only while `RAZORPAY_LIVE_CHECKOUT_ENABLED=true` (`testKeysAllowedFor()` in `src/lib/env.ts`, shared by the checkout state and the access rules): checkout then opens in test mode and `TEST` memberships give access until live keys replace the test keys.
- Live keys are never used outside a real production deployment, and the simulator overrides are refused with live keys.

## 14. Checking the configuration

`pnpm razorpay:check` reports how the environment it is given configures Razorpay, **without any network call** and without touching the database: the state from `razorpayState()` with its explanation and next step, the key mode (test, live or none; never any part of a key), whether the webhook secret is set, the webhook URL to register (`absoluteUrl("/api/webhooks/razorpay")`) and the events to enable. Admin → Payments shows the same report for the running deployment.

Like every CLI script, it runs as development unless `NODE_ENV` is set. To check the production configuration, run `NODE_ENV=production pnpm razorpay:check` with the production variables exported, as for `db:init` (`docs/DEPLOY-TELOSFORGE.md` §6). Without `NODE_ENV=production` it reports the state of a development process instead: live keys show as `live-keys-ignored` and test keys as `ready`.

| Exit code | Meaning |
| --- | --- |
| 0 | The report was printed (whatever the state). |
| 1 | The environment is invalid (the message names the variables, never their values). |

Whether Razorpay accepts the live keys shows only at go-live: open the real checkout once and make the one small real purchase of section 19 (steps 7 and 8), then watch the webhook arrive in Admin → Payments.

## 15. The Razorpay simulator (automated tests only)

Razorpay test mode is not part of FORGE's development or deployment: development runs without keys, and production uses live keys. Checkout is exercised by the automated tests, which never contact Razorpay. They use the local simulator in `tests/e2e/razorpay-sim` (see its README):

- It implements the Orders, Payments and Refunds REST API with Basic auth, Standard Checkout (`checkout.js`), Checkout signatures and signed webhooks. It binds to 127.0.0.1 and accepts only the `rzp_test_` fixture keys from `tests/e2e/support/constants.ts`.
- Its checkout window offers "Pay successfully", "Fail payment", "Pay with invalid signature", "Leave payment pending" and "Close", so every branch of sections 5 and 6 can be exercised. Control endpoints under `/sim/*` complete or fail pending payments and change how webhooks are delivered.
- Playwright starts it and points the app at it with `RAZORPAY_API_BASE_URL` and `RAZORPAY_CHECKOUT_URL` (`tests/e2e/support/env.ts`); both overrides are refused in production and with live keys. Integration tests start it in-process through `tests/integration/billing/razorpay-harness.ts`.
- The Playwright suite drives the membership paths through it on desktop and mobile: a successful payment, a failed one and its retry, a closed window ("Checkout closed. You have not been charged."), a pending payment confirmed later, an invalid signature, duplicate and forged webhooks, and a refund made through the simulator's API that ends access. Section 16 lists what the Vitest suites cover.

## 16. Testing

- Unit tests (`tests/unit/billing`, `tests/unit/payments`) cover prices, periods, copy, signatures, the configuration report (no network call, no key printed) and the REST client with a mocked `fetch`.
- Integration tests (`tests/integration/billing`, `tests/integration/payments`) run against the in-process Razorpay simulator with the fixture test keys. They cover checkout, verification, provider and ownership mismatches, races between the callback and the webhook, duplicate events (counted, not handled again), invalid signatures, retries after a failed attempt, one open checkout per member (parallel starts, reuse, replacement, late payments for replaced checkouts, the introductory limit and the renewal window under concurrency, review flags), reconciliation (captured, authorized, failed, no payment, already fulfilled, the job's selection and limit, "Check again" and its rate limit), refunds (partial, and full ones removing exactly the period bought), revocations, complimentary grants, test and live separation, lifecycle jobs, invoices, the cron route, earnings, withdrawals, milestone payments (including cancelled contracts and refunds) and the Payment Shield.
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
| `environment` (`LIVE`; `TEST` only in the automated tests) | Live Mode |

- Admin → Payments lists every transaction with these ids, and every webhook delivery (`webhookEvents`) with its status (`PROCESSED`, `IGNORED` or `FAILED`) and error.
- To reconcile a period, compare the captured payments and refunds in the Razorpay Dashboard (Transactions, in the matching mode) with FORGE's `CAPTURED` and `REFUNDED` transactions and `REFUND` transactions of that environment. FORGE stores amounts in paise.
- A payment captured in Razorpay that FORGE has not fulfilled: FORGE finds it itself (below). If it is still not fulfilled, check the transaction's environment, and the webhook deliveries for a `FAILED` one and its error. Razorpay retries deliveries that do not succeed. FORGE activates nothing on the Dashboard's word alone; if the payment cannot be fulfilled, refund it in the Razorpay Dashboard.

### Automatic reconciliation

When a checkout has not finished in FORGE (the webhook never arrived, for example because it was set up wrongly at go-live, or the browser closed mid-payment), FORGE asks Razorpay for the order's payments (`GET /v1/orders/{id}/payments`) and settles the checkout through the same idempotent paths as the webhook:

| Razorpay holds | FORGE does |
| --- | --- |
| A captured payment | Fulfils it (section 6). |
| An authorized payment | Captures it, then fulfils it. |
| A payment still being made | Keeps the checkout `PENDING`. |
| Only failed payments | Marks an open checkout `FAILED` with Razorpay's reason and tells the member. |
| No payment | Nothing (the stale-checkout job closes the checkout after 24 hours). |
| — (already `CAPTURED` or `REFUNDED` in FORGE) | Nothing: no second period, invoice or receipt. |

- The hourly maintenance run reconciles real `CREATED`, `PENDING` and `FAILED` Razorpay checkouts (membership and milestone) in the current Razorpay mode that are 10 minutes to 7 days old, at most 50 per run, least recently checked first (`lastReconciledAt`). It does nothing without keys.
- "Check again" on the payment status page reconciles one checkout at once, for its owner only, at most 6 times in 10 minutes.
- A late payment found this way on a replaced or no-longer-eligible checkout is granted and flagged for review like any other (section 5.1).
- Automated tests run reconciliation only against the simulator or a mocked provider.

## 18. Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| "Checkout is not open yet" in development | Expected: development has no Razorpay keys, and live keys are ignored outside production. Grant complimentary months to try member features; checkout itself is tested against the simulator (section 15). |
| "Checkout is not open yet" in production | No live keys yet (Admin → Payments says "Payments are not configured"); test keys on the production host (Admin → Payments says "Test keys are ignored here"); or `RAZORPAY_LIVE_CHECKOUT_ENABLED` is not `true`. Set the flag to open checkout: with test keys the site runs test mode; with live keys set it once the merchant account and webhook are confirmed. Redeploy after each change. |
| "Content Security Policy" errors in the browser console on the checkout | The page policy (`src/server/security/csp.ts`) blocks an address Razorpay Checkout uses. Set `RAZORPAY_LIVE_CHECKOUT_ENABLED` back to false and redeploy, then have the policy updated for the blocked address (`docs/DEPLOY-TELOSFORGE.md` §8 step 7). |
| Startup fails naming a `RAZORPAY_*` variable | Keys set partly, a malformed key id, or a simulator override in production or with live keys. Fix the named variable. |
| Payments stay "being confirmed" | The webhook is not reaching FORGE. Reconciliation settles such checkouts within the hour (or at once with "Check again"), but fix the cause: check the URL, the secret and the enabled events in the Dashboard, and the last webhook time in Admin → Payments. |
| Admin → Payments says payments need review | A payment arrived for a replaced or expired checkout, or after its introductory price or renewal window stopped applying (section 5.1). The member has the period they paid for; decide whether to refund, then "Mark as reviewed". |
| Webhooks answer 400 | The webhook secret differs from the Dashboard's, or a proxy changes the body. FORGE verifies the exact raw bytes. |
| Webhooks answer 503 | Razorpay is not configured in this deployment. |
| "We could not match this payment to your checkout" | The payment or order differs from the FORGE transaction (the `payments.provider_mismatch` log names the fields). Nothing was activated; refund the payment if money was taken. |
| A payment was captured but the membership is not active | Check the transaction's environment (test and live never mix) and `webhookEvents` for a `FAILED` delivery with its error (section 17). |
| Renewal reminders or expiry do not happen | The cron job is not calling `/api/cron/maintenance` with the right bearer token. |

## 19. Go-live checklist

No step uses test keys or Razorpay test mode. `docs/DEPLOY-TELOSFORGE.md` §8 has the same steps in more detail and wins if the two differ.

1. Site live on its domain with the legal and contact pages (see `docs/DEPLOY-TELOSFORGE.md` §7 and §8).
2. Razorpay website verification approved, the merchant account activated and live keys issued.
3. Live Mode webhook created with the URL, its own secret and the five events above; automatic capture enabled.
4. `RAZORPAY_KEY_ID` (`rzp_live_…`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` and `CRON_SECRET` set as the hosting platform's encrypted environment variables; no `RAZORPAY_API_BASE_URL` or `RAZORPAY_CHECKOUT_URL`. Admin → Payments says "Checkout is not open yet" (badge "Checkout closed").
5. Hourly cron calling `/api/cron/maintenance` with the bearer token.
6. `RAZORPAY_LIVE_CHECKOUT_ENABLED=true` and redeploy. Admin → Payments says "Checkout is open" (badge "Checkout open").
7. Before the first real purchase, open the real checkout once with the browser console open, as an account without a membership: Razorpay's window opens, the console shows no "Content Security Policy" errors, and closing the window charges nothing.
8. One small real membership purchase: the membership activates, the receipt and invoice arrive, the webhook shows as received. Refund it from Admin → Payments and confirm access ends.

To stop taking payments at any time, unset `RAZORPAY_LIVE_CHECKOUT_ENABLED` and redeploy: checkout closes while existing memberships, verification and webhooks keep working.
