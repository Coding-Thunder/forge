# FORGE

**Build. Connect. Earn.**

FORGE is a freelance marketplace. Clients post jobs, freelancers send proposals, clients hire, and both sides work through contracts and milestones and message each other. Clients and freelancers need a paid FORGE membership (monthly or annual, paid through Razorpay) before they use the marketplace. Admins run the marketplace from an admin console. Labelled samples fill the marketplace: optional demo data in development, and in production a sample marketplace that the operator inserts once with `pnpm marketplace:seed-production`. Each sample is marked "Sample"; real members can browse samples but never apply to, hire, message, invite, save, review or pay them, and genuine listings come first in every sort.

FORGE has not been deployed yet. Production is planned for https://telosforge.in on DigitalOcean App Platform: [Deployment](#deployment) below summarises it, [docs/DEPLOY-TELOSFORGE.md](docs/DEPLOY-TELOSFORGE.md) is the step-by-step runbook and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) the general reference.

## What is in the app

- **Public site:** home, categories, pricing, about, contact, terms, privacy, and the refund and shipping policies.
- **Accounts:** email-and-password sign-up with email verification and password reset, and a setup wizard that builds the member's profile and then takes the membership payment (step 9 of 10; step 10 is a welcome).
- **Marketplace (members):** explore, job search, the freelancer directory and profiles, saved jobs, proposals, invitations and hiring.
- **Work:** contracts, milestones, delivery, reviews, disputes and reports; messaging and notifications.
- **Membership and payments:** prepaid monthly or annual membership through Razorpay Checkout, verified on the server, with invoices and payment history. Nothing renews automatically. The Payment Shield keeps member-only pages, actions and API routes closed to accounts without an active membership. Prices come from the platform settings (defaults: ₹99 a month, ₹79 for each of the first two monthly payments, ₹799 a year).
- **Admin console:** analytics (genuine activity and actual subscription revenue, with genuine and sample inventory shown apart); users, with a read-only support view of an account; jobs and applications; contracts; categories and skills; disputes and reports; payments and refunds; subscriptions; announcements; demo data; the audit log; and platform settings.

## Stack

| Concern | Choice |
| --- | --- |
| Framework | Next.js 16.5 App Router (every route renders at request time; Cache Components off), React 19.3, TypeScript 5.9 in strict mode |
| Database | MongoDB 8 (a replica set) through Mongoose 9; the native MongoDB driver for Better Auth |
| Authentication | Better Auth 1.7: email and password, email verification, password reset, database sessions |
| Validation and forms | Zod 4 schemas shared by client and server; React Hook Form 7 |
| UI | Tailwind CSS 4.3, shadcn/ui on Radix primitives, lucide-react icons, Recharts |
| Payments | Razorpay: Orders API, Standard Checkout and webhooks |
| Files | S3-compatible storage (AWS SDK v3); a local disk driver in development |
| Email | Resend or SMTP (nodemailer); a development outbox stored in MongoDB |
| Tests | Vitest 5 with mongodb-memory-server; Playwright 1.66 in Google Chrome |
| Package manager | pnpm 10 |

## Prerequisites

- **Node.js 22.12 or newer** (`engines` in `package.json`).
- **pnpm 10.** The repository pins pnpm 10.33.2 in `packageManager`.
- **MongoDB 8 Community Server and mongosh** on your PATH. `pnpm db:dev` runs `mongod` and `mongosh`, and the Vitest suite starts the installed `mongod` (it never downloads MongoDB). On macOS: `brew tap mongodb/brew`, then `brew install mongodb-community mongosh`.
- **Google Chrome**, for the Playwright suite only. Every Playwright project uses the installed Chrome; do not run `playwright install`.
- **OpenSSL** (or another random generator) to create secrets.

## Quick start

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. Start the development database, a single-node replica set on 127.0.0.1:27018 with its data in `.data/mongo`:

   ```bash
   pnpm db:dev
   ```

   It prints `ready: mongodb://127.0.0.1:27018/forge?replicaSet=rs0`. FORGE never uses port 27017.

