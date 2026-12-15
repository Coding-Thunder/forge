# FORGE end-to-end tests (Playwright)

The suite runs the production build (the standalone server, started by `scripts/start.mjs` exactly as in production) against a dedicated database, `forge_e2e` on the local dev MongoDB, and a local Razorpay simulator. It runs in two projects: desktop (1440×900) and mobile (Pixel 7), both in the installed Google Chrome. This page is for whoever writes the journey, wizard and Payment Shield specs.

## Prerequisites

1. The dev MongoDB replica set must be running: `pnpm db:dev` (127.0.0.1:27018). The suite never uses port 27017 or the dev database `forge`.
2. A current production build must exist: `pnpm build`. Before the app starts, `support/standalone.ts` refuses with the fix named when `.next/BUILD_ID` is missing, when `.next/standalone` is missing or older than the last build (a different `BUILD_ID`), or when the last build's static files were not copied into it. The harness never builds, because other processes share `.next/`. Rebuild after app changes.
3. Google Chrome must be installed. Every project uses `channel: "chrome"`. Never run `playwright install`: Playwright 1.66's own Chromium is not downloaded on this machine.

## Commands

| What | Command |
| --- | --- |
| Full suite (both projects) | `pnpm exec playwright test` (same as `pnpm test:e2e`) |
| One project | `pnpm exec playwright test --project=desktop` |
| By tag | `pnpm exec playwright test --grep @payment-shield` |
| Harness self-tests only (no app, no build needed) | `E2E_SIM_ONLY=1 E2E_SKIP_RESET=1 pnpm exec playwright test tests/e2e/harness` |
| Harness unit tests (Vitest) | `pnpm vitest run tests/unit/e2e-harness --maxWorkers=2` |
| HTML report | `pnpm exec playwright show-report` (in `playwright-report/`) |

JSON results are written to `test-results/e2e-results.json`. Traces and screenshots of failures are in `test-results/e2e-artifacts/`. The latest recorded full runs, with counts per spec file and project, are in [RESULTS.md](RESULTS.md).

| Variable | Effect |
| --- | --- |
| `E2E_WORKERS` | Number of workers (default 2; the machine is shared). |
| `E2E_SIM_ONLY=1` | Runs only the simulator and only the `tests/e2e/harness` specs. The app is not started. |
| `E2E_SKIP_RESET=1` | Keeps the `forge_e2e` data and uploads from the last run. It needs one earlier run without it. |
| `E2E_REUSE_SERVER=1` | Reuses whatever listens on 127.0.0.1:4010 and 127.0.0.1:3200. Use it only with servers this harness started: `pnpm exec tsx tests/e2e/razorpay-sim/server.ts` and `pnpm exec tsx tests/e2e/support/start-app.ts`. A reused app keeps its caches (platform settings for up to 60 s) across the reset. |
| `E2E_SERVER_LOGS=1` | Pipes the stdout of the servers. stderr is always shown. |
| `E2E_RUN_ID` | Set by the global setup. It makes emails and client IPs unique per run. |

## What happens in a run

1. **Simulator** (top-level `webServer`): `tests/e2e/razorpay-sim/server.ts` starts on 127.0.0.1:4010 with the fixture test keys.
2. **Global setup** (`tests/e2e/global-setup.ts`), unless `E2E_SKIP_RESET=1`:
   - `tests/e2e/support/reset-db.ts` runs under tsx with the explicit E2E environment. It calls `guardScriptTarget`, marks the database development (`markLocalDevelopmentDatabase`), calls `assertSafeForDestructiveOperation("e2e database reset")`, then drops every collection except `forgeMeta`.
   - `scripts/db-init.ts` and `scripts/bootstrap-admin.ts` run next. The bootstrap creates the fixture super admin, `E2E_SUPER_ADMIN` in `support/constants.ts`.
   - `.data/e2e-uploads` is emptied.
   - In every mode, the simulator is reset and pointed at `http://127.0.0.1:3200/api/webhooks/razorpay`.
3. **App** (the `webServer` of the `app-server` project): `tests/e2e/support/start-app.ts` checks the standalone build and that `forge_e2e` is reachable, then runs `node scripts/start.mjs -p 3200 -H 127.0.0.1`, the production start script. It starts after the reset. Its preflight test, `tests/e2e/app.setup.ts`, checks the health endpoint, the super admin and the simulator; `tests/e2e/staff.setup.ts` then signs the bootstrapped super admin in once and saves the session to `.auth/super-admin.json` (git-ignored) for `createStaffAccount`.
4. **desktop** and **mobile** run every `*.spec.ts`. Both depend on `app-server`, so a failed preflight skips them with a clear message.

