# Deploying FORGE

How to run FORGE in production on a Node.js server, on DigitalOcean App Platform or on Vercel: the build, the start command, hosting secrets, the production database, the first Super Admin, Razorpay live mode, the maintenance cron, storage, email, demo mode, a go-live checklist and rollback.

[DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) is the step-by-step checklist for the first deployment at https://telosforge.in (DNS, provider accounts and the owner's manual actions). This page explains the parts that apply to any deployment. The binding rules are in [ARCHITECTURE.md](ARCHITECTURE.md) §21 (payments), §27 (production data safety) and §28 (telosforge.in).

**Status:** FORGE has not been deployed. Nothing is deployed and the production database is not touched until the owner authorizes it. Steps marked **(owner)** are manual actions for the owner or the operator they appoint; no coding agent or automated workflow performs them.

## 1. What production needs

| Part | Requirement |
| --- | --- |
| Application host | Node.js 22.12 or newer: a server running the standalone build behind an HTTPS reverse proxy, or a managed host such as DigitalOcean App Platform or Vercel. |
| Database | A MongoDB replica set, for example MongoDB Atlas. FORGE needs transactions. |
| File storage | An S3-compatible bucket (AWS S3, Cloudflare R2, MinIO). Local storage is refused in production. |
| Email | Resend, or any SMTP service, with a verified sending domain. The development outbox is refused in production. |
| Payments | Your Razorpay merchant account. Live keys come after Razorpay verifies the website; until then checkout stays closed. |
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

### Option A: a Node.js server

1. Build with `pnpm build` (section 2). It already copies the static files into the standalone folder.

