# Environment variables

Every variable FORGE reads, where its value comes from, and where production values must live. The schema is `src/lib/env.ts`; if this page and that file disagree, the file wins and this page needs fixing.

This page replaces a `.env.example` file. The project's permission rules block writing env files, so no example file could be created; use the [development setup](#development-setup) below instead.

Related: [DEPLOYMENT.md](DEPLOYMENT.md) (production), [TESTING.md](TESTING.md) (test environments), [RAZORPAY.md](RAZORPAY.md) (payments), [ARCHITECTURE.md](ARCHITECTURE.md) §6 and §27.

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
| CLI scripts (`pnpm db:init`, `pnpm admin:bootstrap`, `pnpm demo:*`, `pnpm maintenance:run`, `pnpm razorpay:check`) | The shell environment, plus `.env.local` when it exists (`tsx --env-file-if-exists=.env.local`). |
| Vitest (`pnpm test`) | Fixed test values set by `tests/setup/test-env.ts`. Provider credentials from your shell are removed. |
| Playwright (`pnpm test:e2e`) | The hermetic environment in `tests/e2e/support/env.ts`. It sets every variable of the schema, so nothing from `.env.local` reaches the E2E server. |
| Production | The hosting platform's environment settings and secret store, and nowhere else. Never a file in the repository. |

Rules:

