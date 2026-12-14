# Deploying FORGE to telosforge.in

This is the step-by-step checklist for the first production deployment of FORGE at **https://telosforge.in**. Nothing here has been done yet: every step that touches DNS, the hosting account, the production database, Razorpay or the email provider is a **manual action by the owner** (marked **[you]**). Nothing is deployed and the production database is not touched until you authorize it.

Related documents: `docs/ARCHITECTURE.md` §21 (payments), §27 (production data safety), §28 (this deployment); `docs/RAZORPAY.md`; `docs/ENVIRONMENT.md`.

---

## 1. What you need before you start

| Item | Notes |
|---|---|
| The domain `telosforge.in` | Access to its DNS settings at your registrar or DNS provider. |
| A Node.js host | Node.js 22.12 or newer: DigitalOcean App Platform (your chosen host), another managed host, or a server (VPS) running `pnpm start` behind a reverse proxy with HTTPS. Details in §3. |
| A MongoDB replica set | MongoDB Atlas is the simplest (every Atlas cluster is a replica set, which FORGE needs for transactions). A dedicated tier (M10 or higher) is recommended for production; the free tier works for a trial. |
| An email provider | Resend (recommended) or any SMTP service, with `telosforge.in` verified as a sending domain. |
| S3-compatible storage | AWS S3 (for example region ap-south-1, Mumbai) or Cloudflare R2, for avatars, logos, portfolio images and private attachments. |
| A mailbox for support | For example `support@telosforge.in`, needed for the contact page and Razorpay's website review. |
| Your Razorpay merchant account | Live keys are issued only after Razorpay verifies the website (§8). FORGE launches with checkout closed until then. |

## 2. Secrets you generate

Generate these once, store them only in the host's secret store (never in the repository, never in chat):

```bash
openssl rand -base64 48   # BETTER_AUTH_SECRET (at least 32 characters)
openssl rand -hex 32      # CRON_SECRET (at least 24 characters)
```

Generate the production values fresh, straight into the host's settings. The local `.env` file (created 2026-12-14, gitignored) holds `APP_URL=https://telosforge.in` and a generated `BETTER_AUTH_SECRET` for production-style runs on your machine; nothing in it reaches the host, and using separate secrets keeps a leaked laptop from unlocking production sessions.

The `.env.prod` file in the project folder holds a production MongoDB URI. It is gitignored and has never been opened by the build. **[you]** Move its value into the host's secret store and delete the local file; rotate the database password if the file was ever shared.

## 3. Hosting

Every option runs the same build. The app is configured with `output: "standalone"`: `pnpm build` runs `next build` and then copies `public/` and `.next/static/` into `.next/standalone` (scripts/prepare-standalone.mjs), and `pnpm start` runs `.next/standalone/server.js` through scripts/start.mjs. The start script accepts `next start`'s `-p`/`--port` and `-H`/`--hostname` flags, reads the port from `PORT` otherwise, binds `0.0.0.0` unless `-H` is given, and loads env files the way `next start` does (variables set by the host always win).

