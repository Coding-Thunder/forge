# Deploying FORGE

How to run FORGE in production on DigitalOcean App Platform (the host chosen for telosforge.in), on your own Node.js server, or, with limits, on Vercel: the build, the start command, hosting secrets, client addresses, the production database, the first Super Admin, Razorpay live mode, the maintenance cron, storage, email, the sample marketplace and demo mode, a go-live checklist and rollback.

[DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) is the step-by-step runbook for the first deployment at https://telosforge.in (DNS, provider accounts and the owner's manual actions). This page explains the parts that apply to any deployment. The two must never disagree; if they do, the runbook wins and this page needs fixing. The binding rules are in [ARCHITECTURE.md](ARCHITECTURE.md) §21 (payments), §27 (production data safety) and §28 (telosforge.in).

**Status:** FORGE has not been deployed. Nothing is deployed and the production database is not touched until the owner authorizes it. Steps marked **(owner)** are manual actions for the owner or the operator they appoint; no coding agent or automated workflow performs them.

## 1. What production needs

| Part | Requirement |
| --- | --- |
| Application host | Node.js 22.12 or newer running the standalone server: DigitalOcean App Platform (the chosen host), or a server behind an HTTPS reverse proxy. Vercel works only with the limits in section 3. |
| Database | A MongoDB replica set, for example MongoDB Atlas. FORGE needs transactions. |
| File storage | An S3-compatible bucket: DigitalOcean Spaces with App Platform, or AWS S3, Cloudflare R2, MinIO. Local storage is refused in production. |
| Email | Resend, or any SMTP service, with a verified sending domain. The development outbox is refused in production. |
| Payments | Your Razorpay merchant account in live mode. Live keys come after Razorpay verifies the website and activates the account (the owner has none yet); until then checkout stays closed. |
| Scheduler | Something that calls the maintenance endpoint every hour. |
| Domain | An https URL for `APP_URL`. |

## 2. Build

```bash
pnpm install --frozen-lockfile
pnpm build
```

- The build needs no database and no secrets: every route renders at request time, and `src/instrumentation.ts` skips its checks while building.
- One exception: `S3_PUBLIC_URL` must be set when you build, because `next.config.ts` turns it into the `next/image` remote pattern. Rebuild after changing it.
- Build in a clean checkout or on the host, with no `.env*` files in the project folder. `next build` loads `.env.local` and `.env.production*` if they exist, and standalone output copies `.env` and `.env.production` into `.next/standalone`. Never create `.env.production`, and never rename `.env.prod` (ARCHITECTURE.md §27).
- `next.config.ts` sets `output: "standalone"`, so `next build` produces `.next/standalone/server.js`, a self-contained Node.js server. `pnpm build` then copies `public/` and `.next/static/` into `.next/standalone` (`scripts/prepare-standalone.mjs`), which the standalone server needs to serve its static files.

## 3. Run the server

FORGE runs as one long-lived Node.js process, the standalone server, and is built for it:

