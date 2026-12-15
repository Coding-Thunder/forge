# Testing

How FORGE is checked: static checks, the Vitest suite (unit and integration tests) and the Playwright suite (end to end). Nothing in any test layer touches the development database `forge`, a remote database or the real Razorpay API.

Related: [tests/e2e/README.md](../tests/e2e/README.md) (writing E2E specs, fixtures and helpers), [tests/e2e/razorpay-sim/README.md](../tests/e2e/razorpay-sim/README.md) (the Razorpay simulator), [TROUBLESHOOTING.md](TROUBLESHOOTING.md), [ARCHITECTURE.md](ARCHITECTURE.md) §25.

## 1. Layers

| Layer | Where | Runner | Database | Command |
| --- | --- | --- | --- | --- |
| Static checks | the whole repository | ESLint, TypeScript | none | `pnpm lint`, `pnpm typecheck` |
| Unit | `tests/unit/<domain>/*.test.ts` | Vitest | none needed (the shared setup still starts a throwaway MongoDB) | `pnpm test` |
| Integration | `tests/integration/<domain>/*.test.ts` | Vitest | a throwaway replica set from the installed `mongod`, one `forge_test_*` database per test file | `pnpm test` |
| End to end | `tests/e2e/**/*.spec.ts` | Playwright 1.66 in Google Chrome | `forge_e2e` on the development MongoDB (127.0.0.1:27018) | `pnpm test:e2e` |

Integration tests call services, server actions, route handlers and pages directly, with actors built by the factories in `tests/factories`. Unit tests cover pure logic, including the E2E harness's own pieces (`tests/unit/e2e-harness`).