**Option A: DigitalOcean App Platform (your host)** **[you]**
1. Create an app from the GitHub repository `Coding-Thunder/forge`, branch `main`. With autodeploy on, every push to `main` deploys.
2. Component: Web Service, Node.js buildpack (pnpm is picked up from `packageManager` in package.json). Build command `pnpm build`. Run command `pnpm start`. HTTP port `8080` (App Platform passes it as `PORT`; leave the run command without `-p`). Health check: HTTP path `/api/health`.
3. Environment variables: add every variable from §4 under Settings → App-Level Environment Variables, scope **Run and build time**, and tick **Encrypt** for the secrets (`MONGODB_URI`, `BETTER_AUTH_SECRET`, `CRON_SECRET`, `RESEND_API_KEY` or `SMTP_PASSWORD`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, and the Razorpay keys later). `APP_URL` and `S3_PUBLIC_URL` must be there at build time too. Changing a variable redeploys the app. Values in your local `.env` or `.env.local` never reach App Platform.
4. Set them all at once. The server checks the environment when it starts: it first reports missing `APP_URL`, `MONGODB_URI` or `BETTER_AUTH_SECRET`, and once those exist it reports the production rules (`EMAIL_TRANSPORT` must be `resend` or `smtp`, `STORAGE_DRIVER` must be `s3`, `CRON_SECRET` is required, `APP_URL` must be https). The deploy log names the variables, never their values.
5. Storage: DigitalOcean Spaces works as the S3 provider: `S3_ENDPOINT=https://<region>.digitaloceanspaces.com`, `S3_REGION=<region>` (for example `blr1`), `S3_BUCKET`, the access key pair from API → Spaces Keys, `S3_PUBLIC_URL=https://<bucket>.<region>.digitaloceanspaces.com` (or its CDN endpoint).
6. Domains: Settings → Domains → add `telosforge.in` and `www.telosforge.in`, then create the DNS records App Platform shows (§5). Certificates are issued automatically.
7. Maintenance cron (hourly): App Platform does not call the cron URL for you. Use an hourly scheduler that runs `curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://telosforge.in/api/cron/maintenance`: an App Platform scheduled job if your plan offers one, a DigitalOcean Function with a scheduled trigger, or any external cron service.
8. MongoDB Atlas network access: App Platform's outbound IP addresses change unless you add a dedicated egress IP. Add that IP to Atlas's access list, or allow `0.0.0.0/0` with a strong database password.
9. Before the first deploy, initialise the production database once (§6). Then check §7.

**Option B: Vercel (managed)**
1. **[you]** Import the Git repository (after you authorize a push) as a Next.js project. Build command `pnpm build`, install command `pnpm install --frozen-lockfile`, Node.js 22.
2. Add every variable from §4 under Project Settings → Environment Variables (Production).
3. Add the domains `telosforge.in` (primary) and `www.telosforge.in` (set to redirect to `telosforge.in`). HTTPS certificates are issued automatically.
4. Maintenance cron: add a cron job for `/api/cron/maintenance` (hourly). Vercel sends `Authorization: Bearer <CRON_SECRET>` automatically when `CRON_SECRET` is set.
5. MongoDB Atlas network access: Vercel uses dynamic outbound IPs, so either allow `0.0.0.0/0` with a strong database password, or use Atlas's Vercel integration or private networking.