3. Create `.env.local` as described in [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md#development-setup). There is no `.env.example`; that page replaces it.

4. Prepare the database. This marks it as a development database, creates the indexes, inserts the categories and skills, and creates the default platform settings:

   ```bash
   pnpm db:init
   ```

5. Create the first Super Admin. The script asks for a password twice, without showing it (10 to 128 characters); without a terminal, set `ADMIN_BOOTSTRAP_PASSWORD` for that one command instead:

   ```bash
   pnpm admin:bootstrap --email you@example.com --name "Your Name"
   ```

6. Optionally, fill the marketplace with labelled demo data ([docs/DEMO-DATA.md](docs/DEMO-DATA.md)):

   ```bash
   pnpm demo:seed
   ```

7. Start the app:

   ```bash
   pnpm dev
   ```

   Open http://localhost:3000 and sign in at `/login` with the Super Admin. In development, emails are stored instead of sent: read them at `/dev/outbox` (for example the verification email of an account you register at `/register`). `/api/health` reports whether the app reaches the database.

A new client or freelancer account needs a membership before it can use the marketplace. Development has no Razorpay keys, so membership checkout stays closed there ([Payments](#payments)): as the Super Admin, grant complimentary months from the account's page in Admin → Users.

## Scripts

| Script | What it does |
| --- | --- |
| `pnpm dev` | Starts the Next.js development server (http://localhost:3000). |
| `pnpm build` | Builds the production app as a standalone server in `.next/standalone`, then copies `public/` and `.next/static/` into it (`scripts/prepare-standalone.mjs`). Needs no database or secrets. |
| `pnpm start` | Runs the standalone server of an existing build (`scripts/start.mjs`). Takes `next start`'s `-p`/`--port` and `-H`/`--hostname` flags; without `-H` it listens on 0.0.0.0. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#3-run-the-server). |
| `pnpm lint` | ESLint over the repository. |
| `pnpm typegen` | Generates Next.js route and page types. |
| `pnpm typecheck` | `next typegen`, then `tsc --noEmit` over every TypeScript file (`src`, `scripts`, `tests` and the config files). |
| `pnpm test` | The Vitest suite (unit and integration tests) against a throwaway MongoDB. |
| `pnpm test:watch` | Vitest in watch mode. |
| `pnpm test:e2e` | The Playwright suite against the production build. See [Checks and tests](#checks-and-tests). |
| `pnpm check` | `pnpm lint`, `pnpm typecheck` and `pnpm test`, in that order. |
| `pnpm db:dev` | Starts the development MongoDB (replica set `rs0` on 127.0.0.1:27018). |
| `pnpm db:dev:stop` | Stops it. |
| `pnpm db:dev:status` | Shows whether it is running and primary. |
| `pnpm db:init` | Prepares the configured database: environment marker, indexes (FORGE's and Better Auth's), categories and skills, platform settings. Flags: `--confirm-development-database` (see [docs/DATABASE.md](docs/DATABASE.md#4-preparing-a-database-pnpm-dbinit)); `--allow-remote` is for the owner's production deployment only. |
| `pnpm admin:bootstrap` | Creates the first Super Admin: `--email <address> --name "<full name>"`; `--force-additional` creates another. |
| `pnpm demo:seed` | Seeds the labelled demo data set; quantities, `--seed N` and `--anchor YYYY-MM-DD` are optional flags. |
| `pnpm demo:generate` | Adds a demo batch: `--jobs N --freelancers N --clients N`. |
| `pnpm demo:verify` | Runs the demo data integrity checks (read-only). |
| `pnpm demo:reset` | Deletes every demo record; needs `--yes`. |
| `pnpm marketplace:seed-production` | Inserts the production sample marketplace as labelled sample records, never changing a real one. Against production **operator only**, after the owner's explicit authorization; run without `NODE_ENV=production` on the local development database, it is a rehearsal. A dry run unless `--yes` (with `--actor <super admin email>`); `--confirm-database <name>` is always required; `--verify-only` runs its checks. The production procedure is in [docs/DEPLOY-TELOSFORGE.md](docs/DEPLOY-TELOSFORGE.md) §6, the guard in [docs/DATABASE.md](docs/DATABASE.md#the-production-sample-seed). |
| `pnpm maintenance:run` | Runs the scheduled maintenance once: membership expiry, renewal reminders, checkout reconciliation, stale checkouts, job invitation expiry, queued emails. |
| `pnpm razorpay:check` | Reports the Razorpay configuration (state, key mode, webhook secret set or not, webhook URL and events) without any network call or database access; never prints a key. |

The CLI scripts (`db:init`, `admin:bootstrap`, `demo:*`, `marketplace:seed-production`, `maintenance:run`, `razorpay:check`) run with `tsx` and read `.env.local` when it exists; variables exported in your shell take precedence. The scripts that use the database print their target first, without credentials, and the demo commands only ever run against a local database marked development. Exit code 2 means a guard refused the target (for `marketplace:seed-production`, also wrong usage).

## Checks and tests

```bash
pnpm lint
pnpm typecheck
pnpm test        # Vitest: needs an installed mongod, not pnpm db:dev
pnpm check       # all three
```

The Playwright suite runs the **production build** against the `forge_e2e` database and a local Razorpay simulator, in desktop and mobile projects:

```bash
pnpm db:dev      # the development MongoDB must be running
pnpm build       # the suite never builds; rebuild after every app change
pnpm test:e2e
```

It starts the build the way production does (`node scripts/start.mjs -p 3200 -H 127.0.0.1`), refuses to start with the fix named when `.next/standalone` is missing or older than the last build, uses ports 3200 (app) and 4010 (simulator) on 127.0.0.1, and stops both servers when it finishes. No value from `.env.local` reaches it, and it never contacts Razorpay. [docs/TESTING.md](docs/TESTING.md) has the details, and [tests/e2e/README.md](tests/e2e/README.md) explains how to write specs.

Coding agents follow [CLAUDE.md](CLAUDE.md): they do not run `next build` or `next dev` unless their assignment says so, because parallel agents share the machine.

## Payments

FORGE takes membership payments through Razorpay. The payment position (owner decision, 2026-12-14):

- **Production uses Razorpay live mode.** The live key id (`rzp_live_…`), key secret and webhook secret are set only as the hosting platform's environment variables (on App Platform, encrypted app-level variables). They never go into a file in the repository or on a laptop.
- **The owner has no live keys yet.** Razorpay issues them once it has verified the website and activated the merchant account.
- **New checkouts stay closed until `RAZORPAY_LIVE_CHECKOUT_ENABLED=true`**, which the owner sets after merchant activation and the webhook setup ([docs/DEPLOY-TELOSFORGE.md](docs/DEPLOY-TELOSFORGE.md) §8). Until then the membership pages say "Membership checkout is not open yet" with the real prices and terms, the pay buttons are disabled, and a Super Admin can grant complimentary months. Verifying payments already made and processing webhooks do not depend on the flag.
- **The Razorpay simulator and its fixture `rzp_test_` keys exist only for the automated tests.** Playwright and the Vitest integration tests drive the local simulator in `tests/e2e/razorpay-sim`, and the unit tests mock `fetch`; nothing in development or testing contacts Razorpay.

In development, leave the Razorpay variables unset: checkout stays closed and every other feature works. Grant complimentary months to try member features. `pnpm razorpay:check` reports the configuration from the environment (state, key mode, whether the webhook secret is set, the webhook URL to register and its events) without any network call or database access, and never prints a key. Never put live keys in `.env.local`: every process except a real production deployment ignores them (`pnpm razorpay:check` reports `live-keys-ignored`).

[docs/RAZORPAY.md](docs/RAZORPAY.md) explains checkout, fulfilment, webhooks, refunds, reconciliation and the go-live steps.

## Deployment

Production is planned for https://telosforge.in on DigitalOcean App Platform: one Node.js web service built from this repository (`Coding-Thunder/forge`, branch `main`). [docs/DEPLOY-TELOSFORGE.md](docs/DEPLOY-TELOSFORGE.md) §3 Option A has every step, and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) the general reference. In short:

- Build command `pnpm build`, run command `pnpm start` without `-p` or `-H`: the standalone server listens on `0.0.0.0` on the port in `PORT`. Health check path: `/api/health`.
- Every production variable ([docs/ENVIRONMENT.md](docs/ENVIRONMENT.md)) is an app-level environment variable with scope "Run and build time", secrets encrypted. File uploads go to a DigitalOcean Spaces bucket through the S3 variables.
- `CLIENT_IP_HEADER=do-connecting-ip`, so rate limits use each visitor's own address. It is safe only behind a platform that sets that header on every request.
- Call `/api/cron/maintenance` every hour with `Authorization: Bearer <CRON_SECRET>`.
- Allow the app's outbound addresses in MongoDB Atlas network access.
- Check in the DigitalOcean control panel anything about App Platform's screens, plans and defaults: this repository cannot confirm them.

A long-running Node.js host suits FORGE: MongoDB connection pools stay open between requests, 10 MB uploads pass through the app, and the hourly maintenance runs every job to the end. Vercel works with limits: its functions refuse request bodies over 4.5 MB (below the 10 MB uploads), and an hourly cron needs a paid Vercel plan ([docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#option-c-vercel)).

## Project layout

```text
src/app/          routes: public site, auth, onboarding, dashboard (freelancer), client, admin,
                  membership, invoices, api, dev (outbox and style guide, development only)
src/components/   UI: shadcn primitives (ui/), layout shells, shared building blocks, feature components
src/lib/          code shared by client and server (money, formatting, domain enums, Zod schemas),
                  plus the server-only env module (env.ts)
src/server/       server-only code: db, models, auth, access policy, services, actions, payments,
                  email, storage, security, seed
scripts/          CLI entry points (db-init, bootstrap-admin, demo, seed-production, maintenance, razorpay-check,
                  dev-mongo.sh)
tests/            unit/ and integration/ (Vitest), e2e/ (Playwright and the Razorpay simulator),
                  factories/, helpers/, setup/
docs/             documentation (below)
.data/            local MongoDB data, uploads and logs (gitignored)
```

## Safety rules

- **Development uses only the local database** (`mongodb://127.0.0.1:27018/forge?replicaSet=rs0`). The E2E suite uses `forge_e2e` on the same server and Vitest uses throwaway databases. Every process except a real production server refuses a non-local database and any database marked production.
- **Production credentials live only in the hosting platform's secrets.** The gitignored `.env.prod` file holds the production MongoDB URI: never open, print, copy, source or rename it, above all not to `.env.production`, which Next.js loads automatically.
- **Demo seeding, resets and other destructive operations** run only against a local database marked development. There is no override.
- **The production sample seed** (`pnpm marketplace:seed-production`) is the one command that writes samples to the production database. It only inserts labelled sample records and never changes or deletes a real one. Its own guard requires `--confirm-database` to name the connected database; a production process seeds only a database marked production, and any other process only a local development or Vitest database. Only the operator runs it there, from a trusted machine, after the owner's explicit authorization; agents and automated workflows never do. No command removes the samples again: turning "Show demo data" off hides every sample at once.
- **`--allow-remote`** exists only for the owner's production deployment, run by the operator; agents and automated workflows never use it.
- **Razorpay:** live mode in production only, with the keys only in the hosting platform's environment variables; no Razorpay keys in development; the local simulator and its fixture `rzp_test_` keys in automated tests only. Nothing in development or testing contacts Razorpay or starts a real payment.

Details: [docs/DATABASE.md](docs/DATABASE.md#7-production-data-guards-and-markers) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §27.

## Documentation

| Document | Contents |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | The binding contract: structure, ownership, interfaces, routes, security, demo data, the Payment Shield and production data safety. Read it before changing code. |
| [docs/CONVENTIONS-CHECKLIST.md](docs/CONVENTIONS-CHECKLIST.md) | Worked patterns for pages, services, actions, route handlers and tests. |
| [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) | Every environment variable, the development `.env.local`, and where production values live. |
| [docs/DATABASE.md](docs/DATABASE.md) | MongoDB: allowed databases, the development replica set, `db:init`, collections, indexes, guards and markers, backups. |
| [docs/TESTING.md](docs/TESTING.md) | Static checks, Vitest and Playwright: commands, how each layer works, the E2E harness. |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Common failures and their fixes. |
| [docs/DEPLOY-TELOSFORGE.md](docs/DEPLOY-TELOSFORGE.md) | The step-by-step runbook for telosforge.in on DigitalOcean App Platform, from DNS to the first real purchase, including the production sample seed (§6). Where it and DEPLOYMENT.md differ, the runbook wins. |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | The general deployment reference: build, DigitalOcean App Platform, a server of your own or Vercel (with its limits), startup checks, headers and the Content-Security-Policy, cron, storage, the go-live checklist and rollback. |
| [docs/RAZORPAY.md](docs/RAZORPAY.md) | Payments: the live-mode position, membership checkout, fulfilment, webhooks, refunds, reconciliation and the go-live steps. |
| [docs/DEMO-DATA.md](docs/DEMO-DATA.md) | The demo data set: what is generated, labelling, commands, showcase accounts, reset. |
| [tests/e2e/README.md](tests/e2e/README.md) | Writing Playwright specs: fixtures, helpers, Payment Shield recipes. |
| [tests/e2e/razorpay-sim/README.md](tests/e2e/razorpay-sim/README.md) | The local Razorpay simulator used by the tests. |
| [CLAUDE.md](CLAUDE.md), [AGENTS.md](AGENTS.md) | Rules for coding agents working in this repository. |