Before a release, run them in this order: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e`. The repository has no CI configuration yet.

## 2. Static checks

```bash
pnpm lint        # ESLint flat config (eslint.config.mjs); .next, .data, playwright-report and test-results are ignored
pnpm typecheck   # next typegen (route and page types), then tsc --noEmit over every TypeScript file
pnpm check       # pnpm lint, pnpm typecheck and pnpm test, in that order
```

TypeScript runs in strict mode. `typedRoutes` is on, so a link to a page that does not exist is a type error.

## 3. Vitest (unit and integration)

```bash
pnpm test                                                  # every tests/**/*.test.ts except tests/e2e
pnpm test:watch                                            # watch mode
pnpm vitest run tests/unit/lib                             # one folder
pnpm vitest run tests/integration/billing/lifecycle.test.ts   # one file
pnpm vitest run -t "refund"                                # tests whose name matches
pnpm vitest run --maxWorkers=2 tests/integration           # fewer workers on a busy machine
```

Prerequisite: an installed `mongod` (MongoDB 8 Community Server). The suite does not use `pnpm db:dev`, and it never downloads MongoDB.

How it works:

- **One MongoDB per run.** `tests/setup/global-setup.ts` starts a single-member replica set (WiredTiger, so transactions work) on 127.0.0.1 with a free port, using `MONGOMS_SYSTEM_BINARY`, else `/opt/homebrew/bin/mongod`, else `which mongod`. It stops the server and deletes its files at the end.
- **One database per test file.** `tests/setup/test-env.ts` gives each file its own `forge_test_<12 hex characters>` database and refuses to run unless the URI is on a loopback host.
- **A hermetic environment.** Fixed test-only secrets (`tests/helpers/env.ts`), the `outbox` email transport, local file storage in a temporary folder, and no Resend, SMTP, S3 or Razorpay credentials from your shell.
- **Next.js mocks.** `next/headers`, `next/navigation`, `next/cache` and the request-scoped parts of `next/server` are mocked (`tests/setup/next-mocks.ts`).
- **Isolation.** `vitest.config.ts` uses the `forks` pool with `isolate: true`, so every file runs in a fresh child process; at most 4 workers; 30-second test timeout and 120-second hook timeout. `server-only` resolves to a shim (`scripts/shims/server-only.ts`).
- **Database lifecycle.** A file that touches MongoDB calls `setupTestDatabase()` from `tests/helpers/db.ts`: it builds the indexes before the tests, deletes every document after each test and drops the database at the end. Every clear and drop goes through `assertSafeForDestructiveOperation()` first.
- **Payments.** Unit tests mock `fetch`. Integration tests run the Razorpay simulator in-process with the fixture test keys (`tests/integration/billing/razorpay-harness.ts`). No test calls Razorpay.

Name files `*.test.ts` under `tests/unit/<domain>` or `tests/integration/<domain>`.

### Samples and the production seed

These tests cover the sample marketplace (owner decision 2026-12-15, ARCHITECTURE.md §17). Like the rest of the Vitest suite, they use only its throwaway databases.

- **The production seed** runs in the integration tests against each file's own `forge_test_*` database, which its guard accepts only under `NODE_ENV=test` (mode `test`, [DATABASE.md](DATABASE.md#the-production-sample-seed)). Only there does it take its test-only options: smaller quantities and a hook that interrupts a run.
  - `tests/integration/demo/production-guard.test.ts`: `assertProductionSeedTarget`. A wrong `--confirm-database` is refused in every mode, a local database marked development is a rehearsal, a production process (stubbed environment) seeds only a database marked production, the guard runs before anything is read or written, and test options are refused outside `NODE_ENV=test`.
  - `tests/integration/demo/production-seed.test.ts`: a dry run leaves every document as it was; `--yes` inserts the plan once and marks the batch `COMPLETE` with profile `PRODUCTION`; a second run writes nothing; a failed run resumes without duplicates, and so does a crashed one once its heartbeat is stale (until then the batch is busy); a run that another run took over stops without touching the batch; a resume with a different seed or anchor is refused; a rebuilt world that differs fails and deletes nothing; real records are never changed; no credentials, memberships, payment records, invoices or notifications are created. One test seeds the owner's full quantities and checks them (it sets its own 120-second timeout).
  - `tests/integration/demo/production-collisions.test.ts`: identifiers that real members take after the world was built make the dry run refuse and the run fail before it writes; the next run builds around them.
  - `tests/integration/demo/production-settings.test.ts`: on a database marked production, "Show demo data" stays off until the sample batch is complete and turns on a minute after it finished; other databases are unchanged.
  - `tests/integration/demo/page.test.ts`: on a production database, `/admin/demo-data` shows the sample batch read-only, without sample sign-in tools.
  - Unit tests, without a database: `tests/unit/demo/seed-production-args.test.ts` (the command's flags), `tests/unit/demo/production-world.test.ts` (the owner's quantities, nothing financial, no credentials or verified emails, every document labelled with its batch, a stable digest), `tests/unit/demo/production-isolation.test.ts` (static checks: the app never imports the seed, it never calls the destructive demo services, deletes or writes settings, it runs only through its own script with both guards, and the `demo:*` scripts stay local only) and `tests/unit/demo/content-variety.test.ts` (how rarely job and portfolio titles, review comments and headlines repeat in a full default world, for the development seed and the production world).
  - No test runs `pnpm marketplace:seed-production` itself: its flags are unit-tested and the order of its guards is checked statically.
- **Realm counts and disclosures**: `tests/integration/marketplace/realm.test.ts` (genuine and sample listings counted apart; the "most", "some" or no disclosure), `tests/integration/demo/disclosure.test.ts` (when the disclosures and the site notice show), `tests/integration/public/samples.test.ts` (the "Sample" labels, never inside a heading or link; invented facts left off sample profiles and clients; page descriptions and the note before every purchase; no technical wording) and `tests/integration/public/render.test.ts` (the sample-content sections of /about, /terms and /privacy).
- **Ranking and moderation**: `tests/integration/marketplace/genuine-first.test.ts` (genuine records first in job search, whatever the sort, in the latest and related jobs and in the freelancer directory), `tests/integration/models/job-indexes.test.ts` (the jobs listing index), `tests/unit/security/demo-guard.test.ts` (the realm guards, and a static check that only the four staff moderation services call `assertCanModerate`), `tests/integration/admin/portfolio-moderation.test.ts`, `tests/integration/admin/pages.test.ts` (the admin pages for sample jobs, reviews, projects and accounts) and `tests/integration/demo/staff-moderation.test.ts` (moderated samples stay in place and pass every integrity check).
- **Analytics**: `tests/integration/admin/metrics-realm.test.ts` checks every genuine figure of the admin console against the genuine records alone, then again next to a sample world and cross-realm records; it also covers the marketplace inventory, the sample scope (no money) and a real production deployment (stubbed environment). `tests/unit/admin/test-mode-visibility.test.ts` covers when test-mode figures show.
- **Sign-up**: `tests/unit/auth/validation.test.ts` checks that sign-up refuses the `.invalid` domain sample accounts use.

## 4. Playwright (end to end)

### Prerequisites

1. **The development MongoDB is running:** `pnpm db:dev` (127.0.0.1:27018). The suite uses only its `forge_e2e` database.
2. **A current production build exists:** `pnpm build`. The suite starts the standalone server of that build exactly as production does (`node scripts/start.mjs -p 3200 -H 127.0.0.1`) and never builds by itself. Before starting it, it refuses with the fix named when `.next/BUILD_ID` is missing, when `.next/standalone` is missing or older than the last build (a different `BUILD_ID`), or when the last build's static files were not copied into it (`tests/e2e/support/standalone.ts`). Rebuild after every change to the app, and do not rebuild while a run is in progress: the running server serves files from `.next`.
3. **Google Chrome is installed.** Every project uses the installed Chrome (`channel: "chrome"`). Do not run `playwright install`: Playwright's own Chromium is not used here.

### Commands

| What | Command |
| --- | --- |
| Full suite (desktop and mobile) | `pnpm test:e2e` (the same as `pnpm exec playwright test`) |
| One project | `pnpm exec playwright test --project=desktop` |
| By tag | `pnpm exec playwright test --grep @payment-shield` |
| One file | `pnpm exec playwright test tests/e2e/harness/razorpay-checkout.spec.ts` |
| Harness self-tests only (no app, no build needed) | `E2E_SIM_ONLY=1 E2E_SKIP_RESET=1 pnpm exec playwright test tests/e2e/harness` |
| Harness unit tests (Vitest) | `pnpm vitest run tests/unit/e2e-harness --maxWorkers=2` |
| HTML report of the last run | `pnpm exec playwright show-report` (serves `playwright-report/` locally; stop it with Ctrl+C) |

Tags in use: `@journey-freelancer`, `@journey-client`, `@journey-admin` (with `@journey-super-admin` on the super admin journey), `@wizard`, `@payment-shield` and `@smoke` (with `@demo-safety`, `@crawler`, `@responsive`, `@showcase` and `@security-headers` on the smoke specs); the harness self-tests use `@harness`. The spec list and the latest recorded results are in [tests/e2e/README.md](../tests/e2e/README.md) and [tests/e2e/RESULTS.md](../tests/e2e/RESULTS.md).

### What happens in a run

1. **Simulator.** Playwright starts the Razorpay simulator (`tests/e2e/razorpay-sim/server.ts`) on 127.0.0.1:4010 with the fixture test keys.
2. **Global setup** (`tests/e2e/global-setup.ts`), unless `E2E_SKIP_RESET=1`:
   - `tests/e2e/support/reset-db.ts` checks the target, marks `forge_e2e` as a development database, calls `assertSafeForDestructiveOperation("e2e database reset")` and drops every collection except `forgeMeta`;
   - `scripts/db-init.ts` initializes the database, and `scripts/bootstrap-admin.ts` creates the fixture super admin (`E2E_SUPER_ADMIN` in `tests/e2e/support/constants.ts`);
   - `.data/e2e-uploads` is emptied.

   In every mode the simulator is then reset and pointed at `http://127.0.0.1:3200/api/webhooks/razorpay`.
