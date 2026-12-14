# FORGE

**Build. Connect. Earn.**

FORGE is a freelance marketplace. Clients post jobs, freelancers send proposals, clients hire, and both sides work through contracts and milestones and message each other. Clients and freelancers need a paid FORGE membership (monthly or annual, paid through Razorpay) before they use the marketplace. Admins run the marketplace from an admin console. Optional demo data fills the marketplace with sample freelancers, clients, jobs and activity, each record labelled as a sample.

FORGE has not been deployed yet. [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) explains how to deploy it.

## What is in the app

- **Public site:** home, categories, pricing, about, contact, terms, privacy, and the refund and shipping policies.
- **Accounts:** email-and-password sign-up with email verification and password reset, and a setup wizard that builds the member's profile and then takes the membership payment (step 9 of 10; step 10 is a welcome).
- **Marketplace (members):** explore, job search, the freelancer directory and profiles, saved jobs, proposals, invitations and hiring.
- **Work:** contracts, milestones, delivery, reviews, disputes and reports; messaging and notifications.
- **Membership and payments:** prepaid monthly or annual membership through Razorpay Checkout, verified on the server, with invoices and payment history. Nothing renews automatically. The Payment Shield keeps member-only pages, actions and API routes closed to accounts without an active membership. Prices come from the platform settings (defaults: ₹99 a month, ₹79 for each of the first two monthly payments, ₹799 a year).
- **Admin console:** analytics; users, with a read-only support view of an account; jobs and applications; contracts; categories and skills; disputes and reports; payments and refunds; subscriptions; announcements; demo data; the audit log; and platform settings.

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