- MongoDB connection pools stay open between requests (Mongoose up to 10 connections, Better Auth's client up to 5);
- uploads of up to 10 MB pass through the app (`POST /api/uploads` checks the size and the real file type before storing the object);
- the demo-data tools (on a local development database only; production gets its samples from a command, section 11) keep seeding and generating after their request returns (`after()`, with progress shown on the page);
- the hourly maintenance call (section 8) runs every job to the end, reconciliation with Razorpay included.

`pnpm start` runs `.next/standalone/server.js` through `scripts/start.mjs`. It takes `next start`'s `-p`/`--port` and `-H`/`--hostname` flags (the port otherwise comes from `PORT`, then 3000; without `-H` it listens on `0.0.0.0`), loads env files the way `next start` does, with variables already set in the environment taking precedence, and resolves a relative `LOCAL_STORAGE_DIR` against the project folder (the standalone server itself runs inside `.next/standalone`). `PORT=3000 HOSTNAME=127.0.0.1 node .next/standalone/server.js` also works once the build is complete. The E2E suite starts the build exactly like production (`node scripts/start.mjs -p 3200 -H 127.0.0.1`). Plain `next start` serves the build too but warns that it does not work with standalone output; nothing in FORGE uses it.

### Option A: DigitalOcean App Platform

The host chosen for telosforge.in. [DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §3 Option A has the steps (and wins if this summary ever differs); facts about App Platform's screens and plans are not part of this repository, so the runbook says where to check them in the DigitalOcean control panel.

- One Node.js web service from the GitHub repository (`Coding-Thunder/forge`, branch `main`): build command `pnpm build`, run command `pnpm start` without `-p` or `-H` (it listens on `0.0.0.0`, on the port in `PORT`), health check path `/api/health`.
- Every production variable (section 4) as an app-level environment variable with scope "Run and build time", secrets encrypted. The build reads `S3_PUBLIC_URL`. Set `CLIENT_IP_HEADER=do-connecting-ip` ([client addresses](#client-addresses-and-rate-limits)).
- DigitalOcean Spaces as the S3 store (section 9).
- The hourly maintenance call (section 8): nothing in this repository schedules it on App Platform.
- MongoDB Atlas network access: allow the app's outbound addresses, or all addresses with a strong database password.

### Option B: your own Node.js server

1. Build with `pnpm build` (section 2). It already copies the static files into the standalone folder.

2. Start it with every production variable in its environment (from the host's secret store, or a systemd `EnvironmentFile` readable only by the service user), under systemd or PM2 as a non-root user, so it restarts after a crash or reboot:

   ```bash
   pnpm start -p 3000 -H 127.0.0.1
   ```

3. Put a reverse proxy (Caddy or Nginx) in front:
   - HTTPS for your domain, and permanent redirects from http and from any alternative host name (such as `www`) to the one origin in `APP_URL`;
   - forward `Host`, `X-Forwarded-Proto` and `X-Forwarded-For`;
   - allow request bodies of at least 12 MB (uploads are up to 10 MB);
   - pass request bodies through unchanged: Razorpay webhooks are verified against the exact raw bytes.

### Option C: Vercel

Vercel runs FORGE as serverless functions. It works, with two limits:

- **Uploads:** Vercel Functions accept request bodies of at most 4.5 MB (Vercel's documented limit), below FORGE's 10 MB document uploads and 5 MB portfolio images (`POST /api/uploads`). On Vercel those uploads fail; FORGE has no direct-to-storage upload path.
- **Cron:** an hourly schedule needs a paid Vercel plan. The maintenance route accepts Vercel Cron's `GET` request with `Authorization: Bearer <CRON_SECRET>`, which Vercel sends when `CRON_SECRET` is set. The repository has no `vercel.json`; add one with exactly `{ "crons": [{ "path": "/api/cron/maintenance", "schedule": "0 * * * *" }] }`, or call the route from an external scheduler (section 8).

Setup: install command `pnpm install --frozen-lockfile`, build command `pnpm build`, Node.js 22; every production variable under Project Settings → Environment Variables (Production), including `S3_PUBLIC_URL`, which the build needs; leave `CLIENT_IP_HEADER` unset. Database network access: Vercel uses changing outbound addresses, so MongoDB Atlas needs either a wide network allow-list with a strong database password or Atlas's private networking options.

### Client addresses and rate limits

FORGE's rate limits (sign-in, sign-up, password reset, the contact form and the other public actions) and Better Auth's own rate limits key on the visitor's IP address; audit records store it.

- **`CLIENT_IP_HEADER` unset (default):** FORGE takes the right-most valid entry of `X-Forwarded-For`, the one added by the proxy closest to the app, then `X-Real-IP`; Better Auth uses `X-Forwarded-For` only when it holds a single address. Make the proxy closest to the app append the real client address. If a CDN or another proxy sits in front of it, configure the closest proxy to pass on the real client address (for example from the CDN's client-IP header); otherwise visitors share rate limits.
- **`CLIENT_IP_HEADER=<header name>`:** FORGE and Better Auth read the address only from that header (it must hold one address) and ignore `X-Forwarded-For` and `X-Real-IP`, so a visitor cannot pick an address by sending them. A request without the header falls into one shared bucket. Use it only behind a platform that sets that header itself on every request, such as `do-connecting-ip` on DigitalOcean App Platform; anywhere else a visitor could send the header and choose any address. DEPLOY-TELOSFORGE.md §7 checks that the header arrives.

### What happens at startup

`src/instrumentation.ts` runs once per server process, before it serves requests:

1. `validateEnv()` checks every variable. With an invalid configuration the server does not start, and the log names the variables (never their values): `An error occurred while loading instrumentation hook: Invalid environment configuration: …`.
2. `ensureProductionMarkerAtStartup()` marks an unmarked database as `production` (permanently) and refuses to start against a database marked `development`. If the database cannot be reached, it logs `db.environment_marker_unavailable` and tries again at the next start.

### Health and headers

- `GET /api/health` answers 200 with `{ "status": "ok", "database": "up", "time": "…" }`, or 503 with `"status": "degraded"` and `"database": "down"` when MongoDB cannot be reached or does not answer a ping. Use it for uptime checks. It shows no configuration or version details.
- Every response carries the headers set in `next.config.ts`: `Strict-Transport-Security` (two years, `includeSubDomains`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` and a `Permissions-Policy`; `X-Powered-By` is off. Because of `includeSubDomains`, every subdomain you serve must use HTTPS.
- Pages carry a `Content-Security-Policy` in production builds (a real deployment, and local production builds such as the E2E suite; not `next dev`, whose Fast Refresh needs eval). The request proxy sets it (`src/proxy.ts`, built by `src/server/security/csp.ts` from the runtime configuration): `default-src 'self'`; scripts from the app (inline scripts allowed, which Next.js needs) and the Razorpay Checkout origin; frames from `https://api.razorpay.com` and `https://checkout.razorpay.com`; requests to the app, `https://api.razorpay.com` and `https://lumberjack.razorpay.com`; images from the app, `data:`, `blob:`, the `S3_PUBLIC_URL` origin and `https://*.razorpay.com`; inline styles; fonts from the app; no plugins (`object-src 'none'`); `base-uri 'self'`; `form-action 'self'`; `frame-ancestors 'none'`. API routes and static files carry none; files served through `/api/files` carry their own restrictive policy (`default-src 'none'`, sandboxed). Images load only from the app and the `S3_PUBLIC_URL` origin. `S3_PUBLIC_URL` is required in production and the server refuses to start without it; without it, public images would be redirected to signed storage URLs, which the policy blocks. Private files open by following a link, which the policy does not restrict. Before the first real purchase, open the real checkout once and check the browser console for CSP errors (section 7).

## 4. Hosting secrets and environment

Production values live only in the hosting platform's environment settings and secret store: never in a file in the repository, never in chat, never in a command anyone else can read. [ENVIRONMENT.md](ENVIRONMENT.md) describes every variable.

| Variable | Production value |
| --- | --- |
| `NODE_ENV` | do not add it: `next build` and the standalone server behind `pnpm start` set `production` themselves |
| `APP_URL` | Your https origin, for example `https://telosforge.in` |
| `MONGODB_URI` | **Secret.** The replica-set connection string (`mongodb+srv://…`) |
| `MONGODB_DB_NAME` | The database name, for example `forge`. Required unless `MONGODB_URI` names the database (`…/forge?…`); Atlas's default connection string (`…/?retryWrites=…`) names none |
| `BETTER_AUTH_SECRET` | **Secret.** At least 32 characters (`openssl rand -base64 48`). Keep it stable: changing it signs everyone out and makes stored payout details unreadable. |
| `CRON_SECRET` | **Secret.** At least 24 characters (`openssl rand -hex 32`) |
| `EMAIL_TRANSPORT` | `resend` or `smtp` |
| `RESEND_API_KEY`, or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE` | **Secret** keys and passwords for the chosen transport |
| `EMAIL_FROM` | A sender on your verified domain, for example `FORGE <no-reply@telosforge.in>`, which is also the default when it is unset (`FORGE <no-reply@<APP_URL host>>`) |
| `SUPPORT_EMAIL` | Your support mailbox |
| `STORAGE_DRIVER` | `s3` |
| `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | From the storage provider (the access keys are **secret**) |
| `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE` | Only for providers other than AWS |
| `S3_PUBLIC_URL` | Public base URL for public files, an https URL (required); set at build time too |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Unset until Razorpay issues live keys; then the live values (`rzp_live_…`; secret and webhook secret are **secret**). Never test keys. |
| `RAZORPAY_LIVE_CHECKOUT_ENABLED` | Unset (default `false`) until the merchant account is activated and the webhook is set up (section 7); then `true` |
| `RAZORPAY_TEST_MODE_IN_PRODUCTION` | unset; `true` only while trying the payment flow with the test keys before the live keys exist (anyone can then get a membership with a test payment). Remove it with the test keys when the live keys go in |
| `CLIENT_IP_HEADER` | `do-connecting-ip` on DigitalOcean App Platform; unset behind your own proxy (or a header that proxy overwrites on every request) and on Vercel ([client addresses](#client-addresses-and-rate-limits)) |
| `LOG_LEVEL` | `info` |
| **Never set** | `FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION`, `RAZORPAY_API_BASE_URL`, `RAZORPAY_CHECKOUT_URL`, `DEMO_SHOWCASE_PASSWORD` |

With `NODE_ENV=production` the server refuses to start with an http `APP_URL`, the outbox transport, local storage, a missing `CRON_SECRET`, a missing or http `S3_PUBLIC_URL`, a `MONGODB_URI` with an `@` in the user name or password that is not percent-encoded as `%40`, or with no host, or no database name (`MONGODB_DB_NAME` unset and none in the `MONGODB_URI` path).

The production MongoDB URI that currently sits in the gitignored `.env.prod` file on the development machine belongs in the hosting secret store. **(owner)** Move it there and delete the local file (DEPLOY-TELOSFORGE.md §2). Nobody working on the code opens that file.

## 5. Production database (operator only)

**(owner)** These commands touch the production database. They run only with the owner's explicit authorization, by the operator, from a trusted machine; never from an agent or an automated workflow.

The production database must be a replica set. Turn on the provider's backups before launch, and take a backup or snapshot right before the sample marketplace seed below ([DATABASE.md](DATABASE.md#8-backups-and-restore)).

Run the commands in a fresh clone that has no `.env.local`, with the production variables exported in the shell. The scripts read `.env.local` when it exists, and a variable missing from the shell would then come from development values.

```bash
pnpm install --frozen-lockfile
NODE_ENV=production pnpm db:init --allow-remote
NODE_ENV=production pnpm admin:bootstrap --email <owner email> --name "<full name>" --allow-remote
```

Then, in the same clone and shell, the sample marketplace (section 11): a dry run, the seed, and a read-only check. `<db>` names the production database (`MONGODB_DB_NAME`, or the database in `MONGODB_URI`); `<super admin email>` is the account `admin:bootstrap` created. DEPLOY-TELOSFORGE.md §6 shows what each command prints and what to do when one refuses.

```bash
NODE_ENV=production pnpm marketplace:seed-production --allow-remote --confirm-database <db> --actor <super admin email>
NODE_ENV=production pnpm marketplace:seed-production --allow-remote --confirm-database <db> --yes --actor <super admin email>
NODE_ENV=production pnpm marketplace:seed-production --allow-remote --confirm-database <db> --verify-only
```

- **The guard.** For a non-local database, `db:init`, `admin:bootstrap`, `maintenance:run` and `marketplace:seed-production` need both `--allow-remote` and `NODE_ENV=production`; otherwise they stop with exit code 2 before connecting. Every script prints its target first, without credentials. The seed then checks the connected database itself: `--confirm-database` must name it, and a production process seeds only a database marked `production` (anything else exits with code 2). The demo commands refuse a non-local database whatever flags are given.
- **`db:init` on the production database** marks it `production` permanently (from then on, every development tool refuses it), creates every missing index and never drops one (extra indexes are logged and kept), inserts missing categories and skills, creates the settings document if there is none, and removes the retired free and premium plan limits from it. It never deletes documents. Production servers do not build indexes themselves, so run it before go-live and again after any release that adds indexes.
- **`admin:bootstrap`** creates the first Super Admin, a verified email-and-password account, and records it in the audit log. It asks for the password twice in a hidden prompt (10 to 128 characters). Without a terminal it reads `ADMIN_BOOTSTRAP_PASSWORD`. It refuses when a Super Admin already exists unless `--force-additional` is given.
- A production server also marks an unmarked database `production` the first time it starts (section 3), but it creates neither the indexes nor the categories and skills. Run `db:init` first.
- **`marketplace:seed-production`** inserts the labelled sample records once and is then done: a rerun after a complete seed writes nothing, and a rerun after a failed or interrupted one resumes it, inserting only what is missing. It never changes or deletes a real record and never writes the settings. Among other checks, it refuses to start while an index is missing, while "Show demo data" or "Showcase sign-ins" is on, while other demo data exists, or when `--actor` does not name an active Super Admin. Exit codes: 0 seeded or already seeded, a dry run that printed its plan, or `--verify-only` passed; 1 a check refused it, another run is writing, the run failed, or `--verify-only` found a failed check; 2 wrong usage or a refused target. Run it before the first deploy, while nobody can sign up; on a database that is already live, switch "New sign-ups open" off for the run (DEPLOY-TELOSFORGE.md §6).

## 6. First sign-in and platform settings

**(owner)** Sign in at `/login` as the Super Admin, then in **Admin → Settings**:

- Fill in the legal business name, registered address, GSTIN (if registered), support email and support phone. The "Website verification readiness" checklist there lists what is still missing, and the public policy and contact pages show only what has been entered.
- **"Show demo data"** starts off: `db:init` marks the database production before it creates the settings, so they start with the switch off (a development database starts with it on), and the seed refuses to start while it is on. Switch it on once the sample marketplace is seeded and has passed its checks (DEPLOY-TELOSFORGE.md §7 step 9). On a production database the server refuses to switch it on until the seed's batch is complete and at least 60 seconds have passed since it finished (section 11).
- Leave **"Showcase sign-ins"** off (the default): production has no sample sign-in accounts.
- Check prices, member limits and billing details.

To add staff, a Super Admin changes the role of an existing account on its page in **Admin → Users**. Membership checkout stays closed until section 7 is done; meanwhile a Super Admin can grant complimentary months from a user's page in Admin → Users (audited, never counted as revenue).

## 7. Razorpay live mode

**Payment position (owner decision, 2026-12-14):** production takes payments in Razorpay live mode, with the keys only in the hosting platform's environment variables. The owner has no live keys yet. New checkouts stay closed until `RAZORPAY_LIVE_CHECKOUT_ENABLED=true`, set after the merchant account is activated and the webhook is set up. Test keys are not part of a deployment: the local Razorpay simulator and its fixture `rzp_test_` keys exist only for the automated tests. **Update (owner decision, 2026-12-18):** until the live keys exist, you may run this deployment in Razorpay test mode to try the payment flow: set the test keys, the webhook secret and `RAZORPAY_TEST_MODE_IN_PRODUCTION=true`. Anyone can then get a membership with a test payment (no money moves); remove the switch and the test keys when the live keys go in.

[RAZORPAY.md](RAZORPAY.md) explains the integration (states, fulfilment, webhooks, refunds, reconciliation), and DEPLOY-TELOSFORGE.md §8 has the step list for telosforge.in. In short, **(owner)**:

1. With the site live and the settings in section 6 filled in, apply for Razorpay's website verification. Until approval, account activation and live keys, checkout stays closed and the site says so plainly.
2. Once live keys are issued, create the **Live Mode** webhook in the Razorpay Dashboard (Account & Settings → Webhooks):
   - URL: `<APP_URL>/api/webhooks/razorpay` (Admin → Payments shows the exact URL);
   - secret: a long random value, stored as `RAZORPAY_WEBHOOK_SECRET`;
   - events: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`.
3. Enable automatic capture of payments in the Dashboard.
4. Set `RAZORPAY_KEY_ID` (`rzp_live_…`), `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` as hosting secrets and redeploy. The "Payment configuration" panel in Admin → Payments shows "Checkout is not open yet".
5. Set `RAZORPAY_LIVE_CHECKOUT_ENABLED=true` and redeploy. The panel shows "Checkout is open".
6. Before the first real purchase, open the real checkout once with the browser's developer console open: Razorpay's window must open and the console must show no Content-Security-Policy errors. Close it without paying. On a CSP error, close checkout again (step 5 undone) until the policy is fixed.
7. Make one small real membership purchase yourself, confirm that the membership activates, the receipt and invoice arrive and the webhook shows as received, then refund it from Admin → Payments and confirm that access ends.

Notes:

- Live keys work only in a real production deployment; every other process ignores them.
- `NODE_ENV=production pnpm razorpay:check`, run like the commands in section 5 (the production variables exported), prints the panel's configuration report without any network call. Without `NODE_ENV=production` it reports the state of a development process instead, where live keys show as `live-keys-ignored`.
- Test and live never mix. With live keys, memberships paid with test keys stop granting access.
- To stop taking payments at any time, unset `RAZORPAY_LIVE_CHECKOUT_ENABLED` and redeploy. Checkout closes; existing memberships, payment verification and webhooks keep working.
- Never set `RAZORPAY_API_BASE_URL` or `RAZORPAY_CHECKOUT_URL` in production: they exist only for the local test simulator, and the server refuses them.

## 8. Maintenance cron

Call the maintenance endpoint every hour:

```text
GET or POST <APP_URL>/api/cron/maintenance
Authorization: Bearer <CRON_SECRET>
```

Each run expires memberships whose period has ended, sends one renewal reminder in the last 3 days of a period (not for cancelled memberships), reconciles unfinished Razorpay checkouts with Razorpay (so a payment whose webhook never arrived is still settled, [RAZORPAY.md](RAZORPAY.md) §17), marks checkouts left `CREATED` for more than 24 hours as failed, marks job invitations past their expiry as expired, and retries queued emails that were never delivered. Every job is idempotent, and one failing job does not stop the others.

| Response | Meaning |
| --- | --- |
| 200 | All jobs ran; the body has the counts. |
| 401 | Missing or wrong token. |
| 503 | `CRON_SECRET` is not set on the server. |
| 500 | A job failed; the body names it, and the server log has the error. |

Ways to schedule it:

- **Your own server:** a cron entry that keeps the token out of the command line, with the header in a file only the cron user can read (`chmod 600`):

  ```bash
  # /etc/forge/cron-auth-header contains one line: Authorization: Bearer <CRON_SECRET>
  0 * * * * curl -fsS --max-time 120 -H @/etc/forge/cron-auth-header https://<your domain>/api/cron/maintenance > /dev/null
  ```

- **DigitalOcean App Platform:** nothing in this repository schedules the call. Use a scheduler that can send the header every hour: check in the DigitalOcean control panel whether your plan offers a scheduled job for it, or use an external cron service that stores the token as a secret ([DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §3 Option A).
- **Vercel:** a `crons` entry in `vercel.json` on a plan that allows hourly schedules (section 3, option C).
- **By hand (owner):** `NODE_ENV=production pnpm maintenance:run --allow-remote` from the operator's trusted environment (section 5). It prints the counts and exits with 1 when a job failed.

Expiry is also applied when a membership is read, so a late cron run never grants extra access; reminders and checkout clean-up, however, wait for it.

## 9. File storage

Production uses `STORAGE_DRIVER=s3` with any S3-compatible provider.

- **Keys.** The app names objects `public/<purpose>/<yyyy>/<mm>/<32 hex>.<ext>` or `private/<purpose>/…`. Avatars, company logos and portfolio images are public; job, proposal and message attachments, deliverables and dispute evidence are private.
- **Public files** are served from `S3_PUBLIC_URL` followed by the key, so that URL (the bucket's public endpoint or a CDN) must serve objects under `public/`. Keep everything under `private/` unreadable to the public.
- **Private files** are never public. After an access check, `/api/files/…` redirects to a presigned URL valid for 5 minutes.
- **Uploads** pass through the app (`POST /api/uploads`), which checks the size and the real file type before storing the object, so the bucket needs no browser CORS rules. Limits: 2 MB for avatars and logos, 5 MB for portfolio images, 10 MB for documents.
- **Access:** FORGE uploads objects without an ACL. Grant public reads for the `public/` prefix (bucket policy, CDN or the provider's setting) and nothing else.
- **AWS S3:** set `S3_REGION` to the bucket's region (the default `auto` suits R2). **DigitalOcean Spaces, R2 or MinIO:** set `S3_ENDPOINT` (and for Spaces `S3_REGION`, its region); path-style addressing is then the default (`S3_FORCE_PATH_STYLE` overrides it).
- Back up the bucket (versioning or the provider's backups) along with the database: `files` records point at its objects.

## 10. Email

- **Resend:** `EMAIL_TRANSPORT=resend` and `RESEND_API_KEY`. **SMTP:** `EMAIL_TRANSPORT=smtp`, `SMTP_HOST`, `SMTP_PORT`, and `SMTP_USER` with `SMTP_PASSWORD` when the server needs a login; `SMTP_SECURE` defaults to `true` on port 465.
- `EMAIL_FROM` must use a domain verified with the provider. Publish the provider's SPF and DKIM records, and a DMARC record.
- Every attempt is recorded in `emailOutbox`. In production the body is removed once the attempt finishes. Addresses on `.invalid` domains (all demo accounts) are skipped. Queued emails that were never delivered are retried by the maintenance run.
- `/dev/outbox` (the development email viewer) answers 404 in production.
- Verification and password-reset emails link to `APP_URL`, so check one arrives with the right domain before launch.

## 11. Demo mode and demo data

- **Production launches with a sample marketplace** (owner decision 2026-12-15, ARCHITECTURE.md §17 and §28): labelled sample freelancers, clients, jobs and the activity between them, inserted once by `pnpm marketplace:seed-production` (section 5). The operator runs it from a trusted machine after the owner's explicit authorization; agents and automated workflows never run it against production. It only inserts: it never changes or deletes a real record, and it creates no sample sign-in accounts, memberships, payment records or notifications. [DEMO-DATA.md](DEMO-DATA.md#production-sample-marketplace) describes the records; its guard is in [DATABASE.md](DATABASE.md#the-production-sample-seed).
- **The demo tools stay local.** The `demo:*` commands refuse any non-local database whatever flags are given, and seeding, generating and resetting refuse a real production server, a non-local database and a database marked `production`. There is no override. On a production deployment, Admin → Demo data says "Demo data tools are disabled on this database: the server is running in production mode", shows the sample marketplace's batch read-only, and offers only the read-only checks.
- **"Show demo data" shows the samples.** It is off after `db:init`. On a production database the server switches it on only once the seed's batch is complete and at least 60 seconds after it finished: each server remembers for up to a minute whether the database holds sample data, and the sample notices must show with the first sample. Earlier attempts are refused with "Show demo data stays off on this production database until the sample marketplace is seeded: …" or "The sample marketplace finished seeding less than a minute ago. …". While it is on, every sample carries a "Sample" label, every page shows a sample notice linking to `/about#sample-content`, genuine listings come before samples in every sort, and members can browse samples but never apply to, hire, message, invite, save, review or pay them.
- **"Showcase sign-ins" stays off.** Production has no sample sign-in accounts, and the seed refuses to start on a production database while the setting is on.
- **Rollback is the switch.** Turning "Show demo data" off hides every sample and every sample notice at once. No command removes the samples from production; staff can retire them one at a time ([DEMO-DATA.md](DEMO-DATA.md#retiring-samples)).

## 12. Go-live checklist

- [ ] Host set up with Node.js 22.12+ and pnpm 10; `pnpm build` succeeds there; run command `pnpm start`; health check `/api/health`
- [ ] Every variable in section 4 set as a production secret or variable (on App Platform: app-level, scope "Run and build time", secrets encrypted; `S3_PUBLIC_URL` present at build time); none of the "never set" variables present
- [ ] Client addresses: `CLIENT_IP_HEADER` set only behind a platform that sets that header on every request, and no "could not determine a client IP" line in the logs after a request to `/api/auth/get-session`
- [ ] HTTPS on the domain; http and alternative host names redirect to the `APP_URL` origin
- [ ] Your own server: the reverse proxy forwards `X-Forwarded-For`, `X-Forwarded-Proto` and `Host`, allows 12 MB bodies, and passes them through unchanged (App Platform: the upload check below covers its limits; Vercel: the 4.5 MB upload limit is accepted)
- [ ] Production database is a replica set, with backups on
- [ ] **(owner)** `NODE_ENV=production pnpm db:init --allow-remote` done (database marked production, indexes including Better Auth's, taxonomy, settings)
- [ ] **(owner)** First Super Admin created with `admin:bootstrap`
- [ ] **(owner)** Backup or snapshot taken, then the sample marketplace seeded with `pnpm marketplace:seed-production` before the first deploy (section 5): the seed exited with 0 and `--verify-only` printed "All checks passed."
- [ ] `/api/health` answers 200 with `"database": "up"`
- [ ] Admin → Settings: business and support details filled in; "Showcase sign-ins" off
- [ ] "Show demo data" switched on at least 60 seconds after the seed finished; the sample notice, the "Sample" labels and `/about#sample-content` show (DEPLOY-TELOSFORGE.md §7 step 9)
- [ ] Sign-up with a real mailbox: the verification email arrives from your domain and links to `APP_URL`
- [ ] Uploads work, including one document of about 9.5 MB right after the first deploy (the limit is 10 MB); public images load from `S3_PUBLIC_URL`; private files open only for their owner
- [ ] Maintenance cron calling `/api/cron/maintenance` hourly with the bearer token (a 200 response in its log)
- [ ] `/robots.txt` and `/sitemap.xml` list only public pages on the right domain
- [ ] Policy pages reviewed by the owner's legal adviser before their draft notices are removed
- [ ] **(owner)** Razorpay: verification approved and account activated, Live Mode webhook and automatic capture set, live keys added ("Checkout is not open yet"), `RAZORPAY_LIVE_CHECKOUT_ENABLED=true` ("Checkout is open"), the real checkout opened once with no Content-Security-Policy errors in the browser console, one real purchase and refund verified
- [ ] **(owner)** `.env.prod` moved into the secret store and deleted from the development machine

## 13. Releasing an update

1. Run the checks locally: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e` ([TESTING.md](TESTING.md)).
2. If the release adds or changes indexes, categories or settings defaults, the operator runs `NODE_ENV=production pnpm db:init --allow-remote` **before** deploying the new code (it only adds what is missing). The sample marketplace seed is not part of a release: it runs once (section 5), and once its batch is complete a rerun writes nothing.
3. Build and deploy, keeping the previous build available.
4. Check `/api/health` and the "Payment configuration" panel in Admin → Payments.

## 14. Rollback

- **Application:** redeploy the previous build (on App Platform, redeploy the previous deployment; check in the DigitalOcean control panel where the deployment history is; on Vercel, promote the previous deployment; on your own server, switch the service back to the previous release folder and restart it).
- **Database:** `db:init` only adds indexes and missing data on a production database, so an older build runs against it unchanged. Restore from a backup only when data is damaged ([DATABASE.md](DATABASE.md#8-backups-and-restore)).
- **Payments:** unset `RAZORPAY_LIVE_CHECKOUT_ENABLED` and redeploy to close checkout at once; existing memberships, payment verification and webhooks keep working.
- **Samples:** switch "Show demo data" off in Admin → Settings to hide every sample at once (section 11). No command deletes samples from production; restoring a backup from before the seed would remove them, but it also undoes every real change made since.
- **What is not a rollback:** changing `BETTER_AUTH_SECRET` (it signs everyone out and makes stored payout details unreadable), and removing the database's `production` marker (it is permanent by design).
