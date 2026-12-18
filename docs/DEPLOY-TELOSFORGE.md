# Deploying FORGE to telosforge.in

This is the step-by-step checklist for the first production deployment of FORGE at **https://telosforge.in**. Every step that touches DNS, the hosting account, the production database or Razorpay is a **manual action by the owner** (marked **[you]**). Nothing is deployed and the production database is not touched until you authorize it.

**Status (2026-12-17):** the DigitalOcean app exists (`forge-c4k6t.ondigitalocean.app`) and `telosforge.in` and `www` already point to it. Its deploy of 2026-12-16 answered every request with HTTP 500, because the server refused the environment at start (`EMAIL_TRANSPORT` must be resend or smtp, `STORAGE_DRIVER` must be s3, `CRON_SECRET` required). The next release removes the email and S3 requirements (below); `CRON_SECRET` stays required, so add it (§2, §4) before that release deploys.

Related documents: [DEPLOYMENT.md](DEPLOYMENT.md) (the general deployment reference: build, startup checks, headers, cron, storage, email; where the two differ, this runbook wins and DEPLOYMENT.md needs fixing); `docs/ARCHITECTURE.md` §17 (demo and sample data), §21 (payments), §27 (production data safety), §28 (this deployment); [DEMO-DATA.md](DEMO-DATA.md) (the sample marketplace); [RAZORPAY.md](RAZORPAY.md); [ENVIRONMENT.md](ENVIRONMENT.md).

**Payment position (owner decision, 2026-12-14):** production takes payments in Razorpay **live mode**, and the keys live only in the hosting platform's environment variables. You have no live keys yet. New checkouts stay closed until `RAZORPAY_LIVE_CHECKOUT_ENABLED=true`, which you set after Razorpay activates the merchant account and the webhook is set up (§8). Razorpay test mode is not part of this deployment: the local Razorpay simulator and its fixture `rzp_test_` keys exist only for the automated tests. **Update (owner decision, 2026-12-18):** until the live keys exist, you may run this deployment in Razorpay test mode to try the payment flow: set the test keys, the webhook secret and `RAZORPAY_TEST_MODE_IN_PRODUCTION=true`. Anyone can then get a membership with a test payment (no money moves); remove the switch and the test keys when the live keys go in.

**No email provider and local file storage (owner decision, 2026-12-17):** FORGE runs on App Platform's $5 plan without an email provider and without S3. With `EMAIL_TRANSPORT=none` (the production default) it sends no email at all, and nothing in it says an email was sent; accounts work without email verification, notifications appear in FORGE, and passwords are reset by the FORGE team with a one-time link (§4, "Without email"). Uploads are kept on the server's own disk (`STORAGE_DRIVER=local`, the default), which App Platform does not keep: **every redeploy or restart deletes every uploaded file** (§4, "Local disk storage"). Adding an email provider or a Spaces bucket later needs only environment variables, no code.

**Sample marketplace (owner decision, 2026-12-15):** telosforge.in launches with a populated marketplace of labelled sample records, inserted once with `pnpm marketplace:seed-production` (§6) and shown while "Show demo data" is on (§7). Every sample is marked "Sample". Members can browse samples but never apply to, hire, message, invite, save, review or pay them, and genuine listings come first in every sort. Turning "Show demo data" off hides every sample at once (§10).

---

## 1. What you need before you start

| Item | Notes |
|---|---|
| The domain `telosforge.in` | Access to its DNS settings at your registrar or DNS provider. |
| A Node.js host | Node.js 22.12 or newer: DigitalOcean App Platform (your chosen host, §3 Option A). A server (VPS) running `pnpm start` behind a reverse proxy with HTTPS also works (Option B). Details in §3. |
| A MongoDB replica set | MongoDB Atlas is the simplest (every Atlas cluster is a replica set, which FORGE needs for transactions). A dedicated tier (M10 or higher) is recommended for production; the free tier works for a trial. |
| An email provider | Not needed: FORGE runs with `EMAIL_TRANSPORT=none` (§4). Optional later: Resend or any SMTP service, with `telosforge.in` verified as a sending domain. |
| S3-compatible storage | Not needed: uploads go to the server's disk (`STORAGE_DRIVER=local`), with the limits in §4. Optional later: a DigitalOcean Spaces bucket, AWS S3 or Cloudflare R2, which keep files across deploys. |
| A mailbox for support | For example `support@telosforge.in`, for answering contact-form messages (they are stored in Admin → Reports; FORGE sends no copy) and for Razorpay's website review. |
| Your Razorpay merchant account | Live keys are issued only after Razorpay verifies the website and activates the account (§8); you have none yet. FORGE launches with checkout closed until then. |

## 2. Secrets you generate

Generate these once, store them only in the host's secret store (never in the repository, never in chat):

```bash
openssl rand -base64 48   # BETTER_AUTH_SECRET (at least 32 characters)
openssl rand -hex 32      # CRON_SECRET (at least 24 characters)
```