**Option C: your own server**
1. Ubuntu 24.04 (or similar) with Node.js 22 and pnpm 10; a non-root user.
2. `pnpm install --frozen-lockfile && pnpm build`, then run `pnpm start -p 3000 -H 127.0.0.1` under systemd or PM2, with the production variables from §4 in the service's environment (the build already copied `public/` and `.next/static/` into the standalone folder).
3. Caddy or Nginx in front: HTTPS for `telosforge.in` (Let's Encrypt), a permanent redirect from `www.telosforge.in` and from http to `https://telosforge.in`, `X-Forwarded-For` and `X-Forwarded-Proto` forwarded, request body limit at least 12 MB (uploads are up to 10 MB).
4. Cron: `curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://telosforge.in/api/cron/maintenance` hourly (or `pnpm maintenance:run` from the server with the production environment).
5. Allow the server's IP address in MongoDB Atlas network access.

## 4. Environment variables (production)

The domain is configured in exactly one place, `APP_URL`; authentication, cookies, email links, invoices, canonical URLs, the sitemap and robots.txt all derive from it. `docs/ENVIRONMENT.md` lists every variable; these are the production values:

| Variable | Production value |
|---|---|
| `NODE_ENV` | `production` (set by the host) |
| `APP_URL` | `https://telosforge.in` |
| `MONGODB_URI` | the Atlas connection string (`mongodb+srv://…`), from the secret store |
| `MONGODB_DB_NAME` | `forge` (or the database name you choose) |
| `BETTER_AUTH_SECRET` | generated in §2 |
| `CRON_SECRET` | generated in §2 |
| `EMAIL_TRANSPORT` | `resend` (or `smtp` with `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE`) |
| `RESEND_API_KEY` | from Resend |
| `EMAIL_FROM` | `FORGE <no-reply@telosforge.in>` (a sender on the verified domain) |
| `SUPPORT_EMAIL` | `support@telosforge.in` |
| `STORAGE_DRIVER` | `s3` |
| `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_REGION` | from the storage provider (`S3_ENDPOINT` and `S3_FORCE_PATH_STYLE` only for non-AWS providers such as R2) |
| `S3_PUBLIC_URL` | the public base URL for public files (bucket URL or CDN). **Must also be present at build time**: image domains are computed when building. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | leave unset until Razorpay issues live keys (§8); then the live values |
| `RAZORPAY_LIVE_CHECKOUT_ENABLED` | unset (`false`) until §8 is complete; then `true` |
| `LOG_LEVEL` | `info` |
| Never set in production | `FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION`, `RAZORPAY_API_BASE_URL`, `RAZORPAY_CHECKOUT_URL`, `DEMO_SHOWCASE_PASSWORD` |

The server validates the environment at start and refuses to run with an http `APP_URL`, the dev email outbox, local file storage or a missing `CRON_SECRET` in production.

Authentication is email and password (Better Auth). There are no OAuth providers, so there are no OAuth callback URLs to register, and `NEXTAUTH_URL`/`BETTER_AUTH_URL` are not used: the base URL and trusted origin come from `APP_URL`.

## 5. DNS records for telosforge.in **[you]**

| Purpose | Record |
|---|---|
| Website (apex) | `A` (and `AAAA` if available) for `telosforge.in` → the values your host shows (Vercel's domain page, or your server's IP) |
| Website (www) | `CNAME` `www` → the host's target (or `telosforge.in` for your own server); redirected to the apex |
| Email sending (Resend) | the SPF `TXT`, DKIM `TXT` and bounce `MX` records the Resend dashboard shows for `telosforge.in` (usually on a `send` subdomain) |
| Email policy | `TXT` `_dmarc` → `v=DMARC1; p=none; rua=mailto:dmarc@telosforge.in` to start (tighten later) |
| Support mailbox | `MX` records of your mailbox provider (for `support@telosforge.in`) |

HTTPS: FORGE sends `Strict-Transport-Security` with `includeSubDomains`, so every subdomain you later serve on the web must use HTTPS.

## 6. Production database (operator only, after your authorization) **[you]**

Run these once, from a trusted machine, in a fresh clone that has **no** local env file, with the production variables from §4 exported in the shell (shell variables take precedence, and a clean clone avoids picking up development values):

```bash
pnpm install --frozen-lockfile
NODE_ENV=production pnpm db:init --allow-remote
NODE_ENV=production pnpm admin:bootstrap --email you@telosforge.in --name "Your Name" --allow-remote
```

- `db:init` marks the database as **production** permanently (development tools then refuse it forever), creates every index and inserts the taxonomy and default settings, with **"Show demo data" off** on a production database (its last log line says `created with defaults, demo mode off`). It never deletes data. It needs MongoDB 6.0 or later (the unique partial index that keeps one open membership checkout per member); Atlas clusters qualify. Run it again the same way after a release that adds indexes: it only adds what is missing.
- `admin:bootstrap` creates the first Super Admin with a verified email; it asks for the password in a hidden prompt.
- Demo data is never seeded into the production database (§27). telosforge.in launches with real data only. A populated showcase needs a separate demo deployment with its own database (for example `demo.telosforge.in`), or your explicit decision to change this rule. The two sample (showcase) accounts exist only where demo data was seeded, so production has none: leave `DEMO_SHOWCASE_PASSWORD` unset (their password is derived from `BETTER_AUTH_SECRET` wherever they exist) and "Showcase sign-ins" off.
- Enable Atlas backups (continuous or daily snapshots) before launch.

## 7. First start and checks

1. Deploy (after you authorize the push and deployment).
2. Open `https://telosforge.in/api/health`: HTTP 200 with `"status": "ok"` and `"database": "up"` (503 "degraded" means the database is unreachable: check `MONGODB_URI` and Atlas network access).
3. Sign in as the Super Admin. In **Admin → Settings** fill in the legal business name, registered address, GSTIN (if registered), support email and support phone; the "Website verification readiness" checklist there shows what is missing. Confirm **"Show demo data" is off**. `db:init` creates the production settings with it off (and a production server creating them would too); if it shows on, for example because the settings were copied from another database, switch it off and save. The production database holds no demo data, so the simulated-marketplace banner and the sample-listing notes stay hidden either way, but the switch must still be off. Leave "Showcase sign-ins" off. Once your legal adviser has reviewed the terms, privacy, refund and shipping pages, switch on **"Legal pages reviewed"** under "Legal pages" (Super Admin only, recorded in the audit log); until then those pages show the "Draft — pending legal review" notice and the readiness checklist lists the review as missing. The default seller name "FORGE" is the brand: until you enter the registered legal name, the public pages show no legal name and the checklist lists it as missing.
4. **Admin → Payments** shows the payment configuration status: "Payments are not configured" until §8. `pnpm razorpay:check`, run with the production variables, prints the same report without any network call.
5. Register a test freelancer account with a real mailbox: the verification email arrives from `no-reply@telosforge.in` and its link points at `https://telosforge.in`.
6. Check `https://telosforge.in/robots.txt` and `https://telosforge.in/sitemap.xml` (public pages only).

## 8. Razorpay: website verification, live keys and webhook **[you]**

1. With the site live and the details from §7.3 filled in, submit `https://telosforge.in` for website verification in the Razorpay Dashboard. Reviewers look for: a clear business description (home, About), Pricing, Terms and Conditions, Privacy Policy, Cancellation and Refund Policy, Shipping and Delivery Policy, and Contact details; all are linked from the site footer.
2. After approval and account activation, generate **live** API keys (Dashboard → Account & Settings → API Keys).
3. Add a webhook (Dashboard → Account & Settings → Webhooks): URL `https://telosforge.in/api/webhooks/razorpay`, a strong secret, events `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`. **Admin → Payments** shows the exact URL and events.
4. Enable automatic capture of payments.
5. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` as secrets and redeploy. Admin → Payments now says "checkout closed".
6. Set `RAZORPAY_LIVE_CHECKOUT_ENABLED=true` and redeploy. Admin → Payments says "ready".
7. Make one small real membership purchase yourself, confirm the membership activates, the receipt and invoice are issued and the webhook shows as received in Admin → Payments; refund it from Admin → Payments and confirm access ends. If the webhook does not show as received, fix it before going further: the hourly maintenance cron (§3) still settles unfinished checkouts by asking Razorpay (`docs/RAZORPAY.md` §17), but refunds started in the Razorpay Dashboard reach FORGE only through the webhook.

Until step 6, membership checkout stays closed and no one can pay; the site says so plainly and never claims Razorpay approval. A Super Admin can grant complimentary memberships meanwhile (audited, never counted as revenue).

## 9. Go-live checklist

- [ ] Hosting project created, Node.js 22, build succeeds on the host
- [ ] All §4 variables set as production secrets (`S3_PUBLIC_URL` also at build time)
- [ ] DNS apex and www records; HTTPS active; www and http redirect to `https://telosforge.in`
- [ ] Resend domain verified (SPF, DKIM, DMARC); support mailbox works
- [ ] Storage bucket created; uploads work; public images load
- [ ] Production database initialized (§6) and backups enabled
- [ ] First Super Admin created; business and support details filled in; "Show demo data" confirmed off
- [ ] Cron calling `/api/cron/maintenance` hourly with the bearer secret
- [ ] Policy pages reviewed by your legal adviser; "Legal pages reviewed" switched on in Admin → Settings (the draft notices disappear)
- [ ] Razorpay website verification submitted → approved → live keys and webhook configured → checkout enabled → one real purchase and refund verified
- [ ] `.env.prod` moved into the secret store and deleted locally

## 10. Rollback

Redeploy the previous build from the host's deployment list. Database changes in FORGE are additive (`db:init` never deletes data); restore from an Atlas snapshot only for data corruption. To stop taking payments at any time, unset `RAZORPAY_LIVE_CHECKOUT_ENABLED` and redeploy: checkout closes while existing memberships, payment verification, webhooks and the reconciliation of unfinished checkouts keep working.
