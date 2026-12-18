# Environment variables

Every variable FORGE reads, where its value comes from, and where production values must live. The schema is `src/lib/env.ts`; if this page and that file disagree, the file wins and this page needs fixing.

This page replaces a `.env.example` file. The project's permission rules block writing env files, so no example file could be created; use the [development setup](#development-setup) below instead.

Related: [DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) (the production runbook for telosforge.in, which wins on any difference), [DEPLOYMENT.md](DEPLOYMENT.md) (the general deployment reference), [TESTING.md](TESTING.md) (test environments), [RAZORPAY.md](RAZORPAY.md) (payments), [ARCHITECTURE.md](ARCHITECTURE.md) §6 and §27.

## How the environment is read

- `src/lib/env.ts` validates the environment with Zod. Application code reads it only through `env()`; the logger is the one exception (it reads `LOG_LEVEL` directly so it can still log when validation fails).
- Validation is lazy: it runs on the first `env()` call. `src/instrumentation.ts` calls `validateEnv()` when a server starts, so a server with a bad configuration stops at once. `next build` skips that check, so a build needs no runtime configuration.
- Errors name the variable and the rule, never the value:

  ```text
  Invalid environment configuration:
    - BETTER_AUTH_SECRET: must be at least 32 characters
  ```

- An empty value (`NAME=`) counts as unset.
- Boolean variables take `true` or `false`.

## Where values come from

| Where | Source |
| --- | --- |
| Development (`pnpm dev`) | `.env.local` in the project folder. It is gitignored and never committed. |
| CLI scripts (`pnpm db:init`, `pnpm admin:bootstrap`, `pnpm demo:*`, `pnpm marketplace:seed-production`, `pnpm maintenance:run`, `pnpm razorpay:check`) | The shell environment, plus `.env.local` when it exists (`tsx --env-file-if-exists=.env.local`). |
| Vitest (`pnpm test`) | Fixed test values set by `tests/setup/test-env.ts`. Provider credentials from your shell are removed. |
| Playwright (`pnpm test:e2e`) | The hermetic environment in `tests/e2e/support/env.ts`. It sets every variable of the schema, so nothing from `.env.local` reaches the E2E server. |
| Production | The hosting platform's environment settings and secret store, and nowhere else. Never a file in the repository. On DigitalOcean App Platform: app-level environment variables with scope "Run and build time", secrets encrypted ([DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §3 Option A). |

Rules:

- **Shell variables win.** Next.js and Node's `--env-file` both keep a variable that is already exported in the shell and ignore the value in `.env.local`. If a change to `.env.local` seems to have no effect, check your shell for an exported copy (list names only: `printenv | cut -d= -f1 | grep -E '^(APP_URL|MONGODB_|RAZORPAY_|S3_|SMTP_)'`).
- **Restart after editing `.env.local`.** The validated environment is cached per process.
- **Use `.env.local` for development.** The owner's gitignored `.env` (created 2026-12-14) holds production-style `APP_URL` and `BETTER_AUTH_SECRET` defaults for production-style runs on this machine, and `.env.local` overrides them; never open or print either file. Neither file reaches the hosting platform, which builds from the repository. Do not create `.env.development` or `.env.production`: Next.js loads `.env.production` automatically while building and serving a production build, and standalone builds copy `.env` and `.env.production` into `.next/standalone`.
- **Never use `.env.prod`.** That gitignored file holds the production MongoDB URI. Nobody working on the code opens, prints, copies, sources or renames it (ARCHITECTURE.md §27).

## Development setup

Start the development database first (`pnpm db:dev`). Then create `.env.local` with freshly generated secrets. This snippet refuses to overwrite an existing file:

```bash
if [ -e .env.local ]; then
  echo ".env.local already exists; edit it instead"
else
  cat > .env.local <<EOF
APP_URL=http://localhost:3000
MONGODB_URI=mongodb://127.0.0.1:27018/forge?replicaSet=rs0
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
CRON_SECRET=$(openssl rand -hex 32)
EMAIL_TRANSPORT=outbox
STORAGE_DRIVER=local
EOF
  chmod 600 .env.local
fi
```

With these values:

