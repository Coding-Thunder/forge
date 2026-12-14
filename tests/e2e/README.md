# FORGE end-to-end tests (Playwright)

The suite runs the production build (`next start`) against a dedicated database, `forge_e2e` on the local dev MongoDB, and a local Razorpay simulator. It runs in two projects: desktop (1440×900) and mobile (Pixel 7), both in the installed Google Chrome. This page is for whoever writes the journey, wizard and Payment Shield specs.

## Prerequisites

1. The dev MongoDB replica set must be running: `pnpm db:dev` (127.0.0.1:27018). The suite never uses port 27017 or the dev database `forge`.
2. A production build must exist: `pnpm build` (the suite checks for `.next/BUILD_ID`). The harness never builds, because other processes share `.next/`. Rebuild after app changes.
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

JSON results are written to `test-results/e2e-results.json`. Traces and screenshots of failures are in `test-results/e2e-artifacts/`.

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
3. **App** (the `webServer` of the `app-server` project): `tests/e2e/support/start-app.ts` runs `next start -H 127.0.0.1 -p 3200`. It starts after the reset. Its preflight test, `tests/e2e/app.setup.ts`, checks the health endpoint, the super admin and the simulator.
4. **desktop** and **mobile** run every `*.spec.ts`. Both depend on `app-server`, so a failed preflight skips them with a clear message.

The setup refuses with a clear message when MongoDB is down ("run `pnpm db:dev`"), when the build is missing, or when a guard refuses the target.

## The hermetic environment

`tests/e2e/support/env.ts` sets EVERY key of the `src/lib/env.ts` schema:

- `NODE_ENV=production` and `FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION=true`;
- `APP_URL=http://127.0.0.1:3200`, plus `MONGODB_URI` and `MONGODB_DB_NAME` for `forge_e2e`;
- fixture `BETTER_AUTH_SECRET` and `CRON_SECRET`;
- `EMAIL_TRANSPORT=outbox`, and `STORAGE_DRIVER=local` in `.data/e2e-uploads`;
- the fixture `rzp_test_` keys, with `RAZORPAY_API_BASE_URL` and `RAZORPAY_CHECKOUT_URL` pointing at the simulator;
- `""` for every other key.

`next start` loads env files only for keys missing from its environment, and `""` counts as present. So no developer env file can add S3, SMTP, Resend, a dev database or real Razorpay keys. `parseEnv` treats `""` as unset.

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
  - They follow `/register`, `/login` and the onboarding role step as specified in docs/ARCHITECTURE.md, and are **not yet verified against F3's pages**. Adjust `authUi` if the copy differs.
  - `harness/auth-flows.spec.ts` exercises the helpers' locators and waits against small mock pages; keep it passing when you change them.
- **`support/crawler.ts`**:
  - `crawl(page, { start: "/", baseURL, maxPages })` does a breadth-first, same-origin crawl over `a[href]`;
  - it skips `/api/`, `/_next/`, `mailto:`, `tel:`, `javascript:`, hash-only links, sign-out/logout links, `download` links and file links;
  - it records each page's final status, redirects, console errors and page errors;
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

For direct API calls, use `page.request`: it shares the browser's cookies and the `X-Forwarded-For` header. Mutating route handlers check `assertSameOrigin`, so send `Origin: http://127.0.0.1:3200`. Then the test exercises the membership guard (402) rather than the origin check (403).

## Conventions

- **One account per test**, from `newAccount`, and no shared state between tests. `fullyParallel` is on, so any test may run beside any other. Use `test.describe.configure({ mode: "serial" })` only inside one journey.
- **Tags**: `@journey-freelancer`, `@journey-client`, `@journey-admin`, `@wizard`, `@payment-shield`, `@smoke`. The harness self-tests use `@harness`.
- **`test.step`** for every user-visible stage of a journey.
- **Both projects**: every spec runs on desktop and mobile. Use `test.skip(({ isMobile }) => isMobile, "reason")` only with a written reason.
- **Locators**: roles and labels (`getByRole`, `getByLabel`), never CSS classes. No `waitForTimeout`; wait for a locator, a URL, `expect.poll`, or the `db` and `sim` waits.
- Admin specs use `E2E_SUPER_ADMIN` (`support/constants.ts`). The app allows only 8 sign-ins per email per 15 minutes (`auth.sign_in:email:*`). So sign the super admin in once, in a setup project that saves `storageState` to `.auth/` (git-ignored), and reuse it. Or create further admins through the admin UI.

## Safety rules

- The only database is `mongodb://127.0.0.1:27018/forge_e2e?replicaSet=rs0`. It is hard-coded in `support/constants.ts` and checked by:
  - `e2eTargetProblem`, before every connection and every child process;
  - `guardScriptTarget` and `assertSafeForDestructiveOperation` in the reset;
  - the `db` helper, which refuses anything else.
  Never pass `--allow-remote`, and never weaken or mock those guards.
- The harness never reads `.env.prod`, `.env.local` or any secret file, and the app server gets none of their values.
- Razorpay: only the committed fixture `rzp_test_` keys and the simulator. Never real or production credentials.
- No `next build` and no `next dev` from the harness. `next start` runs only from an existing build.

## Known gaps

- The auth flows are written against the specified routes and labels; they run for the first time once F3's pages exist.
- The simulator does not cover:
  - `callback_url`/redirect Checkout;
  - automatic webhook retries (replay them by hand);
  - `refund.created` / `payment.dispute.*` events;
  - payments without an order.
