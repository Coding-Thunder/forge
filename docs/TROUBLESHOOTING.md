# Troubleshooting

Common failures in development, tests and deployment, with the message you see, the cause and the fix. Messages are quoted from the code; "…" stands for a part that varies.

Payment problems have their own table in [RAZORPAY.md](RAZORPAY.md) §18. Demo data problems are covered in [DEMO-DATA.md](DEMO-DATA.md).

Two rules apply to every fix below:

- Never work around a production-data guard. If a guard refuses, the target is wrong: point the process at the right database instead. There is no override flag, and `--allow-remote` is only for the owner's production deployment.
- Do not stop a server someone else started (another developer's `pnpm dev`, another agent's run). Use a different port, or wait.

## Ports at a glance

| Port | Used by |
| --- | --- |
| 3000 | `pnpm dev` (the Next.js default) |
| 27018 | The development MongoDB (`pnpm db:dev`), holding `forge` and `forge_e2e` |
| 3200 | The E2E app server (the standalone server via `scripts/start.mjs`, started by Playwright) |
| 4010 | The Razorpay simulator (started by Playwright) |
| 9323 | `pnpm exec playwright show-report` (Playwright's default) |
| random | Vitest's throwaway MongoDB |
| 27017 | Not FORGE's. Never use it or touch what runs there. |

To see what listens on a port: `lsof -nP -iTCP:<port> -sTCP:LISTEN`.

## 1. The development database

| What you see | Why | What to do |
| --- | --- | --- |
| `error: 'mongod' not found on PATH. Install MongoDB Community Server and mongosh (e.g. 'brew install mongodb-community mongosh').` | MongoDB is not installed, or not on your PATH. | macOS: `brew tap mongodb/brew`, then `brew install mongodb-community mongosh`. Open a new terminal and run `pnpm db:dev` again. |
| `mongod did not answer pings` or `node did not become primary` | `mongod` failed to start or to form the replica set. | Read the end of `.data/mongo-27018.log`. Common causes: another process holds port 27018, or the disk is full. |
| Pages show a "temporarily unavailable" message; `/api/health` answers 503 with `"database": "down"` | The app cannot reach MongoDB. | `pnpm db:dev:status`; start it with `pnpm db:dev`. Check that `MONGODB_URI` in `.env.local` is `mongodb://127.0.0.1:27018/forge?replicaSet=rs0`. |
| A CLI script waits about 8 seconds, then fails | The database did not answer within the 8-second server selection timeout. | Same as above. |
| `pnpm db:dev:status` says `not running` but MongoDB answers on 27018 | Something else started a server on that port. | Find it with `lsof`. Do not stop a server you did not start; ask its owner. |

## 2. Environment and configuration

| What you see | Why | What to do |
| --- | --- | --- |
| `Invalid environment configuration:` followed by lines such as `- BETTER_AUTH_SECRET: must be at least 32 characters` (a server prefixes it with `An error occurred while loading instrumentation hook:`) | A variable is missing or breaks a rule. Only names and rules are printed, never values. | Fix each named variable. [ENVIRONMENT.md](ENVIRONMENT.md) lists every rule. |
| `- RAZORPAY_KEY_ID: set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET together, or none of them` | Only some Razorpay keys are set. | Set all three, or remove all three. |
| `- APP_URL: must use https in production`, `- EMAIL_TRANSPORT: must be resend or smtp in production`, `- STORAGE_DRIVER: must be s3 in production`, `- CRON_SECRET: required in production`, `- S3_PUBLIC_URL: required in production with STORAGE_DRIVER=s3`, `- S3_PUBLIC_URL: must use https in production` | A process runs with `NODE_ENV=production` and development settings. | In a real deployment, set the production values ([DEPLOYMENT.md](DEPLOYMENT.md#4-hosting-secrets-and-environment)). For a local production build only, set `FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION=true` ([TESTING.md](TESTING.md#5-trying-the-production-build-by-hand)). |
| `- MONGODB_DB_NAME: required in production unless MONGODB_URI names the database` | A process runs with `NODE_ENV=production`, `MONGODB_DB_NAME` is unset, and the connection string has no database name in its path (Atlas's default string, `…/?retryWrites=…`, has none). The MongoDB driver would use a database called `test`. | Set `MONGODB_DB_NAME`, for example `forge`, or put the name in the URI path (`…/forge?…`) ([ENVIRONMENT.md](ENVIRONMENT.md#core)). |
| `- MONGODB_URI: is not a valid connection string (if the user name or password contains @ : / ? # [ or ], percent-encode those characters, for example @ as %40)` | A process runs with `NODE_ENV=production` and the connection string is malformed, so the MongoDB driver would refuse it too. Usually the user name or password contains one of those characters unencoded (an `@` in the password ends it early); otherwise the host list is missing. Setting `MONGODB_DB_NAME` does not fix it. | Percent-encode those characters in the user name and password (for example `p@ss` as `p%40ss`), or copy the connection string again from the database provider. |
| A change to `.env.local` has no effect | The process has not restarted, or the variable is also exported in your shell (shell values win). | Restart the server or script. List exported names, never values: `printenv \| cut -d= -f1 \| grep -E '^(APP_URL\|MONGODB_\|RAZORPAY_)'`, then `unset` the ones that should come from `.env.local`. |
| No email arrives in development | `EMAIL_TRANSPORT=outbox` stores emails instead of sending them. | Open `/dev/outbox`. Addresses on `.invalid` domains (all demo accounts) are always skipped. |
| Sign-in, sign-up or email links misbehave on `http://127.0.0.1:3000` | `APP_URL` is `http://localhost:3000`. Better Auth trusts only the `APP_URL` origin, and emails link to it. | Open the app at the `APP_URL` origin, or change `APP_URL` and restart. |

## 3. Database guards

These messages come from the production-data guards ([DATABASE.md](DATABASE.md#7-production-data-guards-and-markers)). Each one means the process was pointed at a database it must not use.

| What you see | Why | What to do |
| --- | --- | --- |
| `Development, test and local production-build processes only connect to a local database (127.0.0.1, localhost or ::1). Use the local development database (pnpm db:dev).` | `MONGODB_URI` names a remote host, or a `mongodb+srv://` address. | Point `MONGODB_URI` at the development database. Check your shell for an exported `MONGODB_URI`. |
| `This database is marked as production. Development, test and local production-build processes must not connect to it; use the local development database (pnpm db:dev).` | The database carries the permanent `production` marker. | Use the development database. Never try to change the marker. |
| `[…] Refusing to run against a non-local database. This script only runs against the local development database (pnpm db:dev).` (exit code 2) | A demo command was pointed at a remote database. | Use the development database. The demo commands never run against a remote database. |
| `[…] Refusing to run against a non-local database without --allow-remote. For development, point MONGODB_URI at the local database (pnpm db:dev).` (exit code 2) | `db:init`, `admin:bootstrap` or `maintenance:run` was pointed at a remote database. | For development, use the local database. Only the owner's production deployment uses `--allow-remote`. |
| ``This local database has no environment marker but already holds accounts that are not demo accounts, so it could be a copy of production. If it is your development database, run `pnpm db:init --confirm-development-database` once.`` | `db:init` met an unmarked local database that already has real-looking accounts. | If it really is your development database (not a copy of production), run `pnpm db:init --confirm-development-database` once. |
| `Refusing to run "demo seed": the database is not marked as a development database (run pnpm db:init against the local dev database first). …` | The development database was never initialized. | `pnpm db:init`, then run the command again. |
| `A production server must not run against a database marked as development.` | A real production server was started against the development database or a copy of it. | Point the deployment's `MONGODB_URI` at the production database. |
| `The database connection string is malformed (unescaped characters in the credentials?).` | Special characters in the user name or password are not percent-encoded. | Percent-encode them (for example `@` as `%40`). |

## 4. Scripts

| What you see | Why | What to do |
| --- | --- | --- |
| `Usage: pnpm admin:bootstrap --email you@company.com --name "Full Name" [--force-additional]` | `--email` or `--name` is missing or invalid. | Pass both, for example `pnpm admin:bootstrap --email you@example.com --name "Your Name"`. |
| `A Super Admin already exists (…). Nothing was changed. Pass --force-additional to create another one.` | The database already has a Super Admin. | Sign in with that account, or pass `--force-additional` to create another (audited). |
| `There is no terminal to type the password into. Set ADMIN_BOOTSTRAP_PASSWORD instead.` | The script runs without a terminal (for example from another program). | Run it in a terminal, or set `ADMIN_BOOTSTRAP_PASSWORD` for that one command. |
| `The password must be 10 to 128 characters and not only spaces.` | The password breaks the sign-up rules. | Choose a password of 10 to 128 characters. |
| `Demo data is already seeded. Reset it before seeding again, or generate an additional batch.` | `pnpm demo:seed` runs only once per data set. | `pnpm demo:generate …` to add more, or `pnpm demo:reset --yes` first. |
| `Another demo data batch is running. Wait for it to finish, then try again.` | A seed or generate batch is in progress (also from the admin page). | Wait. A batch with no progress for ten minutes is marked failed and cleaned up by the next command. |
| `Resetting deletes every demo record. Run it again with --yes to confirm.` | `pnpm demo:reset` needs confirmation. | `pnpm demo:reset --yes`. |
| `State: not-configured (Payments are not configured)` (`pnpm razorpay:check`) | No Razorpay keys, or only some of the three variables. The development setup has none. | In development nothing is wrong: checkout is exercised by the automated tests against the local simulator ([ENVIRONMENT.md](ENVIRONMENT.md#razorpay-in-development-and-tests)). In production, set the three live values together as hosting variables ([RAZORPAY.md](RAZORPAY.md) §19). |
| `State: live-keys-ignored (Live keys are ignored here)` | Live keys in a process that is not a real production deployment (for example in `.env.local`), or the check ran with the production variables but without `NODE_ENV=production`. | In development, remove them: live keys belong only in the production hosting environment variables. To check the production configuration, run `NODE_ENV=production pnpm razorpay:check` (below). |
| `State: test-keys-ignored (Test keys are ignored here)` | Test keys (`rzp_test_…`) on the production host. Production uses live keys only. | Remove them from the hosting platform. Add the live keys and the webhook secret once Razorpay approves the merchant account. |
| `Webhook secret: not set` | `RAZORPAY_WEBHOOK_SECRET` is missing (the three variables go together). | In production, set it to the secret of the Live Mode webhook ([RAZORPAY.md](RAZORPAY.md) §8). |
| Checkout opens but Razorpay says the key is invalid | Wrong or revoked live keys. `pnpm razorpay:check` cannot tell: it makes no network call. | Copy the live keys again from the Razorpay Dashboard into the hosting variables and redeploy. |

`pnpm razorpay:check` validates the whole environment first, so an incomplete `.env.local` (for example a missing `MONGODB_URI`) stops it with `Invalid environment configuration:` (exit code 1) even though it never touches the database or the network.

Like every CLI script, `pnpm razorpay:check` runs as development unless `NODE_ENV` is set. To check the production configuration, run `NODE_ENV=production pnpm razorpay:check` with the production variables exported, as for `db:init` ([DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §6). Without `NODE_ENV=production` it reports the state of a development process instead: live keys show as `live-keys-ignored` and test keys as `ready`.

## 5. Next.js dev server and builds

| What you see | Why | What to do |
| --- | --- | --- |
| `Another next dev server is already running.` with its URL and process id | A `next dev` already runs in this project folder (Next.js allows one per folder). | Use the running server at the URL shown. Stop it only if you started it. |
| `Port 3000 is in use by …, using available port … instead.` (a warning when `next dev` starts) | Something else listens on port 3000. | Either stop your own process on 3000, or keep the new port and set `APP_URL` to match (then restart). |
| `Another next build process is already running.` | A `pnpm build` is in progress in this folder, or an earlier build did not exit cleanly. | Wait for it to finish. If no build should be running, look for a leftover `next build` process (`ps -ef \| grep "next build"`) and stop it only if you started it. |
| `"next start" does not work with "output: standalone" configuration. Use "node .next/standalone/server.js" instead.` | A warning from plain `next start`: the build is standalone. Nothing in FORGE runs `next start`. | Use `pnpm start` (`scripts/start.mjs`), which runs the standalone server and does not print it ([DEPLOYMENT.md](DEPLOYMENT.md#3-run-the-server)). |
| `pnpm typecheck` reports missing `PageProps`, `LayoutProps` or route types | Generated route types are stale. | `pnpm typecheck` runs `next typegen` first; run it rather than plain `tsc`. |
| Images from storage do not load in production | `S3_PUBLIC_URL` was not set when the app was built. | Set it in the build environment and rebuild ([DEPLOYMENT.md](DEPLOYMENT.md#2-build)). |

## 6. Vitest

| What you see | Why | What to do |
| --- | --- | --- |
| `Could not find an installed mongod binary. Install MongoDB Community Server (brew install mongodb-community) or set MONGOMS_SYSTEM_BINARY to the mongod path. Tests never download MongoDB.` | No `mongod` at `/opt/homebrew/bin/mongod` or on the PATH. | Install MongoDB Community Server, or set `MONGOMS_SYSTEM_BINARY` to the full path of `mongod`. |
| `MONGOMS_SYSTEM_BINARY points to "…", which is not an executable file.` | The override points at the wrong file. | Fix the path, or unset the variable. |
| Tests time out on a busy machine | Too many parallel workers for the available memory. | `pnpm vitest run --maxWorkers=2 …`. |

The Vitest suite does not need `pnpm db:dev`: it starts its own MongoDB.

## 7. Playwright (end to end)

| What you see | Why | What to do |
| --- | --- | --- |
| ``The development MongoDB on 127.0.0.1:27018 is not reachable, so the E2E database (forge_e2e) cannot be used. Start it with `pnpm db:dev`, then rerun the E2E suite.`` | The development MongoDB is not running. | `pnpm db:dev`, then run the suite again. |
| ``No production build found (.next/BUILD_ID is missing). …``, ``The standalone server is missing (.next/standalone/server.js). …`` or ``The standalone server in .next/standalone is older than the last build …`` | The suite runs the standalone server of an existing `pnpm build` (`node scripts/start.mjs -p 3200 -H 127.0.0.1`) and never builds by itself; the server in `.next/standalone` must come from the same build as `.next/BUILD_ID`. | `pnpm build`, then run the suite again. |
| ``The static files of the last build were not copied into .next/standalone …`` | `next build` ran without `scripts/prepare-standalone.mjs` (plain `next build` instead of `pnpm build`). | `node scripts/prepare-standalone.mjs` (or `pnpm build`), then run the suite again. |
| Specs fail on pages you just changed | The build is older than your changes. | Rebuild with `pnpm build` (not while a run is in progress). |
| `Chromium distribution 'chrome' is not found …` | Google Chrome is not installed where Playwright looks for it. | Install Google Chrome from google.com/chrome. Do not run `playwright install`. |
| `http://127.0.0.1:3200/api/health is already used, make sure that nothing is running on the port/url …` (or the same for `http://127.0.0.1:4010/health`) | A server from an earlier run, or another process, holds port 3200 or 4010. | Find it with `lsof -nP -iTCP:3200 -sTCP:LISTEN` (or 4010). Stop it if you started it. To reuse servers this harness started, set `E2E_REUSE_SERVER=1`. |
| `The Razorpay simulator is not answering on http://127.0.0.1:4010/health. …` | With `E2E_REUSE_SERVER=1` the simulator is not started for you. | Start it: `pnpm exec tsx tests/e2e/razorpay-sim/server.ts`, or run without `E2E_REUSE_SERVER`. |
| The preflight fails on "the fixture super admin … (run once without E2E_SKIP_RESET=1)" | `E2E_SKIP_RESET=1` was used before any full run initialized `forge_e2e`. | Run once without `E2E_SKIP_RESET`. |
| `forge_e2e has no environment marker and holds accounts the E2E harness did not create. Refusing to mark or reset it; inspect it by hand.` | `forge_e2e` holds accounts that are not `@e2e.forge.test` accounts. | Inspect it with `mongosh` before doing anything; the harness will not reset it. |
| Tests fail with "Too many attempts. Please wait and try again." | The app's rate limits (sign-in: 8 per email per 15 minutes; sign-up: 5 per hour per client address). | Use a new account per test (`newAccount`), keep the per-test client address (`clientIp` fixture), and sign shared accounts in once ([tests/e2e/README.md](../tests/e2e/README.md)). |

Details of the harness and its variables are in [TESTING.md](TESTING.md#4-playwright-end-to-end).

## 8. Production

| What you see | Why | What to do |
| --- | --- | --- |
| The server stops at startup with `Invalid environment configuration:` | A production variable is missing or invalid. | Fix the named variables in the hosting settings ([DEPLOYMENT.md](DEPLOYMENT.md#4-hosting-secrets-and-environment)). |
| `/api/health` answers 503 | MongoDB is unreachable: a wrong `MONGODB_URI`, or the database's network allow-list does not include the host. | Check the connection string secret and the provider's network access settings. |
| Every page shows the simulated-marketplace banner | "Show demo data" is on and the database holds demo data (a production database holds none, and `db:init` creates its settings with the switch off). | Switch it off in Admin → Settings ([DEPLOYMENT.md](DEPLOYMENT.md#6-first-sign-in-and-platform-settings)). |
| Renewal reminders are not sent, or checkouts stay pending after 24 hours | The maintenance cron is not calling `/api/cron/maintenance` with the right token (401) or `CRON_SECRET` is not set (503). | Fix the scheduler ([DEPLOYMENT.md](DEPLOYMENT.md#8-maintenance-cron)). |
| Uploads over 4.5 MB fail on Vercel | Vercel Functions limit request bodies to 4.5 MB. | Accept the limit, or run FORGE on a Node.js host ([DEPLOYMENT.md](DEPLOYMENT.md#option-c-vercel)). |
| Sign-in or the contact form says "Too many attempts" for everyone at once, and the log shows `could not determine a client IP` | `CLIENT_IP_HEADER` names a header the platform does not send, so every visitor shares one rate-limit bucket. | Set it to the header the platform sets on every request (`do-connecting-ip` on DigitalOcean App Platform), or remove it, and redeploy ([DEPLOYMENT.md](DEPLOYMENT.md#client-addresses-and-rate-limits)). |
| The browser console shows `Refused to load …` or `Refused to frame …` because it violates the Content Security Policy | A page loads something the policy does not allow (for example a new third-party script, or a storage URL other than `S3_PUBLIC_URL`). | Check `S3_PUBLIC_URL`; for Razorpay Checkout, close checkout (unset `RAZORPAY_LIVE_CHECKOUT_ENABLED`) until `src/server/security/csp.ts` allows the blocked origin ([DEPLOYMENT.md](DEPLOYMENT.md#health-and-headers)). |
| Webhooks answer 400, payments stay "being confirmed", checkout says "Checkout is not open yet" | Razorpay configuration. | [RAZORPAY.md](RAZORPAY.md) §18. |
