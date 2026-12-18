# Troubleshooting

Common failures in development, tests and deployment, with the message you see, the cause and the fix. Messages are quoted from the code; "…" stands for a part that varies.

Payment problems have their own table in [RAZORPAY.md](RAZORPAY.md) §18. Demo data problems are covered in [DEMO-DATA.md](DEMO-DATA.md); the messages of the production sample seed are in [§8](#the-sample-marketplace-seed).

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
| `[…] Refusing to run against a non-local database without --allow-remote. For development, point MONGODB_URI at the local database (pnpm db:dev).` (exit code 2) | `db:init`, `admin:bootstrap`, `maintenance:run` or `marketplace:seed-production` was pointed at a remote database. | For development, use the local database. Only the owner's production deployment uses `--allow-remote`. |
| `[…] Remote databases are only used by production processes. Run this in the production environment with NODE_ENV=production.` (exit code 2) | One of those scripts got `--allow-remote` for a remote database, but `NODE_ENV` is not `production`. | For development, use the local database. For the operator's production steps, start the command with `NODE_ENV=production`, exactly as in [DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §6. |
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
| `[FAILED] No other demo data: … Run pnpm demo:reset on this local database first.` (`pnpm marketplace:seed-production`, exit code 1) | A rehearsal of the production seed on the development database found development demo data. | `pnpm demo:reset --yes`, then run the rehearsal again ([DEMO-DATA.md](DEMO-DATA.md#a-rehearsal-on-the-development-database)). |
| `[FAILED] Show demo data is off: Show demo data is on: turn it off in Admin > Settings until the seed has finished and passed its checks.` (in a rehearsal) | A development database starts with "Show demo data" on, and the seed refuses to start while it is on. | Switch it off in `/admin/settings`, then run the rehearsal again. |
| `State: not-configured (Payments are not configured)` (`pnpm razorpay:check`) | No Razorpay keys, or only some of the three variables. The development setup has none. | In development nothing is wrong: checkout is exercised by the automated tests against the local simulator ([ENVIRONMENT.md](ENVIRONMENT.md#razorpay-in-development-and-tests)). In production, set the three live values together as hosting variables ([RAZORPAY.md](RAZORPAY.md) §19). |
| `State: live-keys-ignored (Live keys are ignored here)` | Live keys in a process that is not a real production deployment (for example in `.env.local`), or the check ran with the production variables but without `NODE_ENV=production`. | In development, remove them: live keys belong only in the production hosting environment variables. To check the production configuration, run `NODE_ENV=production pnpm razorpay:check` (below). |
| `State: test-keys-ignored (Test keys are ignored here)` | Test keys (`rzp_test_…`) on the production host while `RAZORPAY_LIVE_CHECKOUT_ENABLED` is not `true`. | To try the payment flow in test mode, set `RAZORPAY_LIVE_CHECKOUT_ENABLED=true` and redeploy (anyone can then get a membership with a test payment). To take real payments, replace the test keys with the live keys and the webhook secret once Razorpay approves the merchant account. |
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
| Every page starts with "Most profiles and jobs on FORGE are samples that show how it works. …" (or "Some …") | The sample notice: "Show demo data" is on and the sample marketplace is seeded. It says "Most" while samples outnumber genuine listings among the open public jobs or the listed freelancer profiles, "Some" once genuine ones lead in both, and disappears once no sample job or profile is listed. Visitors can hide it for their browser session. | Nothing, while the samples should show. To hide every sample and the notice at once, switch "Show demo data" off in Admin → Settings ([DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §10). |
| Switching on "Show demo data" fails with "Show demo data stays off on this production database until the sample marketplace is seeded: the operator runs pnpm marketplace:seed-production first, then waits at least 60 seconds." ("Seed the sample marketplace first (pnpm marketplace:seed-production)." under the switch) | The production database has no complete sample batch yet: the seed has not run, or it has not finished. | Run or finish the seed ([DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §6), wait a minute, then switch it on again. |
| Switching on "Show demo data" fails with "The sample marketplace finished seeding less than a minute ago. Wait a minute, so every server shows the sample notices along with it, then turn on Show demo data." ("Wait a minute after seeding, then try again." under the switch) | The seed finished less than 60 seconds ago. Each server remembers for up to a minute that the database held no sample data, and the sample notices must show with the first sample. | Wait a minute, then save again. |
| Visitors opening `/explore`, `/jobs` or `/freelancers` land on the sign-in page or the membership page | These marketplace pages need a membership (ARCHITECTURE.md §18), and while checkout is closed nobody can buy one. | Expected until checkout opens ([DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §8 and the known limitation in §9). A Super Admin can grant complimentary months meanwhile; staff accounts open these pages without one. |
| Admin → Demo data says "Demo data tools are disabled on this database: the server is running in production mode" | Expected on production: seeding, generating and resetting from that page run only against the local development database. | Nothing. The sample marketplace comes from `pnpm marketplace:seed-production` ([DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §6); the page shows its batch, and **Run checks** still works. |
| Renewal reminders are not sent, or checkouts stay pending after 24 hours | The maintenance cron is not calling `/api/cron/maintenance` with the right token (401) or `CRON_SECRET` is not set (503). | Fix the scheduler ([DEPLOYMENT.md](DEPLOYMENT.md#8-maintenance-cron)). |
| Uploads over 4.5 MB fail on Vercel | Vercel Functions limit request bodies to 4.5 MB. | Accept the limit, or run FORGE on a Node.js host ([DEPLOYMENT.md](DEPLOYMENT.md#option-c-vercel)). |
| Sign-in or the contact form says "Too many attempts" for everyone at once, and the log shows `could not determine a client IP` | `CLIENT_IP_HEADER` names a header the platform does not send, so every visitor shares one rate-limit bucket. | Set it to the header the platform sets on every request (`do-connecting-ip` on DigitalOcean App Platform), or remove it, and redeploy ([DEPLOYMENT.md](DEPLOYMENT.md#client-addresses-and-rate-limits)). |
| The browser console shows `Refused to load …` or `Refused to frame …` because it violates the Content Security Policy | A page loads something the policy does not allow (for example a new third-party script, or a storage URL other than `S3_PUBLIC_URL`). | Check `S3_PUBLIC_URL`; for Razorpay Checkout, close checkout (unset `RAZORPAY_LIVE_CHECKOUT_ENABLED`) until `src/server/security/csp.ts` allows the blocked origin ([DEPLOYMENT.md](DEPLOYMENT.md#health-and-headers)). |
| Webhooks answer 400, payments stay "being confirmed", checkout says "Checkout is not open yet" | Razorpay configuration. | [RAZORPAY.md](RAZORPAY.md) §18. |

### The sample marketplace seed

Messages of `pnpm marketplace:seed-production`, run by the operator as in [DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §6. Its error messages start with `[marketplace:seed-production]`, and each check line starts with `[passed]` or `[FAILED]`. `echo $?` right after the command prints its exit code. No message here is fixed by a flag the command does not have: there is no override. When a fix below says "stop and ask the owner", change nothing in the database and do not run the seed again until the owner has decided.

**Exit code 2: wrong usage, or the target was refused.** Nothing was written.

| What you see | Why | What to do |
| --- | --- | --- |
| `Refusing to seed the marketplace: --confirm-database names "…", but the connected database is "…".` | The name after `--confirm-database` is not the database the exported variables point at. The second name is the connected database; the `[marketplace:seed-production] database: …` line at the start of the output shows it too. | If the connected database is the production database, run the command again with its name. If it is not, fix `MONGODB_URI` or `MONGODB_DB_NAME` in the shell first. |
| `Refusing to seed the marketplace: the database is not marked as production yet (run NODE_ENV=production pnpm db:init --allow-remote against it first).` | `db:init` has not run against this database. | Run `db:init` and `admin:bootstrap` ([DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §6), then the seed. |
| `Refusing to seed the marketplace: the database is marked as a development database, and a production process seeds only the production database.` | The variables point at a development database, or a copy of one. | Point the shell at the production database. Never seed a development database for production. |
| `--confirm-database <name> is required: name the database this command connects to.`, followed by the usage text | The flag is missing. | Add `--confirm-database <db>`. |
| `--yes needs --actor <email of an active super admin>.` | `--yes` without `--actor`. | Add `--actor <super admin email>`. |
| `Use either --yes or --verify-only, not both.` or `--verify-only takes only --confirm-database (and --allow-remote).` | Two modes in one command. | Run the seed and the check as separate commands. |
| `Unknown option "…". There are no options for quantities, profiles or sample sign-in accounts.` | A flag the command does not have. | Use only the flags in the usage text (`--help` prints it). The quantities are fixed. |
| `--seed needs a whole number (got "…").`, or a message about `--anchor` | A wrong `--seed` or `--anchor` value. | Leave both out on production: a new batch then uses the default seed and anchors at the moment it starts. |
| `Refusing to run against a non-local database without --allow-remote. …` or `Remote databases are only used by production processes. …` | `--allow-remote` or `NODE_ENV=production` is missing ([§3](#3-database-guards)). | Use the exact commands in [DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §6. |

**Exit code 1: a check refused the run.** Nothing was written. The output lists the checks with `[FAILED]` in front of each failed one and ends with `The production seed would refuse to start (nothing was written). …` or `The production seed would fail (nothing was written). …` after a dry run, or `The production seed refused to start (nothing was written). …` after `--yes`.

| Failed check and its message | Why | What to do |
| --- | --- | --- |
| "Indexes are built": `Missing indexes on …. Run pnpm db:init (on production: NODE_ENV=production pnpm db:init --allow-remote) first.` | `db:init` has not run with this release: a release can add indexes, and production servers never build them. | Run `NODE_ENV=production pnpm db:init --allow-remote` from the same clone, then the seed again. |
| "Show demo data is off": `Show demo data is on: turn it off in Admin > Settings until the seed has finished and passed its checks` or `Showcase sign-ins is on: turn it off in Admin > Settings (production has no sample sign-in accounts)` | The seed starts only while nothing can be shown. | Switch the setting off in Admin → Settings ("Features"), save, and run again. |
| "Show demo data is off": `There is no platform settings document yet. Run pnpm db:init first.`, or "The taxonomy is ready": `The taxonomy has no active categories with skills. Run pnpm db:init first.` | `db:init` has not run, or did not finish. | Run `db:init`, then the seed again. |
| "The actor is an active super admin": `--actor …: no account uses that email. Name an active super admin.` (or `it is a demo account`, `the account is deleted`, `the account is not a super admin`, `the account is not active`) | `--actor` must name an active Super Admin; the batch and the audit log record it. | Use the email of the Super Admin that `admin:bootstrap` created. |
| "No other demo data": `… A production database must hold no other demo data: stop and ask the owner.` | The production database holds demo records of another batch. | Stop and ask the owner. Delete nothing. |
| "No real account uses the sample email domain": `… use @demo.forge.invalid. Stop and ask the owner: the seed never changes real accounts.` | A real account uses the reserved sample domain. | Stop and ask the owner. |
| "No real record carries a demo batch id": `… carry a demo batch id. Stop and ask the owner: the seed never changes real records.` | A real record is labelled with a batch id. | Stop and ask the owner. |
| "The batch can be resumed": `batch … uses seed …: omit --seed or pass --seed …` or `batch … is anchored at …: omit --anchor or pass that moment` | A resumed batch keeps its own seed and anchor. | Run the same command without `--seed` and `--anchor`. |
| "The batch can be resumed": `batch … recorded other quantities than this release seeds: stop and ask the owner` | The batch was started by a release with other quantities. | Stop and ask the owner. |
| "No collisions with existing records": `… Nothing outside the batch is ever changed.` | A real record took an email, username, slug, company name or id of the planned sample world after it was built. | Run the dry run again: the next run builds around it. If it still fails, stop and ask the owner. |
| "The world matches the first attempt": `The rebuilt world differs from the one the first attempt started writing (…). … Nothing was deleted. Run the first attempt's release again with the same categories and skills; if it still differs, stop and ask the owner.` | Part of the batch is stored, and the world rebuilt now differs from it: the release, the categories and skills, or real records that took a sample email, username, slug or company name changed since the first attempt. After `--yes`, which has claimed the batch by then, the output ends with this message itself, the run stops before it writes any sample record, and the batch is left FAILED. | Run the command from the release (the same commit) of the first attempt, with the same categories and skills. If it still differs, stop and ask the owner. |
| `There are … production sample batches (…); there must be at most one. Nothing was changed. Stop and ask the owner.` | The database holds more than one live production batch. This message comes without check lines. | Stop and ask the owner. |

**Exit code 1: the run stopped, or could not start.** Nothing outside the batch was changed and nothing was deleted.

| What you see | Why | What to do |
| --- | --- | --- |
| `… The batch is marked FAILED and nothing was deleted; run the same command again to resume.` | The run failed while writing, for example after a lost connection. | Fix the cause if the message names one, then run the same `--yes` command again from the same clone. It inserts only what is missing and prints `Resumed and completed batch …`. |
| `The sample world collides with existing records: …` | A real record took a planned email, username, slug, company name or id just before the run wrote. The batch is marked FAILED before anything of it was written. | Run the same `--yes` command again; it builds around the real record. If it fails again, stop and ask the owner. |
| `The stored records do not match the plan: …` or `Integrity checks failed: …. Nothing was deleted.` | The stored batch does not match its plan, or breaks an integrity rule. The batch is FAILED, so "Show demo data" cannot be switched on. | Stop and ask the owner. |
| `Another run of the production seed is writing this batch right now. Wait for it to finish, then run the command again. (batch …)` | Another run is writing the batch, or an earlier run's process died less than 10 minutes after its last progress. | If another run is going, wait for it to end. If none is, wait until 10 minutes have passed since the earlier run stopped, then run the same command again. |
| `Another run took over batch … while this one was running. This run stopped without changing it further.` | This run sent no progress for more than 10 minutes, and another run resumed the batch. | Let the other run finish, then run `--verify-only`. |
| `The service is temporarily unavailable. Please try again shortly.` | The command could not reach the database: for example, this machine's address is not in the Atlas network access list, or the connection string is wrong. | Fix the connection, then run the same command again. |
| `Invalid environment configuration:` followed by variable names | With `NODE_ENV=production` the production rules apply, and a production variable is missing from this shell or breaks a rule ([§2](#2-environment-and-configuration)). | Export every variable from [DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §4, then run again. |

**`--verify-only` exit code 1:** it ends with `Some checks failed.`

| What you see | Why | What to do |
| --- | --- | --- |
| `[FAILED] The production sample batch is complete: There is no production sample batch yet. Seed it first.` | Nothing was seeded on this database. | Run the dry run and the seed ([DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §6). |
| `[FAILED] The production sample batch is complete: Batch … is FAILED: …. Run the seed again to resume it.` (or `is SEEDING`) | The seed has not finished. | Run the same `--yes` command again (after 10 minutes if a run died while writing). |
| Any other `[FAILED]` line | The stored batch breaks a check. | Keep "Show demo data" off (or switch it off), and stop and ask the owner. |