3. **App.** `tests/e2e/support/start-app.ts` checks the standalone build (above) and that `forge_e2e` is reachable, then runs `node scripts/start.mjs -p 3200 -H 127.0.0.1`, the start script production uses. Pages carry the production Content-Security-Policy, so every spec's console check also catches anything the policy blocks. The preflight test (`tests/e2e/app.setup.ts`) checks `/api/health`, the super admin, the platform settings and the simulator; `tests/e2e/staff.setup.ts` signs the fixture super admin in once and saves its session in `.auth/` (git-ignored) for the admin specs.
4. **Specs.** The `desktop` (Desktop Chrome, 1440×900) and `mobile` (Pixel 7) projects run every spec. Both depend on the preflight, so a failed preflight skips them with a message saying what is missing.

Playwright stops the app and the simulator when the run ends.

Settings (`playwright.config.ts`): fully parallel, 2 workers by default, no retries, 60-second test timeout, 10-second `expect` timeout, `en-IN` locale and the `Asia/Kolkata` time zone. Traces and screenshots are kept for failures only.

Results:

| Output | Location |
| --- | --- |
| HTML report | `playwright-report/` |
| JSON results | `test-results/e2e-results.json` |
| Traces and screenshots of failures | `test-results/e2e-artifacts/` |

All three are gitignored.