The setup refuses with a clear message when MongoDB is down ("run `pnpm db:dev`"), when the build is missing or stale, or when a guard refuses the target.

## The hermetic environment

`tests/e2e/support/env.ts` sets EVERY key of the `src/lib/env.ts` schema:

- `NODE_ENV=production` and `FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION=true`;
- `APP_URL=http://127.0.0.1:3200`, plus `MONGODB_URI` and `MONGODB_DB_NAME` for `forge_e2e`;
- fixture `BETTER_AUTH_SECRET` and `CRON_SECRET`;
- `EMAIL_TRANSPORT=outbox`, and `STORAGE_DRIVER=local` in `.data/e2e-uploads`;
- the fixture `rzp_test_` keys, with `RAZORPAY_API_BASE_URL` and `RAZORPAY_CHECKOUT_URL` pointing at the simulator;
- `CLIENT_IP_HEADER=""`, so the rate limits key on each test's own `X-Forwarded-For` address (`clientIp`);
- `""` for every other key.

`scripts/start.mjs` loads env files the way `next start` does: only for keys missing from its environment, and `""` counts as present. So no developer env file can add S3, SMTP, Resend, a dev database or real Razorpay keys. `parseEnv` treats `""` as unset.

Child processes inherit only allow-listed system variables (PATH, HOME, locale, temp dirs). `tests/unit/e2e-harness/e2e-env.test.ts` fails when the schema gains a key this file does not set (`tsc` fails too). It also checks the precedence with real `@next/env` and fake env files.

## Writing specs

Import from the harness, never straight from `@playwright/test`:

```ts
import { expect, test } from "../support/fixtures";
import { registerWithRole, verifyEmailViaOutbox, signIn, signOut } from "../support/flows/auth";

test.describe("freelancer journey", { tag: ["@journey-freelancer", "@smoke"] }, () => {
  test("registers, verifies and reaches the wizard", async ({ page, db, newAccount }) => {
    const account = newAccount("FREELANCER");
    await test.step("register and choose the role", () => registerWithRole(page, account, db));
    await test.step("verify the email from the outbox", () => verifyEmailViaOutbox(page, db, account.email));
    await expect(page).toHaveURL(/\/verify-email|\/onboarding/);
  });
});
```

### Fixtures (`support/fixtures.ts`)

- **Page health** runs automatically for every test that uses `page` or `context`:
  - console errors, uncaught page errors and 5xx responses from the app or the simulator fail the test;
  - 4xx responses are attached (`page-health.json`) and annotated `http-4xx`, but never fail it;
  - allow expected problems per file or block with `test.use({ allowedConsoleErrors: [/.../], allowedServerErrors: ["/api/x"] })`;
  - `test.use({ pageHealth: "report" })` only reports.
- **`clientIp`** gives each test its own `X-Forwarded-For` address (198.18.0.0/15). The page, its context and the `request` fixture send it, so the app's per-IP rate limits (sign-up: 5 per hour) never collide between tests. Do not `test.use({ extraHTTPHeaders })` without keeping that header.
- **`uniqueEmail(role)`** and **`newAccount(role)`** return collision-free accounts (per test, worker and run) on `@e2e.forge.test`. The outbox records that domain; `.invalid` addresses are skipped by the mailer. Passwords meet the sign-up rules.
- **`db`** (worker-scoped, `support/db.ts`) is a forge_e2e helper. It refuses any other URI, and writes need the development marker. It provides:
  - `findUserByEmail`, `waitForUser`, `setEmailVerified`, `setUserStatus`;
  - `emailsTo`, `latestEmailTo(address, subject)` (waits, and lists the subjects seen when it times out), `emailLink(address, subject, /pattern/)`;
  - `subscriptionsFor`, `currentSubscription`, `transactionsFor`, `latestTransaction`, `transactionByOrderId`, `invoicesFor`;
  - `setSubscriptionPeriodEnd(userId, date)`, `expireMembership(userId)`, `setMembershipEndingIn(userId, ms)`;
  - `webhookEvents`, `notificationsFor`, `auditLogs`, `platformSettings`.
  The app caches platform settings for up to 60 s: avoid specs that depend on changing them mid-run.
