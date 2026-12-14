# Deploying FORGE to telosforge.in

This is the step-by-step checklist for the first production deployment of FORGE at **https://telosforge.in**. Nothing here has been done yet: every step that touches DNS, the hosting account, the production database, Razorpay or the email provider is a **manual action by the owner** (marked **[you]**). Nothing is deployed and the production database is not touched until you authorize it.

Related documents: `docs/ARCHITECTURE.md` §21 (payments), §27 (production data safety), §28 (this deployment); `docs/RAZORPAY.md`; `docs/ENVIRONMENT.md`.

---

## 1. What you need before you start

| Item | Notes |
|---|---|
| The domain `telosforge.in` | Access to its DNS settings at your registrar or DNS provider. |
| A Node.js host | Node.js 22.12 or newer. Either a managed Next.js host (for example Vercel) or a server (VPS) running `next start` behind a reverse proxy with HTTPS. Details in §3. |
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

The `.env.prod` file in the project folder holds a production MongoDB URI. It is gitignored and has never been opened by the build. **[you]** Move its value into the host's secret store and delete the local file; rotate the database password if the file was ever shared.

## 3. Hosting

Both options run the same build. The app is configured with `output: "standalone"`.

**Option A: Vercel (managed)**
1. **[you]** Import the Git repository (after you authorize a push) as a Next.js project. Build command `pnpm build`, install command `pnpm install --frozen-lockfile`, Node.js 22.
2. Add every variable from §4 under Project Settings → Environment Variables (Production).
3. Add the domains `telosforge.in` (primary) and `www.telosforge.in` (set to redirect to `telosforge.in`). HTTPS certificates are issued automatically.
4. Maintenance cron: add a cron job for `/api/cron/maintenance` (hourly). Vercel sends `Authorization: Bearer <CRON_SECRET>` automatically when `CRON_SECRET` is set.
5. MongoDB Atlas network access: Vercel uses dynamic outbound IPs, so either allow `0.0.0.0/0` with a strong database password, or use Atlas's Vercel integration or private networking.

**Option B: your own server**
1. Ubuntu 24.04 (or similar) with Node.js 22 and pnpm 10; a non-root user.
2. `pnpm install --frozen-lockfile && pnpm build`, then run `node .next/standalone/server.js` (copy `public/` and `.next/static/` next to it as the Next.js standalone guide describes) under systemd or PM2, listening on 127.0.0.1:3000.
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

- `db:init` marks the database as **production** permanently (development tools then refuse it forever), creates every index and inserts the taxonomy and default settings. It never deletes data.
- `admin:bootstrap` creates the first Super Admin with a verified email; it asks for the password in a hidden prompt.
- Demo data is never seeded into the production database (§27). telosforge.in launches with real data only. A populated showcase needs a separate demo deployment with its own database (for example `demo.telosforge.in`), or your explicit decision to change this rule.
- Enable Atlas backups (continuous or daily snapshots) before launch.

## 7. First start and checks

1. Deploy (after you authorize the push and deployment).
2. Open `https://telosforge.in/api/health`: HTTP 200 with `"status": "ok"` and `"database": "up"` (503 "degraded" means the database is unreachable: check `MONGODB_URI` and Atlas network access).
3. Sign in as the Super Admin. In **Admin → Settings** fill in the legal business name, registered address, GSTIN (if registered), support email and support phone; the "Website verification readiness" checklist there shows what is missing. Remove the "Draft — pending legal review" notices only after your legal review.
4. **Admin → Payments** shows the payment configuration status: "not configured" until §8.
5. Register a test freelancer account with a real mailbox: the verification email arrives from `no-reply@telosforge.in` and its link points at `https://telosforge.in`.
6. Check `https://telosforge.in/robots.txt` and `https://telosforge.in/sitemap.xml` (public pages only).

## 8. Razorpay: website verification, live keys and webhook **[you]**

1. With the site live and the details from §7.3 filled in, submit `https://telosforge.in` for website verification in the Razorpay Dashboard. Reviewers look for: a clear business description (home, About), Pricing, Terms and Conditions, Privacy Policy, Cancellation and Refund Policy, Shipping and Delivery Policy, and Contact details; all are linked from the site footer.
2. After approval and account activation, generate **live** API keys (Dashboard → Account & Settings → API Keys).
3. Add a webhook (Dashboard → Account & Settings → Webhooks): URL `https://telosforge.in/api/webhooks/razorpay`, a strong secret, events `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`. **Admin → Payments** shows the exact URL and events.
4. Enable automatic capture of payments.
5. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` as secrets and redeploy. Admin → Payments now says "checkout closed".
6. Set `RAZORPAY_LIVE_CHECKOUT_ENABLED=true` and redeploy. Admin → Payments says "ready".
7. Make one small real membership purchase yourself, confirm the membership activates, the receipt and invoice are issued and the webhook shows as received in Admin → Payments; refund it from Admin → Payments and confirm access ends.

Until step 6, membership checkout stays closed and no one can pay; the site says so plainly and never claims Razorpay approval. A Super Admin can grant complimentary memberships meanwhile (audited, never counted as revenue).

## 9. Go-live checklist

- [ ] Hosting project created, Node.js 22, build succeeds on the host
- [ ] All §4 variables set as production secrets (`S3_PUBLIC_URL` also at build time)
- [ ] DNS apex and www records; HTTPS active; www and http redirect to `https://telosforge.in`
- [ ] Resend domain verified (SPF, DKIM, DMARC); support mailbox works
- [ ] Storage bucket created; uploads work; public images load
- [ ] Production database initialized (§6) and backups enabled
- [ ] First Super Admin created; business and support details filled in
- [ ] Cron calling `/api/cron/maintenance` hourly with the bearer secret
- [ ] Policy pages reviewed by your legal adviser; draft notices removed
- [ ] Razorpay website verification submitted → approved → live keys and webhook configured → checkout enabled → one real purchase and refund verified
- [ ] `.env.prod` moved into the secret store and deleted locally

## 10. Rollback

Redeploy the previous build from the host's deployment list. Database changes in FORGE are additive (`db:init` never deletes data); restore from an Atlas snapshot only for data corruption. To stop taking payments at any time, unset `RAZORPAY_LIVE_CHECKOUT_ENABLED` and redeploy: checkout closes while existing memberships, payment verification and webhooks keep working.