- **Shell variables win.** Next.js and Node's `--env-file` both keep a variable that is already exported in the shell and ignore the value in `.env.local`. If a change to `.env.local` seems to have no effect, check your shell for an exported copy (list names only: `printenv | cut -d= -f1 | grep -E '^(APP_URL|MONGODB_|RAZORPAY_|S3_|SMTP_)'`).
- **Restart after editing `.env.local`.** The validated environment is cached per process.
- **Use `.env.local` only.** Do not create `.env`, `.env.development` or `.env.production`. Next.js loads `.env.production` automatically during `next build` and `next start`, and standalone builds copy `.env` and `.env.production` into `.next/standalone`.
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
- payments are off: the membership page says "Payments are not configured yet" and the pay buttons are disabled. To turn them on with your own Razorpay test keys, follow [Razorpay test mode](#razorpay-test-mode-development).

Optional lines for development:

```dotenv
# More log output
LOG_LEVEL=debug
```

The two sample (showcase) accounts of the demo data need no variable: the seed and the server derive their password from `BETTER_AUTH_SECRET` and never show it (see [DEMO-DATA.md](DEMO-DATA.md)). `DEMO_SHOWCASE_PASSWORD` only overrides it, for automated tests.

Open the app at the same origin as `APP_URL` (`http://localhost:3000` above, not `http://127.0.0.1:3000`). Better Auth's base URL and trusted origin, and every link in an email, come from `APP_URL`. If you run the dev server on another port, change `APP_URL` to match.

### Razorpay test mode (development)

Use test keys from your own Razorpay account (Dashboard → Test Mode → Account & Settings → API Keys). Set all three variables together:

```dotenv
RAZORPAY_KEY_ID=rzp_test_<your test key id>
RAZORPAY_KEY_SECRET=<your test key secret>
RAZORPAY_WEBHOOK_SECRET=<the secret of your Test Mode webhook, or a long random value if you have none>
```

Then run `pnpm razorpay:check` (it reports the configuration without any network call) and restart `pnpm dev`. The README's [payments section](../README.md#payments-in-development-razorpay-test-mode) has the full steps. Never put live keys (`rzp_live_…`) in `.env.local`: they belong only in the production hosting secrets, and every non-production process ignores them (`pnpm razorpay:check` reports `live-keys-ignored`).

## Reference

"Secret" marks values that must be kept in a secret store in production and never shared, logged or committed. Every production value, secret or not, is set in the hosting platform's environment settings.

### Core

| Variable | Required | Default | Purpose | Production |
| --- | --- | --- | --- | --- |
| `NODE_ENV` | no | `development` | `development`, `test` or `production`. Next.js sets it (`next dev`: development; `next build` and `next start`: production) and Vitest sets `test`. CLI scripts run as development unless you set it. Do not put it in `.env.local`. | Set by the host to `production`. The operator also sets it for the production database commands ([DEPLOYMENT.md](DEPLOYMENT.md#5-production-database-operator-only)). |
| `APP_URL` | yes | none | The public base URL. Better Auth's base URL and trusted origin, cookies, email links, invoice links, canonical URLs, the sitemap and `robots.txt` all derive from it. | Must start with `https://`. |
| `MONGODB_URI` | yes | none | MongoDB connection string; must start with `mongodb://` or `mongodb+srv://`. Development: `mongodb://127.0.0.1:27018/forge?replicaSet=rs0`. Every process except a real production server refuses a host that is not loopback (127.0.0.0/8, `localhost`, `::1`). | Secret (it contains credentials). A replica set, for example MongoDB Atlas. |
| `MONGODB_DB_NAME` | no | the database named in the URI | Overrides the database name in `MONGODB_URI`. | Recommended, for example `forge`. |
| `BETTER_AUTH_SECRET` | yes | none | At least 32 characters. Signs Better Auth sessions and tokens and the support-view cookie, and derives the key that encrypts withdrawal payout details. Changing it signs everyone out, makes existing encrypted payout details unreadable and changes the derived password of the demo showcase accounts (repaired at their next sign-in, [DEMO-DATA.md](DEMO-DATA.md)). | Secret. Generate once (`openssl rand -base64 48` or `openssl rand -hex 32`) and keep it. |
| `CRON_SECRET` | production only | none | At least 24 characters. Bearer token for `GET` or `POST /api/cron/maintenance`. Without it that route answers 503. | Secret. Required: the server refuses to start without it. |

### Email

| Variable | Required | Default | Purpose | Production |
| --- | --- | --- | --- | --- |
| `EMAIL_TRANSPORT` | no | `outbox` | `outbox` (development: stored in MongoDB, shown at `/dev/outbox`, never sent), `resend` or `smtp`. | `resend` or `smtp`; `outbox` is refused. |
| `EMAIL_FROM` | no | `FORGE <no-reply@forge.localhost>` | Sender address and name. | An address on a domain verified with your provider (SPF, DKIM). |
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
| `STORAGE_DRIVER` | no | `local` | `local` (files on disk, served through `/api/files`) or `s3` (any S3-compatible bucket). | `s3`; `local` is refused. |
| `LOCAL_STORAGE_DIR` | no | `.data/uploads` | Directory for the `local` driver, relative to the project folder. | Not used. |
| `S3_ENDPOINT` | no | none (AWS S3) | Endpoint for S3-compatible providers that are not AWS (for example Cloudflare R2 or MinIO). | Only for non-AWS providers. |
| `S3_BUCKET` | when `STORAGE_DRIVER=s3` | none | Bucket name. | |
| `S3_ACCESS_KEY` | when `STORAGE_DRIVER=s3` | none | Access key id. | Secret. |
| `S3_SECRET_KEY` | when `STORAGE_DRIVER=s3` | none | Secret access key. | Secret. |
| `S3_REGION` | no | `auto` | Bucket region. `auto` suits R2; for AWS set the bucket's region (for example `ap-south-1`). | |
| `S3_PUBLIC_URL` | no | none | Base URL for public files (avatars, logos, portfolio images): the bucket's public URL or a CDN. **Also read at build time**: `next.config.ts` derives the `next/image` remote pattern from it, so rebuild after changing it. | Set it, at build time and at run time. |
| `S3_FORCE_PATH_STYLE` | no | `true` when `S3_ENDPOINT` is set, otherwise `false` | Path-style bucket addressing. | As your provider requires. |

### Payments (Razorpay)

Set the three keys together or not at all. Without them payments are off, and the site says so. The states and rules are in [RAZORPAY.md](RAZORPAY.md) §3.

| Variable | Required | Default | Purpose | Production |
| --- | --- | --- | --- | --- |
| `RAZORPAY_KEY_ID` | no (all three or none) | none | Key id; must start with `rzp_test_` or `rzp_live_`. | The live key id (`rzp_live_…`), once Razorpay has issued live keys. |
| `RAZORPAY_KEY_SECRET` | no (all three or none) | none | Key secret (Basic auth and payment signatures). | Secret. |
| `RAZORPAY_WEBHOOK_SECRET` | no (all three or none) | none | The secret entered when the webhook was created in the Razorpay Dashboard. | Secret. The Live Mode webhook has its own secret. |
| `RAZORPAY_LIVE_CHECKOUT_ENABLED` | no | `false` | With live keys in a real production deployment, new checkouts open only when this is `true`. Set it after the domain, merchant activation and webhook are confirmed. Test keys ignore it. | `true` only after go-live checks; unset it to close checkout. |
| `RAZORPAY_API_BASE_URL` | no | `https://api.razorpay.com` | Test-harness override that points the server at the local Razorpay simulator. Refused in a real production process and with live keys. | Never set. |
| `RAZORPAY_CHECKOUT_URL` | no | `https://checkout.razorpay.com/v1/checkout.js` | Test-harness override for the Checkout script. Same restrictions as above. | Never set. |

Live keys are honoured only by a real production deployment. Development, tests and local production builds ignore them, so no real payment can start outside production.

### Demo data

| Variable | Required | Default | Purpose | Production |
| --- | --- | --- | --- | --- |
| `DEMO_SEED` | no | `20261211` | Seed of the demo data generator (a whole number). | Not used: demo data is never seeded into the production database. |
| `DEMO_SHOWCASE_PASSWORD` | no | none (derived) | Optional override, at least 12 characters. Unset, the seed and the server derive the showcase accounts' password from `BETTER_AUTH_SECRET` (HMAC-SHA256 over a fixed label per account), so nothing needs configuring and the password is never stored or shown. Set, it replaces the derived password (automated tests sign in through the ordinary form with it). If it or `BETTER_AUTH_SECRET` changes after a seed, the next sample sign-in repairs the accounts' login, and a Super Admin can repair them on `/admin/demo-data`. See [DEMO-DATA.md](DEMO-DATA.md). | Never set. |

### Operations

| Variable | Required | Default | Purpose | Production |
| --- | --- | --- | --- | --- |
| `LOG_LEVEL` | no | `info` | `debug`, `info`, `warn` or `error`. Logs are JSON lines on stdout and stderr; keys that look sensitive are redacted. | `info`. |
| `FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION` | no | `false` | Only for running a production build on a developer machine (the Playwright suite runs `next start` with it). Allows the outbox, local storage and an http `APP_URL` under `NODE_ENV=production`, skips the production database marker, and makes live Razorpay keys ignored. | Never set. |

## Cross-field rules

`src/lib/env.ts` also checks:

- Razorpay: the three keys together or none; the key id starts with `rzp_test_` or `rzp_live_`; `RAZORPAY_API_BASE_URL` and `RAZORPAY_CHECKOUT_URL` are refused in a real production process and with live keys.
- `EMAIL_TRANSPORT=resend` needs `RESEND_API_KEY`. `EMAIL_TRANSPORT=smtp` needs `SMTP_HOST` and `SMTP_PORT`.
- `STORAGE_DRIVER=s3` needs `S3_BUCKET`, `S3_ACCESS_KEY` and `S3_SECRET_KEY`.
- With `NODE_ENV=production`, unless `FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION=true`: `EMAIL_TRANSPORT` must be `resend` or `smtp`, `STORAGE_DRIVER` must be `s3`, `APP_URL` must use https, and `CRON_SECRET` is required.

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
| `PORT`, `HOSTNAME` | `pnpm start` (`scripts/start.mjs`) and `node .next/standalone/server.js` | Port and address the standalone server listens on. `pnpm start` sets them from `-p` and `-H`; without `-p` it keeps `PORT` (default 3000), and without `-H` it listens on `0.0.0.0` whatever `HOSTNAME` says, because hosts such as DigitalOcean App Platform set `HOSTNAME` to the container name. |
| `NEXT_TELEMETRY_DISABLED` | Next.js | `1` turns off Next.js telemetry (the E2E harness sets it). |