- **`sim`** (worker-scoped `SimulatorClient`): see the simulator section below.

### Other helpers

- **`support/flows/auth.ts`**:
  - `register`, `chooseRole`, `registerWithRole`, `verifyEmailViaOutbox`, `signIn`, `signOut`, `hasSessionCookie`;
  - all locators live in `authUi` (role and label locators only).
  - The wizard, journey and Payment Shield specs run them against the real pages.
  - `harness/auth-flows.spec.ts` exercises the helpers' locators and waits against small mock pages; keep it passing when you change them.
- **UI flows** (`support/flows/`), role and label locators only:
  - `onboarding.ts`: one helper per wizard step for both roles, and `newAccountAtMembershipStep` (registered, verified, at step 9, unpaid);
  - `payments.ts`: plan cards and the simulator's Checkout (`openCheckout`, `chooseCheckoutOutcome`, `payForMembership`), `membershipPricing(db)` and `rupees(paise)`;
  - `member.ts`: `createMember(page, db, account)`, a paying member on the dashboard in one call;
  - `jobs.ts`, `contracts.ts`, `messages.ts`: post a job, search with filters (sidebar from 1024 px, the Filters sheet below), apply, hire with milestones, deliver, approve, record and confirm a payment made outside FORGE, and message (`sendMessage` waits for the "Sent" receipt, not only the optimistic copy);
  - `shield.ts`: the unpaid states (`createUnpaidAccount`), cancelling, refunds and the maintenance cron;
  - `ui.ts`: pickers, selects, file choosers, field errors, DataTable rows and cells (a table from 768 px, cards below) and confirm dialogs;
  - `activity.ts`: real marketplace activity for the admin specs (`createMemberPair`, `postAndApply`, `messageApplicant`, `hireApplicant`, `payMilestoneOffPlatform`, `openDispute`, `reportJob`);
  - `admin.ts`: the console (`openAdminArea` through the sidebar or the phone's navigation sheet, `searchList`, `filterList`, `findRowOnPages`), staff accounts made the way FORGE makes them (`createStaffAccount`: register, verify, promoted with "Change role" by the bootstrapped super admin, then signed in), `suspendUser`/`reactivateUser`, `moderateJob`, `startSupportView`/`endSupportView`, `filterAuditLog`, `saveSettings` and `settingsFormInput`.
- **`support/parties.ts`**: `openParty(browser, testInfo, pageHealthMonitor, { storageState })`, another person in the same test (own context, the project's device, the test's client IP and page-health watch); close them with `closeParties` in a `finally`.
- **`support/server-actions.ts`**: `callServerAction` and `expectActionRefused(page, { file, name, path, input })` post a server action the way the browser does (its id comes from the production build's `.next/server/server-reference-manifest.json`), so a spec proves the SERVER refuses a mutation even when the UI hides the control.
- **`support/layout.ts`**: `expectNoHorizontalOverflow(page, where)` (soft: names the elements that stick out), `VIEWPORTS` (360, 768 and 1440 px) and `expectLoadingSkeleton` (holds the navigation request back and checks the route's loading.tsx skeleton).
- **`db` extras** (`support/db.ts`): `countDocuments`, `idsOf`, `demoRecordCounts`, `userIdByEmail`, `supportSessionsFor`, and `withLock(name, "shared" | "exclusive", run)`, a cross-worker reader-writer lease for the few specs that change platform-wide state: `platform-settings` (any spec that saves the settings), `demo-data` (the demo-safety and showcase sign-in specs write; crawls read) and `maintenance-cron` (the lifecycle spec moves a period end into the past and runs the cron, which expires every lapsed membership, under one exclusive hold).
- **`support/policy.ts`** loads `src/server/access/policy.ts`, so the Payment Shield specs check every member-only page and route handler the policy lists.
- **`support/marketplace.ts`**: a worker-scoped, read-only sample (a paying client's job with a private attachment and a paying freelancer's proposal) for checks that need someone else's content.
- **`support/crawler.ts`**:
  - `crawl(page, { start: "/", baseURL, maxPages })` does a breadth-first, same-origin crawl over `a[href]`;
  - it skips `/api/`, `/_next/`, `mailto:`, `tel:`, `javascript:`, hash-only links, sign-out/logout links, `download` links and file links;
  - it records each page's final status, redirects, console errors, page errors and FORGE's not-found or error screens served with HTTP 200 (streamed pages keep the status they started with);
  - `expectCrawlHealthy(report, { allowedStatuses, allowedConsoleErrors, ignoreUrls })` fails with every problem listed.
  Pass the `baseURL` fixture. Crawl as each role: sign in first; the crawler reuses the page's cookies.
- **`support/webhook-receiver.ts`**: a throwaway local HTTP receiver, for tests of webhook delivery itself.

## Payments with the simulator

Read `tests/e2e/razorpay-sim/README.md`. In short:

- The app opens Checkout from `RAZORPAY_CHECKOUT_URL`. The simulator's modal appears on the app page as `page.getByRole("dialog", { name: "Razorpay test checkout (simulator)" })`, with the buttons **Pay successfully**, **Fail payment**, **Pay with invalid signature**, **Leave payment pending** and **Close**.
- Webhooks go to `http://127.0.0.1:3200/api/webhooks/razorpay`, signed with the fixture webhook secret. Wait for them with `sim.waitForDeliveries({ email }, n)` or for their effect in `db`.
- Parallel safety: workers share one simulator, so:
  - never call `sim.reset()` in a spec;
  - scope settings to your payer email (the app passes `prefill.email`) before opening Checkout, for example `await sim.configure({ scope: { email: account.email }, webhookMode: "manual" })`;
  - read state with `sim.state({ email })` / `sim.paymentsFor(email)`.

Payment Shield recipes. Check pages, API routes and actions for each state.

| State | How |
| --- | --- |
| Unpaid | A new account that never pays. |
| Pending | **Leave payment pending**, or **Pay successfully** with `webhookMode: "manual"` for that email so the server never hears back. Later use `sim.completePayment(id)` or `sim.flushWebhooks({ email })`. |
| Failed | **Fail payment**, or `sim.failPayment(pendingPaymentId)`. |
| Invalid signature | **Pay with invalid signature** (the client-side forgery). Also try `sim.forgeWebhook({ paymentId })`: the app must reject the event and must not unlock. |
| Duplicates and replays | `duplicateDeliveries: 3` for the email, or `sim.replayWebhook(eventId)`: one activation only. |
| Expired | `db.expireMembership(userId)` or `db.setSubscriptionPeriodEnd(userId, past)`. Expiry is applied lazily on read; or call the cron with `Authorization: Bearer <E2E_CRON_SECRET>`. |
| Cancelled | The cancel action in the UI. Access lasts until the period end. |
| Refunded | `sim.refundPayment(paymentId)`: a `refund.processed` webhook follows. |

Milestone payments: contracts copy the platform's milestone payment mode when the offer is sent, and forge_e2e uses `OFF_PLATFORM` (the client records each payment, the freelancer confirms it). Do not switch the shared setting during a run: contracts that other tests create at the same time would switch too. To pay milestones through FORGE, call `db.setContractPaymentMode(contractId, "RAZORPAY")` right after `sendOffer`; the milestone card then offers **Pay ₹… with Razorpay** once the milestone is approved.

For direct API calls, use `page.request`: it shares the browser's cookies and the `X-Forwarded-For` header. Mutating route handlers check `assertSameOrigin`, so send `Origin: http://127.0.0.1:3200`. Then the test exercises the membership guard (402) rather than the origin check (403).

## Specs

| Spec | Tags | Covers |
| --- | --- | --- |
| `journeys/wizard.spec.ts` | `@wizard` | Both roles: every step with its validation errors, Back and Continue, progress kept after signing out and in, the profile preview, prices and terms from the platform settings, and each Checkout outcome (success, failure and retry, pending, invalid signature). |
| `journeys/freelancer.spec.ts` | `@journey-freelancer`, `@smoke` | Registration to earnings: wizard, payment, dashboard, job search with filters, proposal, notifications, messages, contract offer, milestone delivery, earnings and payment history. The client works in a second browser context. |
| `journeys/client.spec.ts` | `@journey-client`, `@smoke` (the full journey) | Registration to spending: wizard with logo and hiring preferences, annual plan payment, dashboard, publishing, editing, pausing and reopening a job, two proposals from paid freelancers (each in its own browser context), notifications and emails, comparing, applicant profile, shortlist and private note, declining one, hiring, the offer, milestone review with a change request, settling each milestone in the configured milestone payment mode, messages, completing the contract, reviews both ways, and spending and invoices (membership receipts apart from project payments). A second test pays a milestone through FORGE on a contract set to Razorpay mode: a failed attempt with Try again, the payment from Payments and billing, the freelancer's notification, email and earnings, and the milestone's own invoice and receipt. |
| `payment-shield/unpaid-access.spec.ts` | `@payment-shield` | Both roles in ten unpaid states: every member-only page and route handler from the policy, the exempt pages, and signed-out visitors. |
| `payment-shield/activation.spec.ts` | `@payment-shield` | One activation, payment, invoice and receipt per payment; duplicate and replayed webhooks; forged webhooks. |
| `payment-shield/lifecycle.spec.ts` | `@payment-shield` | Expiry by the maintenance cron, and a cancelled membership that keeps access until the period end. |
| `journeys/admin.spec.ts` | `@journey-admin` | The bootstrapped super admin promotes a new account to ADMIN, who signs in and works through the console on real activity (two paying members, a hire, a milestone paid outside FORGE, a dispute, a report): overview and analytics in the Genuine and Sample data scopes, users (search, inspect, suspend with a reason, reactivate), jobs (flag, remove, restore with reasons), applications, contracts, payments (live, test-mode and off-platform records apart), subscriptions, disputes (under review, note, resolution), reports, a support view that hides message content, and the audit log listing every action. A second test: an ADMIN is refused settings changes, role changes (also its own), payout details and membership grants, in the UI and by the server. |
| `journeys/super-admin.spec.ts` | `@journey-admin`, `@journey-super-admin` | A new SUPER_ADMIN opens every area of the console, inspects a paying client, starts a read-only support view with a reason, browses the client's pages (and messages) under the banner while the server refuses member actions, admin actions and uploads, ends it, finds the `support_view.*` events in the audit log, then changes the clients' open-job limit, sees it on /pricing and changes it back. |
| `smoke/demo-safety.spec.ts` | `@smoke`, `@demo-safety` | `scripts/demo.ts seed` (a small batch with the showcase accounts) against forge_e2e, then /admin/demo-data generates one more batch, runs the integrity checks and resets everything after the typed confirmation. Real users, memberships, payment records and other real records are counted before and after (a paying member's records stay identical). A showcase account is refused checkout and never holds a paid membership or a processed payment. |
| `smoke/showcase-sign-in.spec.ts` | `@smoke`, `@showcase` | `scripts/demo.ts seed` without a password override (the seed derives the sample password from the fixture `BETTER_AUTH_SECRET`, as the server does) with quantities that hold every showcase scenario; the bootstrapped super admin turns "Showcase sign-ins" on, a visitor opens the sample freelancer account from the /login panel and sees a populated dashboard (3 active projects, an offer, 2 completed), then the admin turns sample sign-in off and the visitor's next page goes to /login and the next server action is refused as UNAUTHENTICATED at once (not after the 300-second cookie cache); the showcase sessions are gone and the sign-out is audited with the count. Demo data is reset afterwards. |
| `smoke/crawler.spec.ts` | `@smoke`, `@crawler` | Link crawls of the public site signed out, and of the app as a paid freelancer, a paid client and a super admin: no broken links, no 5xx, no console or page errors, no broken images, scripts or styles, no not-found or error screens, and signed-in links never bounce to /login or /unauthorized. |
| `smoke/security-headers.spec.ts` | `@smoke`, `@security-headers` | The request-time Content-Security-Policy of the production build: the home page and the proxy's sign-in redirect carry it, with the simulator as the checkout origin; route handlers, built static files and `robots.txt` carry none. Every spec's console check fails on anything the policy blocks. |
| `smoke/responsive.spec.ts` | `@smoke`, `@responsive` | Key pages of each role (public, paid freelancer, paid client, super admin) at 360, 768 and 1440 px: no horizontal overflow, the navigation opens on a phone (the public menu, the app's navigation sheet), empty states for new accounts, each area's loading skeleton, and the not-found state (with the way back) for unknown addresses, missing records and malformed ids. |

The section 27 refusal paths (a database marked production, a non-local database) are covered by the Vitest integration tests in `tests/integration/db` and `tests/integration/demo/guards.test.ts`, and the production sample seed's guard by `tests/integration/demo/production-guard.test.ts`, not by E2E specs.

Accounts that never paid cannot finish setup (step 9 needs a payment), so member-only pages send them to `/onboarding` and member-only route handlers answer 403 `FORBIDDEN`. Accounts whose membership lapsed (expired, cancelled after the period end, refunded) go to `/membership?next=<path>` and get 402 `MEMBERSHIP_REQUIRED`.

## Conventions

- **One account per test**, from `newAccount`, and no shared state between tests. `fullyParallel` is on, so any test may run beside any other. Use `test.describe.configure({ mode: "serial" })` only inside one journey.
- **Tags**: `@journey-freelancer`, `@journey-client`, `@journey-admin` (with `@journey-super-admin` on the super admin journey), `@wizard`, `@payment-shield`, `@smoke` (with `@demo-safety`, `@showcase`, `@crawler`, `@responsive` and `@security-headers` on the smoke specs). The harness self-tests use `@harness`.
- **Shared platform state**: specs that save the platform settings hold `db.withLock("platform-settings", "exclusive", …)` while they do, and restore what they changed; demo data is written only by `smoke/demo-safety.spec.ts` and `smoke/showcase-sign-in.spec.ts`, under the `demo-data` lock (crawls take it shared); the maintenance cron runs only in `payment-shield/lifecycle.spec.ts`, under the `maintenance-cron` lock, so one worker's run cannot expire another worker's membership before that worker's own run.
- **`test.step`** for every user-visible stage of a journey.
- **Both projects**: every spec runs on desktop and mobile. Use `test.skip(({ isMobile }) => isMobile, "reason")` only with a written reason.
- **Locators**: roles and labels (`getByRole`, `getByLabel`), never CSS classes. No `waitForTimeout`; wait for a locator, a URL, `expect.poll`, or the `db` and `sim` waits.
- Admin specs use `E2E_SUPER_ADMIN` (`support/constants.ts`). The app allows only 8 sign-ins per email per 15 minutes (`auth.sign_in:email:*`), so `staff.setup.ts` signs the super admin in once per run and saves its session (`SUPER_ADMIN_STATE`). Specs never use that account to act in the console themselves: `createStaffAccount` uses it only to promote a new account of the test's own, which then signs in through /login.

## Safety rules

- The only database is `mongodb://127.0.0.1:27018/forge_e2e?replicaSet=rs0`. It is hard-coded in `support/constants.ts` and checked by:
  - `e2eTargetProblem`, before every connection and every child process;
  - `guardScriptTarget` and `assertSafeForDestructiveOperation` in the reset;
  - the `db` helper, which refuses anything else.
  Never pass `--allow-remote`, and never weaken or mock those guards.
- The harness never reads `.env.prod`, `.env.local` or any secret file, and the app server gets none of their values.
- Razorpay: only the committed fixture `rzp_test_` keys and the simulator. Never real or production credentials.
- No `next build` and no `next dev` from the harness. The app runs only from an existing standalone build, through `scripts/start.mjs`.

## Known gaps

- Nothing here contacts Razorpay. The real Checkout (its script, frames and requests from razorpay.com under the page's Content-Security-Policy) and live keys are first exercised at go-live: [DEPLOY-TELOSFORGE.md](../../docs/DEPLOY-TELOSFORGE.md) §8 step 7 opens the real checkout once with the browser console open before the first real purchase.
- The harness runs one configuration, with the fixture test keys, so checkout is always open. The closed checkout (no keys, or live keys without `RAZORPAY_LIVE_CHECKOUT_ENABLED`) and its copy are covered by Vitest (`tests/unit/lib/env.test.ts`, `tests/unit/payments/configuration.test.ts`, `tests/unit/billing/copy.test.ts`), not end to end.
- Production services are not exercised: email goes to the outbox and files to local storage, over http on 127.0.0.1 (so no `__Secure-` cookies and no platform request-size limit). Vitest covers the settings derived from `APP_URL` (`tests/integration/platform/app-url.test.ts`); DEPLOY-TELOSFORGE.md §7 checks email, a document close to 10 MB and storage after the first deploy.
- `CLIENT_IP_HEADER` is unset here. The header mode is covered by `tests/unit/security/ip.test.ts` and `tests/integration/platform/client-ip-header.test.ts`, and checked on the host by DEPLOY-TELOSFORGE.md §7 step 7.
- The simulator does not cover:
  - `callback_url`/redirect Checkout;
  - automatic webhook retries (replay them by hand);
  - `refund.created` / `payment.dispute.*` events;
  - payments without an order.