A new client or freelancer account needs a membership before it can use the marketplace. In development you can pay with Razorpay test keys (below), or, as the Super Admin, grant complimentary months from the account's page in Admin → Users.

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
| `pnpm db:init` | Prepares the configured database: environment marker, indexes, categories and skills, platform settings. Flags: `--confirm-development-database` (see [docs/DATABASE.md](docs/DATABASE.md#4-preparing-a-database-pnpm-dbinit)); `--allow-remote` is for the owner's production deployment only. |
| `pnpm admin:bootstrap` | Creates the first Super Admin: `--email <address> --name "<full name>"`; `--force-additional` creates another. |
| `pnpm demo:seed` | Seeds the labelled demo data set; quantities, `--seed N` and `--anchor YYYY-MM-DD` are optional flags. |
| `pnpm demo:generate` | Adds a demo batch: `--jobs N --freelancers N --clients N`. |
| `pnpm demo:verify` | Runs the demo data integrity checks (read-only). |
| `pnpm demo:reset` | Deletes every demo record; needs `--yes`. |
| `pnpm maintenance:run` | Runs the scheduled maintenance once: membership expiry, renewal reminders, stale checkouts, queued emails. |
| `pnpm razorpay:check` | Reports the Razorpay configuration (state, key mode, webhook secret set or not, webhook URL and events) without any network call or database access; never prints a key. |

The CLI scripts (`db:init`, `admin:bootstrap`, `demo:*`, `maintenance:run`, `razorpay:check`) run with `tsx` and read `.env.local` when it exists; variables exported in your shell take precedence. The scripts that use the database print their target first, without credentials, and the demo commands only ever run against a local database marked development. Exit code 2 means a guard refused the target.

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

It uses ports 3200 (app) and 4010 (simulator) on 127.0.0.1 and stops both servers when it finishes. No value from `.env.local` reaches it, and it never contacts Razorpay. [docs/TESTING.md](docs/TESTING.md) has the details, and [tests/e2e/README.md](tests/e2e/README.md) explains how to write specs.

Coding agents follow [CLAUDE.md](CLAUDE.md): they do not run `next build` or `next dev` unless their assignment says so, because parallel agents share the machine.

## Payments in development (Razorpay test mode)

Without Razorpay keys, payments are off: the membership page says "Payments are not configured yet" and the pay buttons are disabled. To try checkout without moving money, use test keys from your own Razorpay account:

1. In the Razorpay Dashboard, switch to **Test Mode** and generate a key (Account & Settings → API Keys).
2. Add all three variables to `.env.local`:

   ```dotenv
   RAZORPAY_KEY_ID=rzp_test_<your test key id>
   RAZORPAY_KEY_SECRET=<your test key secret>
   RAZORPAY_WEBHOOK_SECRET=<the secret of your Test Mode webhook, or a long random value if you have none>
   ```

3. Check the configuration. This reads the environment only (no network call, no database) and never prints any part of a key:

   ```bash
   pnpm razorpay:check
   ```

   With test keys it reports the state `ready`, the key mode `test`, whether the webhook secret is set, the webhook URL to register and the events to enable. Exit code 1 means the environment is invalid (the message names the variables). Whether Razorpay accepts the keys shows in step 4.

4. Restart `pnpm dev`. The pay buttons on the membership page now open Razorpay Checkout. Pay with Razorpay's test card or UPI details ([docs/RAZORPAY.md](docs/RAZORPAY.md) §15); no money moves. Members never see test-mode wording; Admin → Payments labels each payment's environment.

Notes:

- Never put live keys (`rzp_live_…`) in `.env.local`. They belong only in the production hosting secrets; every process except a real production deployment ignores them (`pnpm razorpay:check` reports `live-keys-ignored`).
- Razorpay cannot deliver webhooks to `localhost`. Memberships still activate in development, because the server verifies each payment from the Checkout callback, and "Check again" on the payment status page (or `pnpm maintenance:run`, for checkouts at least 10 minutes old) asks Razorpay about a checkout that did not finish. A refund started in the Razorpay Dashboard needs the webhook, so a public HTTPS URL.
- Automated tests never contact Razorpay: they use the local simulator in `tests/e2e/razorpay-sim`.

## Project layout

```text
src/app/          routes: public site, auth, onboarding, dashboard (freelancer), client, admin,
                  membership, invoices, api, dev (outbox and style guide, development only)
src/components/   UI: shadcn primitives (ui/), layout shells, shared building blocks, feature components
src/lib/          code shared by client and server (money, formatting, domain enums, Zod schemas),
                  plus the server-only env module (env.ts)
src/server/       server-only code: db, models, auth, access policy, services, actions, payments,
                  email, storage, security, seed
scripts/          CLI entry points (db-init, bootstrap-admin, demo, maintenance, razorpay-check, dev-mongo.sh)
tests/            unit/ and integration/ (Vitest), e2e/ (Playwright and the Razorpay simulator),
                  factories/, helpers/, setup/
docs/             documentation (below)
.data/            local MongoDB data, uploads and logs (gitignored)
```

## Safety rules

- **Development uses only the local database** (`mongodb://127.0.0.1:27018/forge?replicaSet=rs0`). The E2E suite uses `forge_e2e` on the same server and Vitest uses throwaway databases. Every process except a real production server refuses a non-local database and any database marked production.
- **Production credentials live only in the hosting platform's secrets.** The gitignored `.env.prod` file holds the production MongoDB URI: never open, print, copy, source or rename it, above all not to `.env.production`, which Next.js loads automatically.
- **Demo seeding, resets and other destructive operations** run only against a local database marked development. There is no override.
- **`--allow-remote`** exists only for the owner's production deployment, run by the operator; agents and automated workflows never use it.
- **Razorpay:** test keys in development, live keys only in production hosting secrets, and the local simulator in automated tests. Nothing in development or testing starts a real payment.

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
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Production deployment on a Node.js server, DigitalOcean App Platform or Vercel, the go-live checklist and rollback. |
| [docs/DEPLOY-TELOSFORGE.md](docs/DEPLOY-TELOSFORGE.md) | The step-by-step checklist for telosforge.in. |
| [docs/RAZORPAY.md](docs/RAZORPAY.md) | Payments: membership checkout, fulfilment, webhooks, refunds, test and live keys, reconciliation. |
| [docs/DEMO-DATA.md](docs/DEMO-DATA.md) | The demo data set: what is generated, labelling, commands, showcase accounts, reset. |
| [tests/e2e/README.md](tests/e2e/README.md) | Writing Playwright specs: fixtures, helpers, Payment Shield recipes. |
| [tests/e2e/razorpay-sim/README.md](tests/e2e/razorpay-sim/README.md) | The local Razorpay simulator used by the tests. |
| [CLAUDE.md](CLAUDE.md), [AGENTS.md](AGENTS.md) | Rules for coding agents working in this repository. |