Generate the production values fresh, straight into the host's settings. The local `.env` file (created 2026-12-14, gitignored) holds `APP_URL=https://telosforge.in` and a generated `BETTER_AUTH_SECRET` for production-style runs on your machine; nothing in it reaches the host, and using separate secrets keeps a leaked laptop from unlocking production sessions.

The `.env.prod` file in the project folder holds a production MongoDB URI. It is gitignored and has never been opened by the build. **[you]** Move its value into the host's secret store and delete the local file; rotate the database password if the file was ever shared.

## 3. Hosting

FORGE runs as one long-lived Node.js process: the standalone server that `pnpm build` produces. That suits it better than short-lived serverless functions:

- MongoDB connection pools stay open between requests (Mongoose up to 10 connections, Better Auth's client up to 5);
- uploads of up to 10 MB pass through the app (`POST /api/uploads` checks the size and the real file type before storing the object);
- the demo-data tools keep seeding and generating after their request returns (`after()`, with progress shown on the page). They work only on a local development database, never on the production database, which gets its sample marketplace from a command instead (§6);
- the hourly maintenance call runs every job to the end, including reconciliation with Razorpay.

Every option runs the same build. The app is configured with `output: "standalone"`: `pnpm build` runs `next build` and then copies `public/` and `.next/static/` into `.next/standalone` (scripts/prepare-standalone.mjs), and `pnpm start` runs `.next/standalone/server.js` through scripts/start.mjs. The start script accepts `next start`'s `-p`/`--port` and `-H`/`--hostname` flags, reads the port from `PORT` otherwise (3000 when unset), binds `0.0.0.0` unless `-H` is given, and loads env files the way `next start` does (variables set by the host always win).

**Option A: DigitalOcean App Platform (your host)** **[you]**

Facts about App Platform's screens, plans and defaults are not part of this repository: where a step says "check in the DigitalOcean control panel", confirm it there.

1. Create an app from the GitHub repository `Coding-Thunder/forge`, branch `main`, with one Node.js **web service** component. Check in the DigitalOcean control panel whether autodeploy is on: with it, every push to `main` deploys.
2. Build command `pnpm build`. Run command `pnpm start`, without `-p` or `-H`. The dependencies must be installed with pnpm 10 (pinned in `packageManager`, with `pnpm-lock.yaml`) on Node.js 22.12 or newer (`engines` in package.json): check both in the first build log.
3. Port: `pnpm start` listens on `0.0.0.0` on the port in `PORT`. Check in the DigitalOcean control panel which HTTP port the component routes traffic to and whether the platform passes it as `PORT`; if it does not, add `PORT` with that number as an app-level variable.
4. Health check: HTTP path `/api/health` (200 when the app reaches MongoDB, 503 when it does not).
5. Environment variables: add every variable from §4 as an **app-level** environment variable with scope **Run and build time**, and tick **Encrypt** for the secrets (`MONGODB_URI`, `BETTER_AUTH_SECRET`, `CRON_SECRET`, and the Razorpay keys later). Include `CLIENT_IP_HEADER=do-connecting-ip` (§4). Values in your local `.env` or `.env.local` never reach App Platform. Check in the DigitalOcean control panel whether saving variables starts a new deployment; the running app only sees new values after one.
6. Set them all at once. The server checks the environment when it starts: it first reports missing `APP_URL`, `MONGODB_URI` or `BETTER_AUTH_SECRET`, and once those exist it reports the production rules (`CRON_SECRET` is required, `APP_URL` must be https, `MONGODB_URI` must not have an unencoded `@` in the user name or password, `MONGODB_DB_NAME` is required unless `MONGODB_URI` names the database, `EMAIL_TRANSPORT` must not be `outbox`, and S3 settings must be complete if `STORAGE_DRIVER=s3`). The deploy log names the variables, never their values. A healthy start logs `startup.email_off` and `startup.local_storage`.
7. Instance and storage: one instance of the $5 plan (512 MB memory) is enough to start: in a local production test (2026-12-17: 16 public pages, a registration, uploads, an admin session and a password reset) the standalone server used 243 MB (resident memory). Watch the memory graph in the first days; if it stays near the limit, move to the next plan size. Keep **one** instance: uploads are on that instance's disk, and a second instance would not see them. Nothing to set up for storage: files go to `.data/uploads` in the app folder (or `LOCAL_STORAGE_DIR`), which App Platform wipes on every deploy and restart (§4, "Local disk storage").
8. Domains: add `telosforge.in` and `www.telosforge.in` to the app, create the DNS records the control panel shows (§5), and make `www` redirect permanently to `https://telosforge.in`. Check in the DigitalOcean control panel that the certificate is active and how the redirect is set up.
9. Maintenance cron (hourly): nothing in this repository schedules it on App Platform. Schedule this request every hour:

   ```bash
   curl -fsS --max-time 120 -H "Authorization: Bearer $CRON_SECRET" https://telosforge.in/api/cron/maintenance
   ```

   The route accepts `GET` or `POST` with that header (401 without a valid token, 503 when `CRON_SECRET` is unset). Check in the DigitalOcean control panel whether your plan offers a scheduled job that can run it; otherwise use an external cron service that stores the token as a secret.
10. MongoDB Atlas network access: Atlas accepts connections only from its access list. Check in the DigitalOcean control panel which outbound addresses the app uses and whether a fixed (dedicated) egress address is available; add those addresses to the Atlas access list, or allow `0.0.0.0/0` with a strong database password.
11. Before the first deploy, initialise the production database and add the sample marketplace, once (§6). Then check §7.

**Option B: your own server**

1. Ubuntu 24.04 (or similar) with Node.js 22 and pnpm 10; a non-root user.
2. `pnpm install --frozen-lockfile && pnpm build`, then run `pnpm start -p 3000 -H 127.0.0.1` under systemd or PM2, with the production variables from §4 in the service's environment (the build already copied `public/` and `.next/static/` into the standalone folder).
3. Caddy or Nginx in front: HTTPS for `telosforge.in` (Let's Encrypt), a permanent redirect from `www.telosforge.in` and from http to `https://telosforge.in`, `X-Forwarded-For` and `X-Forwarded-Proto` forwarded, request body limit at least 12 MB (uploads are up to 10 MB). Leave `CLIENT_IP_HEADER` unset (FORGE then uses the right-most `X-Forwarded-For` entry, the one your proxy appends), or set it to a header your proxy overwrites on every request.
4. Cron: `curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://telosforge.in/api/cron/maintenance` hourly (or `NODE_ENV=production pnpm maintenance:run --allow-remote` from the server with the production environment; it needs the devDependencies, `tsx`, installed).
5. Allow the server's IP address in MongoDB Atlas network access.

**Option C: Vercel (documented, not recommended)**

Vercel runs FORGE as serverless functions, with two limits that matter here:

- **Uploads:** Vercel Functions accept request bodies of at most 4.5 MB. FORGE accepts documents of up to 10 MB and portfolio images of up to 5 MB through `POST /api/uploads`, so larger uploads fail on Vercel. FORGE has no direct-to-storage upload path.
- **Cron:** an hourly schedule needs a paid Vercel plan. The maintenance route accepts Vercel Cron's `GET` request with `Authorization: Bearer <CRON_SECRET>` (Vercel sends it when `CRON_SECRET` is set). The repository has no `vercel.json`; to schedule it, add one with exactly:

  ```json
  { "crons": [{ "path": "/api/cron/maintenance", "schedule": "0 * * * *" }] }
  ```

Steps, if you still choose it:

1. **[you]** Import the Git repository as a Next.js project. Build command `pnpm build`, install command `pnpm install --frozen-lockfile`, Node.js 22.
2. Add every variable from §4 under Project Settings → Environment Variables (Production). Leave `CLIENT_IP_HEADER` unset.
3. Add the domains `telosforge.in` (primary) and `www.telosforge.in` (set to redirect to `telosforge.in`).
4. Add the `vercel.json` above, on a plan that allows hourly cron jobs.
5. MongoDB Atlas network access: Vercel uses changing outbound addresses, so allow `0.0.0.0/0` with a strong database password, or use Atlas's private networking options.

## 4. Environment variables (production)

The domain is configured in exactly one place, `APP_URL`; authentication, cookies, email links, invoices, canonical URLs, the sitemap and robots.txt all derive from it. `docs/ENVIRONMENT.md` lists every variable; these are the production values:

| Variable | Production value |
|---|---|
| `NODE_ENV` | do not add it: `next build` and the standalone server behind `pnpm start` set `production` themselves |
| `APP_URL` | `https://telosforge.in` |
| `MONGODB_URI` | the Atlas connection string (`mongodb+srv://…`), from the secret store |
| `MONGODB_DB_NAME` | `forge` (or the database name you choose). Required unless `MONGODB_URI` names the database; Atlas's default connection string (`…/?retryWrites=…`) names none |
| `BETTER_AUTH_SECRET` | generated in §2 |
| `CRON_SECRET` | generated in §2 |
| `EMAIL_TRANSPORT` | leave unset (production default `none`: no email). Later, with a provider: `resend` with `RESEND_API_KEY`, or `smtp` with `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE`, and `EMAIL_FROM` (default `FORGE <no-reply@telosforge.in>`) |
| `SUPPORT_EMAIL` | optional, `support@telosforge.in`: the support address; with `none` nothing is sent to it |
| `STORAGE_DRIVER` | leave unset (default `local`: the server's disk). Later, for files that survive deploys: `s3` with `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_REGION`, `S3_ENDPOINT` (Spaces, R2) and an https `S3_PUBLIC_URL`, which must also be present at build time |
| `LOCAL_STORAGE_DIR` | optional; default `.data/uploads` inside the app folder (resolved by `pnpm start`). Any writable folder works; on App Platform every folder is wiped on deploy |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | leave unset until Razorpay issues live keys (§8); then the live values (`rzp_live_…`), encrypted. Never test keys. |
| `RAZORPAY_LIVE_CHECKOUT_ENABLED` | unset (default `false`) until the merchant account is activated and the webhook is set up (§8); then `true` |
| `RAZORPAY_TEST_MODE_IN_PRODUCTION` | unset; `true` only while trying the payment flow with the test keys before the live keys exist (anyone can then get a membership with a test payment). Remove it with the test keys when the live keys go in |
| `CLIENT_IP_HEADER` | `do-connecting-ip` on App Platform (Option A); unset behind your own proxy (Option B) and on Vercel (Option C). Rate limits (FORGE's and Better Auth's) then read the visitor's address only from that header and ignore `X-Forwarded-For`. Safe only because the platform sets that header itself on every request; §7 checks that it arrives. |
| `LOG_LEVEL` | `info` |
| Never set in production | `FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION`, `RAZORPAY_API_BASE_URL`, `RAZORPAY_CHECKOUT_URL`, `DEMO_SHOWCASE_PASSWORD` |

The server validates the environment at start and refuses to run in production with an http `APP_URL`, the dev email outbox, a missing `CRON_SECRET`, incomplete S3 settings when `STORAGE_DRIVER=s3` (including a missing or http `S3_PUBLIC_URL`), a `MONGODB_URI` with an `@` in the user name or password that is not percent-encoded as `%40`, or with no host, or no database name (`MONGODB_DB_NAME` unset and none in the `MONGODB_URI` path). Email and S3 are not required.

### Without email (`EMAIL_TRANSPORT=none`)

- **Nothing is sent, and nothing claims it was:** no verification, reset, receipt, reminder or notification email. Every notification, renewal reminder and moderation notice still appears in FORGE under the bell icon, and invoices are in each account.
- **Verification:** addresses cannot be confirmed without email, so the verified-email requirement (for posting jobs, proposals, messages, contracts, payments and withdrawals) is waived. Accounts stay marked "unverified" in the database and in Admin → Users; FORGE never marks an address verified that was not. `/verify-email` says no verification is needed, and the profile checklist leaves the item out.
- **Password reset:** `/forgot-password` tells the person to write through the contact form (topic "Account or technical support"); the message is stored in **Admin → Reports**. After you check the request comes from the account's owner (for example a reply from the address on the account, or a call), open **Admin → Users → the person → "Password reset link"**, give a reason, and copy the link. It is shown once, works once, expires after an hour, and setting the new password signs the person out everywhere. Give it to the person yourself, for example from the support mailbox. An admin can create links for members; links for admin accounts need a Super Admin. The audit log records who created a link and why, never the link.
- **Later:** setting `EMAIL_TRANSPORT=resend` (or `smtp`) with its variables turns email back on after a redeploy; unverified accounts then need to verify by email before posting, proposing, messaging or paying.

### Local disk storage (`STORAGE_DRIVER=local`)

- Avatars, company logos, portfolio images and attachments (job and proposal files, message attachments, deliverables, dispute evidence) are written to `LOCAL_STORAGE_DIR` on the instance and served by `/api/files` with the same access checks as before: public images to anyone, private files only to the people allowed to see them.
- **App Platform's disk is not kept.** Every redeploy (each push to `main` with autodeploy), every restart and every move to another machine starts with an empty folder. Files uploaded before that are gone, and their links answer 404: avatars fall back to initials, other images and attachments stop opening, and people have to upload them again. Nothing in FORGE can bring them back. Database records are not affected.
- Keep one instance: a second instance has its own empty disk.
- To keep files across deploys, switch to a Spaces bucket (`STORAGE_DRIVER=s3`, §4 table); files uploaded to the local disk before the switch are not moved.

Pages carry a Content-Security-Policy, set at request time from these variables (`src/server/security/csp.ts`): the app itself, Razorpay Checkout's script, frames, API and images, and, with S3 storage, images from the `S3_PUBLIC_URL` origin. With local storage every image comes from the site itself, which the policy already allows. With S3, changing `S3_PUBLIC_URL` needs a redeploy (and a rebuild, for the image domains); choose its origin before the first upload and keep it, because each public file's URL is stored with the origin it had at upload time.

Authentication is email and password (Better Auth). There are no OAuth providers, so there are no OAuth callback URLs to register, and `NEXTAUTH_URL`/`BETTER_AUTH_URL` are not used: the base URL and trusted origin come from `APP_URL`.

## 5. DNS records for telosforge.in **[you]**

| Purpose | Record |
|---|---|
| Website (apex) | the records your host shows for `telosforge.in` (App Platform's domain settings, Vercel's domain page, or `A`/`AAAA` to your server's IP) |
| Website (www) | `CNAME` `www` → the host's target (or `telosforge.in` for your own server); redirected to the apex |
| Email sending | none while `EMAIL_TRANSPORT=none`. With Resend later: the SPF `TXT`, DKIM `TXT` and bounce `MX` records its dashboard shows (usually on a `send` subdomain) |
| Email policy | `TXT` `_dmarc` → `v=DMARC1; p=none; rua=mailto:dmarc@telosforge.in` to start (tighten later); useful for the support mailbox too |
| Support mailbox | `MX` records of your mailbox provider (for `support@telosforge.in`) |

HTTPS: FORGE sends `Strict-Transport-Security` with `includeSubDomains`, so every subdomain you later serve on the web must use HTTPS.

## 6. Production database (operator only, after your authorization) **[you]**

Run these once, from a trusted machine, in a fresh clone that has **no** local env file, with the production variables from §4 exported in the shell (shell variables take precedence, and a clean clone avoids picking up development values). Do not export `NODE_ENV`; it is given per command below:

```bash
pnpm install --frozen-lockfile
NODE_ENV=production pnpm db:init --allow-remote
NODE_ENV=production pnpm admin:bootstrap --email you@telosforge.in --name "Your Name" --allow-remote
```

- `db:init` marks the database as **production** permanently (development tools then refuse it forever), creates every index (including Better Auth's on `sessions`, `accounts`, `verifications` and `rateLimits`, [DATABASE.md](DATABASE.md) §6) and inserts the taxonomy and default settings, with **"Show demo data" off** on a production database (its last log line says `created with defaults, demo mode off`). It never deletes data. It needs MongoDB 6.0 or later (the unique partial index that keeps one open membership checkout per member); Atlas clusters qualify. Run it again the same way after a release that adds indexes: it only adds what is missing.
- `admin:bootstrap` creates the first Super Admin with a verified email; it asks for the password in a hidden prompt.
- `db:init` never renames taxonomy entries that already exist. If this database was initialised before the December 2026 release, rename the skills "Voice over" and "Hindi voice over" to "Voice-over" and "Hindi voice-over" in **Admin → Categories** before seeding (their slugs stay the same, so nothing else changes). A newly initialised database already has the new names.
- Production has no sample sign-in (showcase) accounts: those exist only on development databases, and the sample marketplace below creates none. Leave `DEMO_SHOWCASE_PASSWORD` unset (§4) and "Showcase sign-ins" off.
- Enable Atlas backups (continuous or daily snapshots) before launch.

### The sample marketplace

telosforge.in launches with labelled sample records (owner decision 2026-12-15). One command inserts them: `pnpm marketplace:seed-production`. Only you (or the operator you appoint) run it, from this trusted machine, after you have authorized it; agents and automated workflows never run it against production.

Recommended order: run it here, right after `db:init` and `admin:bootstrap`, in the same clone and the same shell, before the first deploy (§7). The site is not live yet, so nobody can sign up and take a name the seed has planned. Nothing is shown until you turn on "Show demo data" in §7 step 9.

What it inserts, with the current release, the default categories and skills and the default seed (`20261211`):

| Records | Planned |
| --- | ---: |
| Accounts | 1,000 |
| Freelancer profiles | 800 |
| Client profiles | 200 |
| Portfolio projects | 1,000 |
| Jobs | 1,000 |
| Proposals | 4,000 |
| Job invitations | 333 |
| Saved jobs | 960 |
| Contracts | 500 |
| Milestones | 1,342 |
| Reviews | 500 |
| Conversations | 912 |
| Messages | 5,000 |
| Total | 17,547 |

The quantities of freelancer and client profiles, portfolio projects, jobs, proposals, contracts, reviews and messages are fixed; no flag changes them. The other rows follow from them and from the categories and skills, so they can change with a release: the dry run prints the plan of the release you run.

The seed only inserts. It never changes or deletes a real record and never changes the settings. Sample accounts use `@demo.forge.invalid` addresses and cannot sign in; there are no sample memberships, payment records or notifications, and every sample milestone stays unpaid. No command removes the samples again ([DATABASE.md](DATABASE.md) §8): the rollback is turning "Show demo data" off (§10).

In the commands below, `<db>` is the name of the production database: the value of `MONGODB_DB_NAME` (§4), or the name in `MONGODB_URI` when `MONGODB_DB_NAME` is unset. `<super admin email>` is the email you gave `admin:bootstrap`. After each command, `echo $?` prints its exit code. JSON log lines (`{"time":…,"level":…,"event":…}`) appear between the lines quoted here; they are normal.

1. **Backup.** Take a backup or snapshot of the production database right before the seed. Check in the Atlas console how your cluster tier takes one.
2. **Dry run.** It checks everything and writes nothing. `--actor` is optional here; with it, the dry run also checks that account:

   ```bash
   NODE_ENV=production pnpm marketplace:seed-production --allow-remote --confirm-database <db> --actor <super admin email>
   ```

   A good dry run exits with 0 and prints:
   - `[marketplace:seed-production] database: …/<db> (REMOTE)`, `[marketplace:seed-production] --allow-remote given: running against a REMOTE database.` and `[marketplace:seed-production] target: …/<db>, mode: production`;
   - `[marketplace:seed-production] Dry run: nothing was written.` and `Would create a new batch (its id is assigned when seeding), attempt 1, seed 20261211, anchor …`;
   - a "Sample records" table with the planned counts above in the "Planned" column (and 0 under "Stored");
   - "Checks", where every line starts with `[passed]`;
   - `Next step:`, followed by the command of step 3.
3. **Seed.** The same command with `--yes`:

   ```bash
   NODE_ENV=production pnpm marketplace:seed-production --allow-remote --confirm-database <db> --yes --actor <super admin email>
   ```

   It prints `[marketplace:seed-production] Seeding (insert only).`, then progress lines: `Building the sample marketplace`, `Checking for collisions`, `Writing accounts: … of …` and the same for each other kind of record, `Checking the records` and `Running the integrity checks`. Let it run to the end. A good run exits with 0 and prints `[marketplace:seed-production] Seeded batch prod-seed-… (attempt 1, seed 20261211, anchor …) in … s.`, the "Sample records" table (Planned, Inserted, Skipped), every check `[passed]`, and last `Next step: Wait at least 60 seconds, then turn on Show demo data in Admin > Settings. Keep Showcase sign-ins off.`
4. **Verify.** It reads only:

   ```bash
   NODE_ENV=production pnpm marketplace:seed-production --allow-remote --confirm-database <db> --verify-only
   ```

   A good result exits with 0 and prints `[marketplace:seed-production] Batch prod-seed-…: COMPLETE, … attempt(s), seed 20261211, anchor ….`, the "Sample records" table with the same numbers under "Recorded" and "Stored", every check `[passed]`, and last `All checks passed.`

When something goes wrong ([TROUBLESHOOTING.md](TROUBLESHOOTING.md) §8 lists every message):

- **A wrong database name is refused** with exit code 2, naming the database the command is connected to: `[marketplace:seed-production] Refusing to seed the marketplace: --confirm-database names "<name>", but the connected database is "<db>".` Nothing was written. If the connected database is the production database, run the command again with its name; if it is not, fix the exported variables first.
- **A check failed** (exit code 1, a `[FAILED]` line, and a message starting `The production seed would refuse to start (nothing was written).` or `The production seed would fail (nothing was written).` after a dry run, `The production seed refused to start (nothing was written).` after `--yes`): nothing was written. Fix what the failed check names, then run the same command again. If it says to stop and ask the owner, stop.
- **The seed failed or stopped while writing** (an error, a lost connection, a closed terminal): run the same `--yes` command again, from the same clone. It resumes the batch, inserts only the records that are missing (the "Skipped" column counts the ones already stored) and prints `Resumed and completed batch …`. If the earlier run's process died, the batch counts as being written for 10 minutes after its last progress, and a new run says `Another run of the production seed is writing this batch right now. Wait for it to finish, then run the command again. (batch …)`: wait, then run it again.
- **Rerunning a complete seed does nothing:** it prints `[marketplace:seed-production] Already seeded: batch … is complete (…). Nothing was written.` and exits with 0.

**Seeding a database that is already live** (not the recommended order): before the dry run, switch **"New sign-ups open"** off in Admin → Settings, under "Features", and save; switch it back on after `--verify-only` printed `All checks passed.` While it is off, the sign-up page explains that registrations are paused, so no new account (each gets a username when it is created) can take a username the seed has planned. Such a clash makes the run fail. If part of the batch was already written, resuming it then fails with `The rebuilt world differs from the one the first attempt started writing (…)`: stop and ask the owner. "Show demo data" must stay off until the seed is done (its checks refuse to start otherwise).

## 7. First start and checks

1. Deploy (after you authorize the push and deployment).
2. Open `https://telosforge.in/api/health`: HTTP 200 with `"status": "ok"` and `"database": "up"` (503 "degraded" means the database is unreachable: check `MONGODB_URI` and Atlas network access).
3. Sign in as the Super Admin. In **Admin → Settings** fill in the legal business name, registered address, GSTIN (if registered), support email and support phone; the "Website verification readiness" checklist there shows what is missing. Under "Features", confirm that **"Show demo data"** and **"Showcase sign-ins"** are off: `db:init` creates the production settings with both off, and the seed in §6 refuses to start while either is on. "Show demo data" goes on in step 9, after these checks. "Showcase sign-ins" stays off: production has no sample sign-in accounts. Once your legal adviser has reviewed the terms, privacy, refund and shipping pages, switch on **"Legal pages reviewed"** under "Legal pages" (Super Admin only, recorded in the audit log); until then those pages show the "Draft — pending legal review" notice and the readiness checklist lists the review as missing. The default seller name "FORGE" is the brand: until you enter the registered legal name, the public pages show no legal name and the checklist lists it as missing.
4. **Admin → Payments** shows the payment configuration status: "Payments are not configured" until §8. `NODE_ENV=production pnpm razorpay:check`, run like the commands in §6 (the production variables exported), prints the same report without any network call. Without `NODE_ENV=production` it reports the state of a development process instead, where live keys show as `live-keys-ignored`.
5. Register a test freelancer account: it goes straight to onboarding, no email is sent or attempted (no verification link is created, and the welcome email only follows a verification), and `/verify-email` says no verification is needed. Later, wherever FORGE would otherwise have sent an email (a notification, a reminder, a moderation notice), the runtime log shows `email.not_sent` instead. Then sign out and check the password reset: `/forgot-password` explains the team-assisted reset; as the Super Admin create a reset link for the test account (Admin → Users), open it in a private window, set a new password and sign in with it.
6. Check `https://telosforge.in/robots.txt` and `https://telosforge.in/sitemap.xml` (public pages only).
7. Client address (Option A): open `https://telosforge.in/api/auth/get-session` once, then search the app's runtime logs (check in the DigitalOcean control panel where they are) for `could not determine a client IP`. If that line appears, requests arrive without the `do-connecting-ip` header and every visitor shares one rate-limit bucket: find the header the platform does set, or remove `CLIENT_IP_HEADER`, and redeploy.
8. Uploads, once, right after the first deploy: register a client account, give it a complimentary month as the Super Admin (Admin → Users), and signed in as that client attach a PDF of about 9.5 MB to a new job (documents may be up to 10 MB), then open it from the job. Also upload an avatar and check that it loads (from `/api/files/…` on the site itself). A failed large upload means a request-size limit in front of the app: fix it before launch. Remember that the next deploy deletes these files (§4, "Local disk storage").
9. Sample marketplace, once the seed in §6 has finished, its `--verify-only` check printed `All checks passed.` and at least 60 seconds have passed since the seed finished: in **Admin → Settings**, under "Features", switch on **"Show demo data"** and choose "Save settings". Keep "Showcase sign-ins" off. On the production database the server refuses the switch until the seed is complete and 60 seconds have passed since it finished, with one of these messages (and a reason under the switch):
   - no complete seed yet: "Show demo data stays off on this production database until the sample marketplace is seeded: the operator runs pnpm marketplace:seed-production first, then waits at least 60 seconds." (under the switch: "Seed the sample marketplace first (pnpm marketplace:seed-production).");
   - the seed finished less than a minute ago: "The sample marketplace finished seeding less than a minute ago. Wait a minute, so every server shows the sample notices along with it, then turn on Show demo data." (under the switch: "Wait a minute after seeding, then try again.").

   The minute matters because each server remembers for up to 60 seconds whether the database holds sample data, and the sample notices must show from the first sample on. Then check, signed out (a private browser window):
   - every page starts with the sample notice "Most profiles and jobs on FORGE are samples that show how it works. They're marked “Sample” and can't be applied to, hired, messaged or paid." and a "Learn more" link;
   - "Learn more" opens `/about#sample-content`, the section "Sample profiles and jobs";
   - the sample jobs and freelancers previewed on the home page carry a "Sample" label.

   Signed in as the test client from step 8 (its complimentary month opens the marketplace pages): `/jobs` and `/freelancers` list samples, each labelled "Sample", after any genuine listing, and a sample job's page says "This is a sample listing that shows how FORGE works, so it can't receive proposals." As the Super Admin: **Admin → Demo data** shows the batch under "Sample marketplace" with the status "Complete", and the Admin overview's "Marketplace inventory" shows Genuine and Sample side by side. If anything looks wrong, switch "Show demo data" off again (§10).
10. Genuine figures: the test accounts from steps 5 and 8 are genuine accounts, and the upload-test job from step 8 is a genuine job. They count in the Admin overview's genuine figures ("Genuine registered users", and "Published jobs" once the job is published) and can count under "Genuine" in "Marketplace inventory"; a published test job is also listed before every sample. Nothing in FORGE deletes an account. Suspending a test account in Admin → Users ("Suspend account", with a reason) signs it out everywhere, stops it from signing in, pauses its open jobs and notifies it of the reason; it then drops out of "Active freelancers" or "Active clients", but it still counts in "Genuine registered users", and a job that was published still counts in "Published jobs". To keep the upload-test job out of the listings, save it with "Save draft" instead of publishing it, or close it after the test ("Close job": it stops taking proposals and leaves search). A test freelancer that you give a membership (for example a complimentary month) is listed too, and genuine profiles come before every sample, so it would take a Featured freelancers slot on the home page: set its profile to private, or suspend the account, once the test is done.

## 8. Razorpay: website verification, live keys and webhook **[you]**

1. With the site live and the details from §7.3 filled in, submit `https://telosforge.in` for website verification in the Razorpay Dashboard. Reviewers look for: a clear business description (home, About), Pricing, Terms and Conditions, Privacy Policy, Cancellation and Refund Policy, Shipping and Delivery Policy, and Contact details; all are linked from the site footer.
2. After approval and account activation, generate **live** API keys (Dashboard → Account & Settings → API Keys).
3. Add a webhook (Dashboard → Account & Settings → Webhooks): URL `https://telosforge.in/api/webhooks/razorpay`, a strong secret, events `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`. **Admin → Payments** shows the exact URL and events.
4. Enable automatic capture of payments.
5. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` as encrypted app-level variables (the live values, never test keys) and redeploy. Admin → Payments now says "Checkout is not open yet".
6. Set `RAZORPAY_LIVE_CHECKOUT_ENABLED=true` and redeploy. Admin → Payments says "Checkout is open" (badge "Checkout open").
7. Before the first real purchase, open the real checkout once: sign in as the test freelancer account from §7.5 (it has no membership), open the membership page, open the browser's developer tools on the Console tab, and choose a pay button. Razorpay's window must open, and the console must show no "Content Security Policy" errors. Close the window without paying ("Checkout closed. You have not been charged."). If the console shows a CSP error, note the blocked address, set `RAZORPAY_LIVE_CHECKOUT_ENABLED` back to false and redeploy, and have the policy in `src/server/security/csp.ts` updated before trying again.
8. Make one small real membership purchase yourself, confirm the membership activates, the receipt and invoice are issued and the webhook shows as received in Admin → Payments; refund it from Admin → Payments and confirm access ends. If the webhook does not show as received, fix it before going further: the hourly maintenance cron (§3) still settles unfinished checkouts by asking Razorpay (`docs/RAZORPAY.md` §17), but refunds started in the Razorpay Dashboard reach FORGE only through the webhook.

Until step 6, membership checkout stays closed and no one can pay; the site says so plainly and never claims Razorpay approval. A Super Admin can grant complimentary memberships meanwhile (audited, never counted as revenue).

## 9. Go-live checklist

- [ ] Hosting project created (App Platform web service: build `pnpm build`, run `pnpm start`, health check `/api/health`), Node.js 22.12+ and pnpm 10 in the build log, build succeeds on the host
- [ ] All §4 variables set as app-level variables, scope "Run and build time", secrets encrypted, `CRON_SECRET` included; `CLIENT_IP_HEADER=do-connecting-ip`, and §7.7 found no "could not determine a client IP" log line
- [ ] DNS apex and www records; HTTPS active; www and http redirect to `https://telosforge.in`
- [ ] Support mailbox works (contact-form replies and password reset links are sent from it by hand; FORGE sends no email)
- [ ] A document of about 9.5 MB uploads and opens (§7.8); public images load; private files open only for their owner; you accept that every deploy deletes uploaded files (§4, "Local disk storage")
- [ ] Password reset tested with an admin-issued link (§7.5)
- [ ] Production database initialized (§6) and backups enabled
- [ ] First Super Admin created; business and support details filled in
- [ ] Backup or snapshot taken right before the seed; sample marketplace seeded (§6): the seed exited with 0 and `--verify-only` printed `All checks passed.`
- [ ] "Show demo data" switched on at least 60 seconds after the seed finished (§7 step 9); "Showcase sign-ins" off; the sample notice, the "Sample" labels and `/about#sample-content` checked
- [ ] Test accounts and the upload-test job reviewed: they count as genuine and are listed before every sample (§7 step 10); the test job saved as a draft or closed unless it should be listed, and any test freelancer with a membership set to private or suspended, so the home page preview shows nothing from a test account
- [ ] Cron calling `/api/cron/maintenance` hourly with the bearer secret
- [ ] Policy pages reviewed by your legal adviser; "Legal pages reviewed" switched on in Admin → Settings (the draft notices disappear)
- [ ] Razorpay website verification submitted → approved and merchant account activated → live keys and webhook configured → checkout enabled → real checkout opened once with no Content-Security-Policy errors in the browser console (§8.7) → one real purchase and refund verified
- [ ] `.env.prod` moved into the secret store and deleted locally

**Known limitation while checkout is closed:** the marketplace pages (`/explore`, `/jobs` and each job's page, `/freelancers` and each freelancer's profile) need a membership, and nobody can buy one until checkout opens (§8). Signed-out visitors who open them are sent to the sign-in page, and members without a membership to the membership page, so until then most visitors see the samples only in the home page previews. A Super Admin can grant complimentary months meanwhile (Admin → Users, §8); staff accounts open these pages without a membership.

## 10. Rollback

Redeploy the previous build from the host's deployment list. Database changes in FORGE are additive (`db:init` never deletes data); restore from an Atlas snapshot only for data corruption. To stop taking payments at any time, unset `RAZORPAY_LIVE_CHECKOUT_ENABLED` and redeploy: checkout closes while existing memberships, payment verification, webhooks and the reconciliation of unfinished checkouts keep working.

Samples: to take the sample marketplace off the site at any time, switch **"Show demo data"** off in Admin → Settings and save. Every sample and every sample notice disappears at once; the samples stay in the database, labelled, and switching it on again shows them again. There is no command that deletes samples from production, and none is needed for a rollback. Restoring the backup from before the seed would also remove them, but it undoes every real change made since ([DATABASE.md](DATABASE.md) §8). To retire samples one at a time instead, see [DEMO-DATA.md](DEMO-DATA.md#retiring-samples).