- emails are stored in MongoDB and shown at `/dev/outbox`, and nothing is sent;
- uploads are stored in `.data/uploads`;
- payments are off: development has no Razorpay keys, so the membership pages say "Membership checkout is not open yet" and the pay buttons are disabled. As the Super Admin, grant complimentary months to try member features ([Razorpay in development and tests](#razorpay-in-development-and-tests)).

Optional lines for development:

```dotenv
# More log output
LOG_LEVEL=debug
```

The two sample (showcase) accounts of the demo data need no variable: the seed and the server derive their password from `BETTER_AUTH_SECRET` and never show it (see [DEMO-DATA.md](DEMO-DATA.md)). `DEMO_SHOWCASE_PASSWORD` only overrides it, for automated tests.

Open the app at the same origin as `APP_URL` (`http://localhost:3000` above, not `http://127.0.0.1:3000`). Better Auth's base URL and trusted origin, and every link in an email, come from `APP_URL`. If you run the dev server on another port, change `APP_URL` to match.

### Razorpay in development and tests

Development has no Razorpay keys: leave `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` unset in `.env.local`. Membership checkout then stays closed and every other feature works; grant complimentary months to try member features.

- **Production** uses Razorpay live mode, with the keys only in the hosting platform's environment variables. The owner has no live keys yet. New checkouts stay closed until `RAZORPAY_LIVE_CHECKOUT_ENABLED=true`, which is set after merchant activation and the webhook setup ([DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §8, [RAZORPAY.md](RAZORPAY.md) §19).
- **Automated tests** use the local Razorpay simulator and its fixture `rzp_test_` keys: Playwright starts it next to the app (`tests/e2e/support/env.ts`), the Vitest integration tests run it in-process, and the unit tests mock `fetch`. The simulator and those keys exist only for the automated tests; nothing in development or testing contacts Razorpay.
- `pnpm razorpay:check` reports the configuration without any network call and never prints a key.
- Never put live keys (`rzp_live_…`) in `.env.local`: every process except a real production deployment ignores them (`pnpm razorpay:check` reports `live-keys-ignored`).

The README's [payments section](../README.md#payments) states the position in full.

## Reference

"Secret" marks values that must be kept in a secret store in production and never shared, logged or committed. Every production value, secret or not, is set in the hosting platform's environment settings.

### Core

| Variable | Required | Default | Purpose | Production |
| --- | --- | --- | --- | --- |
| `NODE_ENV` | no | `development` | `development`, `test` or `production`. Next.js sets it (`next dev`: development; `next build` and the standalone server that `pnpm start` runs: production) and Vitest sets `test`. CLI scripts run as development unless you set it. Do not put it in `.env.local`. | Not added on the host: `next build` and the standalone server set `production` themselves. The operator gives it per command for the production database commands ([DEPLOYMENT.md](DEPLOYMENT.md#5-production-database-operator-only)), for `pnpm marketplace:seed-production` ([DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §6) and for `pnpm razorpay:check`. Only with `NODE_ENV=production` (and without `FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION`) does the seed write to a database marked production; any other process seeds only a local database marked development, as a rehearsal, or under `NODE_ENV=test` a local, unmarked `forge_test_*` database ([DATABASE.md](DATABASE.md#the-production-sample-seed)). |
| `APP_URL` | yes | none | The public base URL. Better Auth's base URL and trusted origin, secure cookies (with an https URL), email links (verification, password reset), invoice links, the default sender address, `metadataBase` and canonical URLs, the sitemap and `robots.txt` all derive from it. | `https://telosforge.in`. Must start with `https://`. |
| `MONGODB_URI` | yes | none | MongoDB connection string; must start with `mongodb://` or `mongodb+srv://`. Development: `mongodb://127.0.0.1:27018/forge?replicaSet=rs0`. Every process except a real production server refuses a host that is not loopback (127.0.0.0/8, `localhost`, `::1`). | Secret (it contains credentials). A replica set, for example MongoDB Atlas. |
| `MONGODB_DB_NAME` | in production, unless `MONGODB_URI` names the database | the database named in the URI | Overrides the database name in `MONGODB_URI`. With neither, the MongoDB driver uses a database called `test`. | For example `forge`. Required unless the `MONGODB_URI` path names the database (`…/forge?…`): the server refuses to start with neither. Atlas's default connection string (`…/?retryWrites=…`) names none. |
| `BETTER_AUTH_SECRET` | yes | none | At least 32 characters. Signs Better Auth sessions and tokens and the support-view cookie, and derives the key that encrypts withdrawal payout details. Changing it signs everyone out, makes existing encrypted payout details unreadable and changes the derived password of the demo showcase accounts (repaired at their next sign-in, [DEMO-DATA.md](DEMO-DATA.md)). | Secret. Generate once (`openssl rand -base64 48` or `openssl rand -hex 32`) and keep it. |
| `CRON_SECRET` | production only | none | At least 24 characters. Bearer token for `GET` or `POST /api/cron/maintenance`. Without it that route answers 503. | Secret. Required: the server refuses to start without it. |

### Email

| Variable | Required | Default | Purpose | Production |
| --- | --- | --- | --- | --- |
| `EMAIL_TRANSPORT` | no | `outbox`; `none` in production | `none` (no email: nothing sent or recorded; verification is not required and admins issue password reset links, ARCHITECTURE §19), `outbox` (development: stored in MongoDB, shown at `/dev/outbox`, never sent), `resend` or `smtp`. | Unset or `none` (telosforge.in, 2026-12-17), or `resend`/`smtp` with their variables; `outbox` is refused. |
| `EMAIL_FROM` | no | `FORGE <no-reply@<host of APP_URL>>` | Sender address and name. Unset, it is derived from `APP_URL` (`FORGE <no-reply@telosforge.in>` in production, `FORGE <no-reply@localhost>` with the development setup). | An address on a domain verified with your provider (SPF, DKIM); the default qualifies once `telosforge.in` is verified. |
| `SUPPORT_EMAIL` | no | none | Named in email footers ("Questions? Reply to this email or write to …"). Contact-form submissions are copied to it; without it they go to the support email in the platform settings, if one is set. | Recommended. |
| `RESEND_API_KEY` | when `EMAIL_TRANSPORT=resend` | none | Resend API key. | Secret. |
| `SMTP_HOST` | when `EMAIL_TRANSPORT=smtp` | none | SMTP server host. | |
| `SMTP_PORT` | when `EMAIL_TRANSPORT=smtp` | none | SMTP port (a positive whole number). | |
| `SMTP_USER` | no | none | SMTP user name. FORGE authenticates only when both `SMTP_USER` and `SMTP_PASSWORD` are set. | |
| `SMTP_PASSWORD` | no | none | SMTP password. | Secret. |
| `SMTP_SECURE` | no | `true` when `SMTP_PORT` is 465, otherwise `false` | Use TLS from the start of the connection. | |

### File storage

| Variable | Required | Default | Purpose | Production |
| --- | --- | --- | --- | --- |
| `STORAGE_DRIVER` | no | `local` | `local` (files on disk, served through `/api/files`) or `s3` (any S3-compatible bucket). | `local` (telosforge.in, 2026-12-17): on an ephemeral disk such as App Platform's, every redeploy or restart deletes the files (DEPLOY-TELOSFORGE §4). `s3` keeps them. |
| `LOCAL_STORAGE_DIR` | no | `.data/uploads` | Directory for the `local` driver, relative to the project folder (`pnpm start` resolves it against the project folder too, although the standalone server runs inside `.next/standalone`). | Optional with `local`; any writable folder. |
| `S3_ENDPOINT` | no | none (AWS S3) | Endpoint for S3-compatible providers that are not AWS (for example Cloudflare R2 or MinIO). | Only for non-AWS providers. |
| `S3_BUCKET` | when `STORAGE_DRIVER=s3` | none | Bucket name. | |
| `S3_ACCESS_KEY` | when `STORAGE_DRIVER=s3` | none | Access key id. | Secret. |
| `S3_SECRET_KEY` | when `STORAGE_DRIVER=s3` | none | Secret access key. | Secret. |
| `S3_REGION` | no | `auto` | Bucket region. `auto` suits R2; for AWS set the bucket's region (for example `ap-south-1`). | |
| `S3_PUBLIC_URL` | in production with `s3` (https) | none | Base URL for public files (avatars, logos, portfolio images): the bucket's public URL or a CDN. **Also read at build time**: `next.config.ts` derives the `next/image` remote pattern from it, so rebuild after changing it. Public file URLs are stored with the origin they had at upload time, so changing the origin later needs a migration of the stored URLs. | Required with `s3`: the server refuses to start without it, or with an http URL. Set it, at build time and at run time, before the first upload. The page Content-Security-Policy allows images only from its origin (and the app's). Not used with `local`. |
| `S3_FORCE_PATH_STYLE` | no | `true` when `S3_ENDPOINT` is set, otherwise `false` | Path-style bucket addressing. | As your provider requires. |

### Payments (Razorpay)

Production uses Razorpay live mode: the three live values are set only as the hosting platform's environment variables (on DigitalOcean App Platform, encrypted app-level variables). The owner has no live keys yet, and new checkouts stay closed until `RAZORPAY_LIVE_CHECKOUT_ENABLED=true`, which is set after merchant activation and the webhook setup. Development leaves all three unset; the local simulator's fixture `rzp_test_` keys exist only for the automated tests. Set the three keys together or not at all. Without them payments are off, and the site says so. Owner decision 2026-12-18: until the live keys exist, production may run with the owner's Razorpay test keys and `RAZORPAY_TEST_MODE_IN_PRODUCTION=true` to try the payment flow (anyone can then get a membership with a test payment), and development may use the same test keys. The states and rules are in [RAZORPAY.md](RAZORPAY.md) §3.

| Variable | Required | Default | Purpose | Production |
| --- | --- | --- | --- | --- |
| `RAZORPAY_KEY_ID` | no (all three or none) | none | Key id; must start with `rzp_test_` (the automated tests' fixture keys) or `rzp_live_`. | The live key id (`rzp_live_…`), once Razorpay has issued live keys. |
| `RAZORPAY_KEY_SECRET` | no (all three or none) | none | Key secret (Basic auth and payment signatures). | Secret. |
| `RAZORPAY_WEBHOOK_SECRET` | no (all three or none) | none | The secret entered when the webhook was created in the Razorpay Dashboard. | Secret: the secret of the Live Mode webhook. |
| `RAZORPAY_LIVE_CHECKOUT_ENABLED` | no | `false` | With live keys in a real production deployment, new checkouts open only when this is `true`. Set it after the domain, merchant activation and webhook are confirmed. The fixture test keys of the automated tests ignore it. | `true` only after merchant activation, the webhook setup and the go-live checks; unset it to close checkout again. |
| `RAZORPAY_TEST_MODE_IN_PRODUCTION` | no | `false` | `true` lets a real production deployment use Razorpay test keys, so the payment flow can be tried on the live site with test cards and UPI ids (owner decision 2026-12-18). Anyone can then get a membership with a test payment. No effect with live keys or outside production. | Unset, except while trying the flow in test mode before the live keys exist; remove it with the test keys when the live keys go in. |
| `RAZORPAY_API_BASE_URL` | no | `https://api.razorpay.com` | Test-harness override that points the server at the local Razorpay simulator. Refused in a real production process and with live keys. | Never set. |
| `RAZORPAY_CHECKOUT_URL` | no | `https://checkout.razorpay.com/v1/checkout.js` | Test-harness override for the Checkout script. Same restrictions as above. | Never set. |

Live keys are honoured only by a real production deployment. Development, tests and local production builds ignore them, so no real payment can start outside production.

### Demo data

| Variable | Required | Default | Purpose | Production |
| --- | --- | --- | --- | --- |
| `DEMO_SEED` | no | `20261211` | Seed of the demo data generator (a whole number). `pnpm marketplace:seed-production` also uses it for a new batch when `--seed` is not given; a resumed batch keeps the seed it started with. | Not needed: unset, the production sample seed uses `20261211` for its batch. |
| `DEMO_SHOWCASE_PASSWORD` | no | none (derived) | Optional override, at least 12 characters. Unset, the seed and the server derive the showcase accounts' password from `BETTER_AUTH_SECRET` (HMAC-SHA256 over a fixed label per account), so nothing needs configuring and the password is never stored or shown. Set, it replaces the derived password (automated tests sign in through the ordinary form with it). If it or `BETTER_AUTH_SECRET` changes after a seed, the next sample sign-in repairs the accounts' login, and a Super Admin can repair them on `/admin/demo-data`. See [DEMO-DATA.md](DEMO-DATA.md). | Never set: the production sample seed creates no showcase (sample sign-in) accounts. |

### Operations

| Variable | Required | Default | Purpose | Production |
| --- | --- | --- | --- | --- |
| `LOG_LEVEL` | no | `info` | `debug`, `info`, `warn` or `error`. Logs are JSON lines on stdout and stderr; keys that look sensitive are redacted. | `info`. |
| `CLIENT_IP_HEADER` | no | none | The one request header that carries the visitor's IP address, set by the hosting platform (an HTTP header name, case-insensitive, for example `do-connecting-ip`). Set, FORGE's rate limits and Better Auth (`advanced.ipAddress.ipAddressHeaders`) read the address only from that header, and ignore `X-Forwarded-For` and `X-Real-IP`; a request without it falls into one shared rate-limit bucket. Unset, FORGE uses `X-Forwarded-For` (right-most valid entry), then `X-Real-IP`, and Better Auth uses `X-Forwarded-For` when it holds one address. Safe only behind a platform that sets the header on every request; anywhere else a visitor could send it and pick any address. See [DEPLOYMENT.md](DEPLOYMENT.md#client-addresses-and-rate-limits). | `do-connecting-ip` on DigitalOcean App Platform; unset elsewhere unless your proxy sets such a header on every request. |
| `FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION` | no | `false` | Only for running a production build on a developer machine (the Playwright suite runs the standalone server, `scripts/start.mjs`, with it). Allows the outbox, local storage and an http `APP_URL` under `NODE_ENV=production`, skips the production database marker, and makes live Razorpay keys ignored. With it, `pnpm marketplace:seed-production` runs as a rehearsal and seeds only a local database marked development. | Never set. |

## Cross-field rules

`src/lib/env.ts` also checks:

- Razorpay: the three keys together or none; the key id starts with `rzp_test_` or `rzp_live_`; `RAZORPAY_API_BASE_URL` and `RAZORPAY_CHECKOUT_URL` are refused in a real production process and with live keys.
- `EMAIL_TRANSPORT=resend` needs `RESEND_API_KEY`. `EMAIL_TRANSPORT=smtp` needs `SMTP_HOST` and `SMTP_PORT`.
- `STORAGE_DRIVER=s3` needs `S3_BUCKET`, `S3_ACCESS_KEY` and `S3_SECRET_KEY`.
- With `NODE_ENV=production`, unless `FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION=true`: `EMAIL_TRANSPORT` must not be `outbox` (unset means `none`), `APP_URL` must use https, `CRON_SECRET` is required, `MONGODB_URI` must not be malformed (an `@` in the user name or password that is not percent-encoded as `%40`, or a missing host, is refused; the driver also needs `: / ? # [ ]` there percent-encoded, which the server reports only when it connects), `MONGODB_DB_NAME` is required unless `MONGODB_URI` names the database, and `S3_PUBLIC_URL` is required with `STORAGE_DRIVER=s3` and must use https.

## Build-time variables

FORGE renders every route at request time, so `next build` needs no database and no secrets. The one exception is `S3_PUBLIC_URL`, which `next.config.ts` reads while building. The app uses no `NEXT_PUBLIC_` variables.

## Other variables (scripts and tools)

These are not part of the app's schema. They configure the tooling around it.

| Variable | Used by | Purpose |
| --- | --- | --- |
| `ADMIN_BOOTSTRAP_PASSWORD` | `pnpm admin:bootstrap` | The new Super Admin's password when there is no terminal to type it into. Prefer the hidden prompt; a value typed on the command line stays in your shell history. |
| `FORGE_MONGO_PORT`, `FORGE_MONGO_DIR` | `scripts/dev-mongo.sh` (`pnpm db:dev`) | Port (default `27018`) and data directory (default `.data/mongo`) of the development MongoDB. The docs and the E2E harness assume port 27018. |
| `MONGOMS_SYSTEM_BINARY` | Vitest global setup | Path to the `mongod` binary. Default: `/opt/homebrew/bin/mongod`, then `which mongod`. Tests never download MongoDB. |
| `E2E_WORKERS`, `E2E_SIM_ONLY`, `E2E_SKIP_RESET`, `E2E_REUSE_SERVER`, `E2E_SERVER_LOGS`, `E2E_RUN_ID` | Playwright | See [TESTING.md](TESTING.md#e2e-variables). |
| `CI` | Playwright | When set, `test.only` fails the run. |
| `SIM_PORT`, `SIM_KEY_ID`, `SIM_KEY_SECRET`, `SIM_WEBHOOK_SECRET`, `SIM_WEBHOOK_URL` | Razorpay simulator | Fixture defaults; see `tests/e2e/razorpay-sim/README.md`. |
| `PORT`, `HOSTNAME` | `pnpm start` (`scripts/start.mjs`) and `node .next/standalone/server.js` | Port and address the standalone server listens on. `pnpm start` sets them from `-p` and `-H`; without `-p` it keeps `PORT` (default 3000), and without `-H` it listens on `0.0.0.0` whatever `HOSTNAME` says, because container platforms often set `HOSTNAME` to the container's own name. |
| `NEXT_TELEMETRY_DISABLED` | Next.js | `1` turns off Next.js telemetry (the E2E harness sets it). |