### E2E variables

| Variable | Effect |
| --- | --- |
| `E2E_WORKERS` | Number of workers (default 2). |
| `E2E_SIM_ONLY=1` | Starts only the simulator and runs only the `tests/e2e/harness` specs; the app is not started. |
| `E2E_SKIP_RESET=1` | Keeps the `forge_e2e` data and uploads of the previous run. Needs one earlier run without it. |
| `E2E_REUSE_SERVER=1` | Reuses whatever already listens on 127.0.0.1:4010 and 127.0.0.1:3200. Use it only with servers this harness started (`pnpm exec tsx tests/e2e/razorpay-sim/server.ts` and `pnpm exec tsx tests/e2e/support/start-app.ts`), and stop them yourself afterwards. A reused app keeps its in-memory caches (platform settings for up to 60 seconds) across the reset. |
| `E2E_SERVER_LOGS=1` | Shows the servers' stdout (stderr is always shown). |
| `E2E_RUN_ID` | Set by the global setup; makes emails and client IP addresses unique per run. |
| `CI` | When set, `test.only` fails the run. |

### The hermetic environment

`tests/e2e/support/env.ts` sets every variable of the `src/lib/env.ts` schema for the app server and the setup scripts:

- `NODE_ENV=production` with `FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION=true`;
- `APP_URL=http://127.0.0.1:3200`, and `MONGODB_URI` and `MONGODB_DB_NAME` for `forge_e2e`;
- fixture `BETTER_AUTH_SECRET` and `CRON_SECRET`;
- the `outbox` email transport and local storage in `.data/e2e-uploads`;
- the fixture `rzp_test_` keys, with `RAZORPAY_API_BASE_URL` and `RAZORPAY_CHECKOUT_URL` pointing at the simulator;
- an empty `CLIENT_IP_HEADER`, so each test's own `X-Forwarded-For` address (the `clientIp` fixture) keys the rate limits;
- an empty value for every other variable.

`scripts/start.mjs` loads env files the way `next start` does: a value from an env file applies only when the variable is missing from the environment, and an empty value counts as present. So nothing from `.env.local` (a dev database, S3, SMTP, Resend or real Razorpay keys) can reach the E2E server. Child processes inherit only allow-listed system variables such as `PATH` and `HOME`. `tests/unit/e2e-harness/e2e-env.test.ts` and the type checker fail when the schema gains a variable this file does not set.

### Safety rules

- The only database is `mongodb://127.0.0.1:27018/forge_e2e?replicaSet=rs0`, hard-coded in `tests/e2e/support/constants.ts`. It is checked before every connection and child process, by `guardScriptTarget` and `assertSafeForDestructiveOperation` in the reset, and by the `db` fixture, which refuses any other database.
- The harness never opens `.env.local`, `.env.prod` or any other secret file: it runs its scripts without `--env-file`, and no value from `.env.local` reaches the app server (see above).
- Payments use only the committed fixture `rzp_test_` keys and the local simulator, never real or production credentials.
- The harness never runs `next build` or `next dev`.

Writing specs (fixtures such as `db`, `sim`, `newAccount` and `clientIp`, the auth flows, the crawler, and the Payment Shield recipes) is covered in [tests/e2e/README.md](../tests/e2e/README.md).

## 5. Trying the production build by hand

The E2E suite is the supported way to exercise a production build. To click through one yourself against the development database, build it and start it on a free port with the local production-build mode, setting `APP_URL` to the same origin:

```bash
pnpm build
APP_URL=http://127.0.0.1:3100 FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION=true pnpm start -p 3100 -H 127.0.0.1
```

`pnpm start` runs the standalone server (`scripts/start.mjs`) and reads the rest of `.env.local` (and the owner's `.env`, which `.env.local` overrides) the way `next start` does; the exported variables win over both. Pages carry the production Content-Security-Policy, so the browser console shows anything it blocks. `-H 127.0.0.1` keeps the server on this machine (without it, it listens on every interface). With `FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION=true` the build may use the outbox, local storage and http, live Razorpay keys are ignored, and the database must still be local. Never use port 3000 for this while `pnpm dev` runs there. Stop the server with Ctrl+C when you are done.