2. Start it with every production variable in its environment (from the host's secret store, or a systemd `EnvironmentFile` readable only by the service user):

   ```bash
   pnpm start -p 3000 -H 127.0.0.1
   ```

   `pnpm start` runs `.next/standalone/server.js` through `scripts/start.mjs`. It takes `next start`'s `-p`/`--port` and `-H`/`--hostname` flags (the port otherwise comes from `PORT`, then 3000; without `-H` it listens on `0.0.0.0`) and loads env files the way `next start` does, with variables already set in the environment taking precedence. `PORT=3000 HOSTNAME=127.0.0.1 node .next/standalone/server.js` is equivalent once the build is complete. Run it under systemd or PM2 as a non-root user, so it restarts after a crash or reboot. Plain `next start` also serves the build but warns that it does not work with standalone output; only the E2E suite runs it that way.

3. Put a reverse proxy (Caddy or Nginx) in front:
   - HTTPS for your domain, and permanent redirects from http and from any alternative host name (such as `www`) to the one origin in `APP_URL`;
   - forward `Host`, `X-Forwarded-Proto` and `X-Forwarded-For`;
   - allow request bodies of at least 12 MB (uploads are up to 10 MB);
   - pass request bodies through unchanged: Razorpay webhooks are verified against the exact raw bytes.

   FORGE takes the client address for rate limits and audit records from the right-most entry of `X-Forwarded-For`, the one added by the proxy closest to the app. Make that proxy append the real client address. If a CDN or another proxy sits in front of it, configure the closest proxy to pass on the real client address (for example from the CDN's client-IP header); otherwise visitors share rate limits.

### Option B: Vercel

- Install command `pnpm install --frozen-lockfile`, build command `pnpm build`, Node.js 22.
- Add every production variable under Project Settings → Environment Variables (Production), including `S3_PUBLIC_URL`, which the build needs.
- Uploads: Vercel Functions accept request bodies of at most 4.5 MB (Vercel's documented limit), while FORGE accepts uploads of up to 5 MB (portfolio images) and 10 MB (documents) through `POST /api/uploads`. On Vercel, uploads above 4.5 MB fail. A Node.js server behind your own proxy (option A) has no such limit.
- Cron: Vercel Cron Jobs are declared in a `vercel.json` file (`crons`), which this repository does not include. Add one for `/api/cron/maintenance` with an hourly schedule (`0 * * * *`), or use an external scheduler (section 8). Vercel sends `Authorization: Bearer <CRON_SECRET>` with cron requests when `CRON_SECRET` is set. Check that your plan allows an hourly schedule.
- Database network access: Vercel uses changing outbound addresses, so MongoDB Atlas needs either a wide network allow-list with a strong database password or Atlas's private networking options.

### Option C: DigitalOcean App Platform

The host chosen for telosforge.in. [DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §3 has the steps; in short:

- A Web Service component with the Node.js buildpack (pnpm comes from `packageManager`): build command `pnpm build`, run command `pnpm start` without `-p` (App Platform passes the port in `PORT`), health check path `/api/health`.
- Every production variable as an app-level variable for run and build time, with the secrets encrypted (`S3_PUBLIC_URL` and `APP_URL` are also needed at build time).
- DigitalOcean Spaces works as the S3 provider (section 9). App Platform does not call the maintenance endpoint by itself: schedule it (section 8).
- Database network access: App Platform's outbound addresses change unless you add a dedicated egress IP, so allow that IP in MongoDB Atlas, or allow all addresses with a strong database password.

### What happens at startup

`src/instrumentation.ts` runs once per server process, before it serves requests:

1. `validateEnv()` checks every variable. With an invalid configuration the server does not start, and the log names the variables (never their values): `An error occurred while loading instrumentation hook: Invalid environment configuration: …`.
2. `ensureProductionMarkerAtStartup()` marks an unmarked database as `production` (permanently) and refuses to start against a database marked `development`. If the database cannot be reached, it logs `db.environment_marker_unavailable` and tries again at the next start.

### Health and headers

- `GET /api/health` answers 200 with `{ "status": "ok", "database": "up", "time": "…" }`, or 503 with `"status": "degraded"` and `"database": "down"` when MongoDB cannot be reached or does not answer a ping. Use it for uptime checks. It shows no configuration or version details.
- Every response carries the headers set in `next.config.ts`: `Strict-Transport-Security` (two years, `includeSubDomains`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` and a `Permissions-Policy`; `X-Powered-By` is off. Because of `includeSubDomains`, every subdomain you serve must use HTTPS. Pages carry no Content-Security-Policy header yet; ARCHITECTURE.md §28 calls for one in real production. Files served through `/api/files` carry their own restrictive policy (`default-src 'none'`, sandboxed).

## 4. Hosting secrets and environment

Production values live only in the hosting platform's environment settings and secret store: never in a file in the repository, never in chat, never in a command anyone else can read. [ENVIRONMENT.md](ENVIRONMENT.md) describes every variable.

| Variable | Production value |
| --- | --- |
| `NODE_ENV` | `production` (set by the host) |
| `APP_URL` | Your https origin, for example `https://telosforge.in` |
| `MONGODB_URI` | **Secret.** The replica-set connection string (`mongodb+srv://…`) |
| `MONGODB_DB_NAME` | The database name, for example `forge` |
| `BETTER_AUTH_SECRET` | **Secret.** At least 32 characters (`openssl rand -base64 48`). Keep it stable: changing it signs everyone out and makes stored payout details unreadable. |
| `CRON_SECRET` | **Secret.** At least 24 characters (`openssl rand -hex 32`) |
| `EMAIL_TRANSPORT` | `resend` or `smtp` |
| `RESEND_API_KEY`, or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE` | **Secret** keys and passwords for the chosen transport |
| `EMAIL_FROM` | A sender on your verified domain, for example `FORGE <no-reply@telosforge.in>` |
| `SUPPORT_EMAIL` | Your support mailbox |
| `STORAGE_DRIVER` | `s3` |
| `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | From the storage provider (the access keys are **secret**) |
| `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE` | Only for providers other than AWS |
| `S3_PUBLIC_URL` | Public base URL for public files; set at build time too |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Unset until Razorpay issues live keys; then the live values (secret and webhook secret are **secret**) |
| `RAZORPAY_LIVE_CHECKOUT_ENABLED` | Unset (`false`) until the go-live checks in section 7; then `true` |
| `LOG_LEVEL` | `info` |
| **Never set** | `FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION`, `RAZORPAY_API_BASE_URL`, `RAZORPAY_CHECKOUT_URL`, `DEMO_SHOWCASE_PASSWORD` |

With `NODE_ENV=production` the server refuses to start with an http `APP_URL`, the outbox transport, local storage or a missing `CRON_SECRET`.

The production MongoDB URI that currently sits in the gitignored `.env.prod` file on the development machine belongs in the hosting secret store. **(owner)** Move it there and delete the local file (DEPLOY-TELOSFORGE.md §2). Nobody working on the code opens that file.

## 5. Production database (operator only)

**(owner)** These commands touch the production database. They run only with the owner's explicit authorization, by the operator, from a trusted machine; never from an agent or an automated workflow.

The production database must be a replica set. Turn on the provider's backups before launch ([DATABASE.md](DATABASE.md#8-backups-and-restore)).

Run the commands in a fresh clone that has no `.env.local`, with the production variables exported in the shell. The scripts read `.env.local` when it exists, and a variable missing from the shell would then come from development values.

```bash
pnpm install --frozen-lockfile
NODE_ENV=production pnpm db:init --allow-remote
NODE_ENV=production pnpm admin:bootstrap --email <owner email> --name "<full name>" --allow-remote
```

- **The guard.** For a non-local database, `db:init`, `admin:bootstrap` and `maintenance:run` need both `--allow-remote` and `NODE_ENV=production`; otherwise they stop with exit code 2 before connecting. Every script prints its target first, without credentials. The demo commands refuse a non-local database whatever flags are given.
- **`db:init` on the production database** marks it `production` permanently (from then on, every development tool refuses it), creates every missing index and never drops one (extra indexes are logged and kept), inserts missing categories and skills, creates the settings document if there is none, and removes the retired free and premium plan limits from it. It never deletes documents. Production servers do not build indexes themselves, so run it before go-live and again after any release that adds indexes.
- **`admin:bootstrap`** creates the first Super Admin, a verified email-and-password account, and records it in the audit log. It asks for the password twice in a hidden prompt (10 to 128 characters). Without a terminal it reads `ADMIN_BOOTSTRAP_PASSWORD`. It refuses when a Super Admin already exists unless `--force-additional` is given.
- A production server also marks an unmarked database `production` the first time it starts (section 3), but it creates neither the indexes nor the categories and skills. Run `db:init` first.

## 6. First sign-in and platform settings

**(owner)** Sign in at `/login` as the Super Admin, then in **Admin → Settings**:

- Fill in the legal business name, registered address, GSTIN (if registered), support email and support phone. The "Website verification readiness" checklist there lists what is still missing, and the public policy and contact pages show only what has been entered.
- Switch **"Show demo data" off**. It is on by default in every new database. A production database never holds demo data, and while the switch is on every page shows the simulated-marketplace banner, and the pricing, membership and about pages say the marketplace includes sample listings.
- Leave **"Showcase sign-ins"** off (the default).
- Check prices, member limits and billing details.

To add staff, a Super Admin changes the role of an existing account on its page in **Admin → Users**. Membership checkout stays closed until section 7 is done; meanwhile a Super Admin can grant complimentary months from a user's page in Admin → Users (audited, never counted as revenue).

## 7. Razorpay live mode

[RAZORPAY.md](RAZORPAY.md) explains the integration (states, fulfilment, webhooks, refunds, reconciliation), and DEPLOY-TELOSFORGE.md §8 has the step list for telosforge.in. In short, **(owner)**:

1. With the site live and the settings in section 6 filled in, apply for Razorpay's website verification. Until approval and live keys, checkout stays closed and the site says so plainly.
2. Once live keys are issued, create the **Live Mode** webhook in the Razorpay Dashboard (Account & Settings → Webhooks):
   - URL: `<APP_URL>/api/webhooks/razorpay` (Admin → Payments shows the exact URL);
   - secret: a long random value, stored as `RAZORPAY_WEBHOOK_SECRET`;
   - events: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`.
3. Enable automatic capture of payments in the Dashboard.
4. Set `RAZORPAY_KEY_ID` (`rzp_live_…`), `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` as hosting secrets and redeploy. The "Payment configuration" panel in Admin → Payments shows "Checkout is not open yet".
5. Set `RAZORPAY_LIVE_CHECKOUT_ENABLED=true` and redeploy. The panel shows "Checkout is open".
6. Make one small real membership purchase yourself, confirm that the membership activates, the receipt and invoice arrive and the webhook shows as received, then refund it from Admin → Payments and confirm that access ends.

Notes:

- Live keys work only in a real production deployment; every other process ignores them.
- Test and live never mix. With live keys, memberships paid with test keys stop granting access.
- To stop taking payments at any time, unset `RAZORPAY_LIVE_CHECKOUT_ENABLED` and redeploy. Checkout closes; existing memberships, payment verification and webhooks keep working.
- Never set `RAZORPAY_API_BASE_URL` or `RAZORPAY_CHECKOUT_URL` in production: they exist only for the local test simulator, and the server refuses them.

## 8. Maintenance cron

Call the maintenance endpoint every hour:

```text
GET or POST <APP_URL>/api/cron/maintenance
Authorization: Bearer <CRON_SECRET>
```

Each run expires memberships whose period has ended, sends one renewal reminder in the last 3 days of a period (not for cancelled memberships), marks checkouts left `CREATED` for more than 24 hours as failed, and retries queued emails that were never delivered. Every job is idempotent, and one failing job does not stop the others.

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

- **Vercel:** a `crons` entry in `vercel.json` (section 3).
- **DigitalOcean App Platform:** an App Platform scheduled job if your plan offers one, a DigitalOcean Function with a scheduled trigger, or an external cron service ([DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §3).
- **By hand (owner):** `NODE_ENV=production pnpm maintenance:run --allow-remote` from the operator's trusted environment (section 5). It prints the counts and exits with 1 when a job failed.

Expiry is also applied when a membership is read, so a late cron run never grants extra access; reminders and checkout clean-up, however, wait for it.

## 9. File storage

Production uses `STORAGE_DRIVER=s3` with any S3-compatible provider.

- **Keys.** The app names objects `public/<purpose>/<yyyy>/<mm>/<32 hex>.<ext>` or `private/<purpose>/…`. Avatars, company logos and portfolio images are public; job, proposal and message attachments, deliverables and dispute evidence are private.
- **Public files** are served from `S3_PUBLIC_URL` followed by the key, so that URL (the bucket's public endpoint or a CDN) must serve objects under `public/`. Keep everything under `private/` unreadable to the public.
- **Private files** are never public. After an access check, `/api/files/…` redirects to a presigned URL valid for 5 minutes.
- **Uploads** pass through the app (`POST /api/uploads`), which checks the size and the real file type before storing the object, so the bucket needs no browser CORS rules. Limits: 2 MB for avatars and logos, 5 MB for portfolio images, 10 MB for documents.
- **AWS S3:** set `S3_REGION` to the bucket's region (the default `auto` suits R2). **R2 or MinIO:** set `S3_ENDPOINT`; path-style addressing is then the default (`S3_FORCE_PATH_STYLE` overrides it).
- Back up the bucket (versioning or the provider's backups) along with the database: `files` records point at its objects.

## 10. Email

- **Resend:** `EMAIL_TRANSPORT=resend` and `RESEND_API_KEY`. **SMTP:** `EMAIL_TRANSPORT=smtp`, `SMTP_HOST`, `SMTP_PORT`, and `SMTP_USER` with `SMTP_PASSWORD` when the server needs a login; `SMTP_SECURE` defaults to `true` on port 465.
- `EMAIL_FROM` must use a domain verified with the provider. Publish the provider's SPF and DKIM records, and a DMARC record.
- Every attempt is recorded in `emailOutbox`. In production the body is removed once the attempt finishes. Addresses on `.invalid` domains (all demo accounts) are skipped. Queued emails that were never delivered are retried by the maintenance run.
- `/dev/outbox` (the development email viewer) answers 404 in production.
- Verification and password-reset emails link to `APP_URL`, so check one arrives with the right domain before launch.

## 11. Demo mode and demo data

- **Demo data is never seeded into the production database.** The demo commands refuse any non-local database whatever flags are given, and seeding, generating and resetting refuse a real production server, a non-local database and a database marked `production`. There is no override. On a production deployment, Admin → Demo data says "Demo data tools are disabled on this database" and offers only the read-only checks.
- **Turn "Show demo data" off** in production (section 6). The setting defaults to on, and while it is on the site describes a simulated marketplace that a production database does not have.
- **A populated demo is a separate deployment with its own database.** It is not covered by this guide: the demo tools write only to a local database marked `development`, and a real production server refuses to start against such a database. Running a public demo therefore needs an owner decision on how it is hosted. Never point a demo at the production database, and never copy production data into one.

## 12. Go-live checklist

- [ ] Host set up with Node.js 22.12+; `pnpm build` succeeds there
- [ ] Every variable in section 4 set as a production secret or variable (`S3_PUBLIC_URL` also at build time); none of the "never set" variables present
- [ ] HTTPS on the domain; http and alternative host names redirect to the `APP_URL` origin
- [ ] Reverse proxy forwards `X-Forwarded-For`, `X-Forwarded-Proto` and `Host`, allows 12 MB bodies, and passes them through unchanged (or, on Vercel, the 4.5 MB upload limit is accepted)
- [ ] Production database is a replica set, with backups on
- [ ] **(owner)** `NODE_ENV=production pnpm db:init --allow-remote` done (database marked production, indexes, taxonomy, settings)
- [ ] **(owner)** First Super Admin created with `admin:bootstrap`
- [ ] `/api/health` answers 200 with `"database": "up"`
- [ ] Admin → Settings: business and support details filled in; "Show demo data" off; "Showcase sign-ins" off
- [ ] Sign-up with a real mailbox: the verification email arrives from your domain and links to `APP_URL`
- [ ] Uploads work; public images load from `S3_PUBLIC_URL`; private files open only for their owner
- [ ] Maintenance cron calling `/api/cron/maintenance` hourly with the bearer token (a 200 response in its log)
- [ ] `/robots.txt` and `/sitemap.xml` list only public pages on the right domain
- [ ] Policy pages reviewed by the owner's legal adviser before their draft notices are removed
- [ ] **(owner)** Razorpay: verification approved, Live Mode webhook and automatic capture set, live keys added ("Checkout is not open yet"), `RAZORPAY_LIVE_CHECKOUT_ENABLED=true` ("Checkout is open"), one real purchase and refund verified
- [ ] **(owner)** `.env.prod` moved into the secret store and deleted from the development machine

## 13. Releasing an update

1. Run the checks locally: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e` ([TESTING.md](TESTING.md)).
2. If the release adds or changes indexes, categories or settings defaults, the operator runs `NODE_ENV=production pnpm db:init --allow-remote` **before** deploying the new code (it only adds what is missing).
3. Build and deploy, keeping the previous build available.
4. Check `/api/health` and the "Payment configuration" panel in Admin → Payments.

## 14. Rollback

- **Application:** redeploy the previous build (on App Platform, redeploy the previous deployment from its activity list; on Vercel, promote the previous deployment; on your own server, switch the service back to the previous release folder and restart it).
- **Database:** `db:init` only adds indexes and missing data on a production database, so an older build runs against it unchanged. Restore from a backup only when data is damaged ([DATABASE.md](DATABASE.md#8-backups-and-restore)).
- **Payments:** unset `RAZORPAY_LIVE_CHECKOUT_ENABLED` and redeploy to close checkout at once; existing memberships, payment verification and webhooks keep working.
- **What is not a rollback:** changing `BETTER_AUTH_SECRET` (it signs everyone out and makes stored payout details unreadable), and removing the database's `production` marker (it is permanent by design).
