# Demo data

FORGE can show a simulated marketplace: sample freelancers, clients, jobs and the activity between them, so the product looks lived-in from the first visit while staying honest about what is real. This document describes what the generator creates, how demo records are kept apart from real ones, the commands and the admin page, the production-data guards, the two showcase accounts visitors can sign in to, and how to switch demo mode off or remove the data.

Code: `src/server/seed/**` (service and generator), `scripts/demo.ts` (command line), `src/app/admin/demo-data/**` and `src/components/demo/**` (admin page and showcase sign-in), `src/server/actions/demo.ts` (server actions). Rules: `docs/ARCHITECTURE.md` §17 (demo versus production data), §22 (interfaces) and §27 (production-data guards).

## What is generated

An initial seed creates these records by default (every number can be changed on the command line):

| Records | Default | Notes |
| --- | ---: | --- |
| Freelancers | 800 | Accounts with complete profiles: headline, bio, skills from the taxonomy, rate, languages, education, certifications, availability |
| Clients | 200 | Accounts with company profiles: name, size, industry, description, hiring preferences |
| Jobs | 1,000 | Open, paused, closed and filled jobs across every taxonomy category, with realistic budgets in rupees |
| Proposals | 4,000 | Submitted, shortlisted, accepted, rejected and withdrawn, each with a cover letter, price and timeline |
| Contracts | 500 | Pending acceptance, active, completed, cancelled and declined, created from accepted proposals, with milestones |
| Reviews | 500 | Only on completed contracts, at most one per side |
| Messages | 5,000 | Conversations about proposals and contracts, including the system messages the contract service posts |
| Portfolio projects | 1,000 | Spread across freelancers, at most three each, with skills and a short description of the client |
| Notifications | 2,000 | The notifications the real services would have sent, read and unread |

The generator also creates what those records imply: job invitations, saved jobs, conversations, milestones and their off-platform payment records, and demo memberships for about 30% of demo accounts.

Coherence rules the generator follows:

- Every reference resolves: proposals point at existing jobs and freelancers, contracts at accepted proposals, reviews at completed contracts, messages at conversations between the two people involved.
- Statuses agree with each other: a filled job has its hires, a completed contract has every milestone approved, a declined offer returned its proposal to the shortlist, an active contract has the milestone states the contract service allows.
- Denormalised counters match the records: proposal and hire counts on jobs, completed jobs, ratings and review counts on profiles, jobs posted and hires on client profiles, unread counts on conversations.
- Every step happens after the one before it (proposal after job, contract after proposal, milestone approval after submission, review after completion), and nothing is dated after the anchor.
- People and companies are fictional. Names are drawn from regional name lists and checked against a list of well-known people; avatars stay empty, so the interface shows initials and never a photo.
- Demo memberships are prepaid monthly or annual periods with a `SUBSCRIPTION_PAYMENT` record (provider `MANUAL`, environment `NONE`, note "Demo record"). They never grant access (demo accounts get demo access from `user.isDemo`), never count as revenue, and never get an invoice.

### Integrity checks

`pnpm demo:verify` and **Run checks** on the admin page run these read-only checks (`src/server/seed/verify.ts`). A failed check lists up to five examples; `tests/integration/demo/verify.test.ts` breaks each rule on purpose and expects its check to fail.

| Check | What it requires |
| --- | --- |
| Demo batches | Every demo record in every collection that can hold demo records carries the id of a complete (or running) batch, no real record carries one, and no batch stopped while seeding. Records the showcase accounts create later through the app (see below) have no batch id and are accepted when they were created after the showcase accounts' batch finished; a demo account without a batch is never accepted. |
| References resolve | Every person and record a demo record names exists: users, jobs, proposals, invitations, contracts, milestones, reviews, conversations, memberships and payment records, the records notifications name, the people in status histories, approvals and read state, and the categories and skills of jobs, profiles and portfolio projects. |
| Demo and real data stay separate | Demo records point only at demo records, and no real proposal, contract, job, invitation, review, conversation, message or saved job points at a demo account or job. |
| Statuses are coherent | Contracts come from accepted proposals on the same job and people; filled jobs have a hire; completed contracts have approved milestones and none open; active contracts have the milestone states the contract service allows; declined offers returned their proposal; reviews only on completed contracts, one per side; statuses match their histories; conversations match their proposal or contract. |
| Counters match the records | Proposal and hire counts on jobs, ratings, review counts and completed jobs on profiles, jobs posted and hires on client profiles, fixed-price totals against milestones, conversation previews, last-message times and unread counts, and each account's membership pointer. |
| Timestamps are in order | Each step comes after the one before it (account, profile, portfolio, job, invitation, proposal, contract, milestones, approval, review, message, notification and its reading), and no event lies after the moment of the check. Planned dates (deadlines, due dates, period ends, invitation expiry) may lie in the future. |
| Demo emails use the reserved domain | Every demo account uses `@demo.forge.invalid`, and no real account does. |
| Only showcase accounts can sign in | No demo account other than the two showcase accounts has a password or other login, or lists a sign-in method. |
| Memberships and payment records stay in their realm | Demo memberships and payment records involve only demo accounts, are never processed by Razorpay, never LIVE or TEST, never count as revenue, paid or complimentary memberships, and never have an invoice. |

### Determinism

The generator is seeded: the same seed, quantities, anchor and taxonomy produce the same content (names, emails, titles, descriptions, statuses, timestamps). Only database ids differ between runs.

- The seed defaults to `DEMO_SEED` (20261211 unless the environment sets another value); `--seed N` overrides it.
- Timestamps are relative to the anchor, which defaults to the moment the batch starts; `--anchor YYYY-MM-DD` fixes it so two runs can be compared exactly. The anchor cannot be in the future.
- An additional batch (`generate`) uses the base seed plus the batch number: the first generated batch uses seed + 1, the second seed + 2, and so on.
- Emails, usernames, company names and job slugs that already exist in the database are skipped, so a run never collides with real records.

Each run prints the first five job titles; after a reset, seeding with the same seed and anchor prints the same titles.

## Labelling and separation

- Every demo record has `isDemo: true` and the `demoBatchId` of the batch that created it. Each batch has a `demoMetadata` document (kind, seed, quantities, anchor, status, counts) that stays as history after a reset.
- Demo accounts use the reserved `.invalid` domain: `first.last.1234@demo.forge.invalid`. They are verified, onboarded and active, and have no password or other login, so nobody can sign in as them. The only exception is the two showcase accounts described below.
- Real accounts cannot act on demo records (apply, save, invite, message, hire, review, report); the services refuse with `DemoRestrictedError` and the interface explains why. Showcase accounts can act only on demo records.
- Analytics read either real records or demo records, never both. Demo memberships and payment records never involve a real account.
- Presentation follows §17: member-facing pages show no per-item demo badge. The demo environment banner discloses the simulated marketplace on every page while demo mode is on; the only captions are "Sample review", "Simulated" (amounts of demo contracts, milestones and payment records) and "Sample profile". Admin pages show the demo badge and can filter demo records. Marketing pages never use demo data as evidence.

## Commands

Start the local development database first (`pnpm db:dev`; MongoDB on 127.0.0.1:27018 with data in `.data/`), then prepare it once with `pnpm db:init` (indexes, taxonomy, settings and the development marker the guards need).

| Command | What it does |
| --- | --- |
| `pnpm demo:seed` | Creates the initial seed. Refuses when a complete seed already exists. |
| `pnpm demo:seed --freelancers 100 --clients 30 --jobs 120 --proposals 400 --contracts 50 --reviews 50 --messages 600 --portfolio-projects 120 --notifications 200` | A smaller seed. Flags may be given as `--name N` or `--name=N`; `--seed N` and `--anchor YYYY-MM-DD` are optional. |
| `pnpm demo:generate --jobs 50 --freelancers 10 --clients 5` | Adds a batch of new clients, freelancers and jobs, with proposals from new and existing demo freelancers. |
| `pnpm demo:verify` | Runs the integrity checks and prints a report. Read-only. |
| `pnpm demo:reset --yes` | Deletes every demo record (see Resetting). Without `--yes` it does nothing. |

Every command prints the database target first, then progress and a summary table. Exit codes: 0 on success, 1 on a failure or a failed check, 2 when the database target is refused.

Quantities must make a coherent data set: jobs need clients, proposals need jobs and freelancers (one proposal per freelancer and job), each contract needs its own job and proposal, at most two reviews per contract, at most three portfolio projects per freelancer, and at most as many notifications as proposals and contracts together. Invalid quantities are refused before anything is written.

A seed writes in batches of 1,000 documents (`insertMany` with `ordered: false`); the default seed finishes in well under a minute on a development machine. While a batch runs its `demoMetadata` status is SEEDING, then COMPLETE, or FAILED with the error. A failed batch removes what it wrote. Only one batch runs at a time; a batch whose process stopped (no progress for ten minutes) is marked failed and cleaned up by the next seed, generate or reset.

## Admin page

`/admin/demo-data` (permission `admin.demo.manage`) shows the demo records by type, the recent batches, demo mode and the sample account settings (whether sample sign-in is on, with a link to `/admin/settings`; where the sample password comes from, "Derived on the server" or "Set by DEMO_SHOWCASE_PASSWORD", never the password itself; and whether each account exists), and the tools:

- **Seed demo data**: only while no complete seed exists. Runs in the background; the page shows its progress and refreshes itself until it finishes.
- **Generate more**: jobs, freelancers and clients for an additional batch (up to 2,000, 1,000 and 500 from the page; larger batches with `pnpm demo:generate`).
- **Run checks**: the integrity report.
- **Reset demo data**: asks for confirmation; the admin types `RESET DEMO DATA`.
- **Repair sample accounts** (Super Admin only, permission `admin.settings.manage`): sets the sample accounts' login to the password the server currently derives, for example after `BETTER_AUTH_SECRET` changed.
- **Sign out all sample accounts** (Super Admin only, asks for confirmation): ends every session of both sample accounts at once, without changing the setting.

Every operation is recorded in the audit log (`demo.seed_started`, `demo.seed`, `demo.generate_started`, `demo.generate`, `demo.verify`, `demo.reset`, `demo.showcase_repaired`, `demo.showcase_signed_out`). The page is read-only during a support view.

## Production-data guards

Demo data must never be written to or deleted from a production database (§27):

- `seedDemoData`, `generateAdditionalDemoData` and `resetDemoData` (and preparing a batch for the admin page) call `assertSafeForDestructiveOperation()` from `src/server/db/safety.ts` as their first statement. It refuses when the server runs in production mode, when the database is not on this machine, when the database is marked as production, and when the database is not marked as a development database (`pnpm db:init` marks the local one). Vitest's temporary test databases are allowed.
- `scripts/demo.ts` calls `guardScriptTarget("demo:<command>", { remoteAllowed: false })` from `scripts/lib/target.ts` before connecting, for every command, so no command reaches a remote database.
- The admin page calls `checkDestructiveOperationSafety()`. When it refuses, the page shows "Demo data tools are disabled on this database: <reason>" instead of the seed, generate and reset tools. The integrity checks stay available because they only read.

There is no flag, setting or environment variable that bypasses these checks.

## Showcase accounts

Two labelled demo accounts can sign in, so a visitor can see FORGE from the inside:

- `showcase.freelancer@demo.forge.invalid` (Meera Iyer, freelancer)
- `showcase.client@demo.forge.invalid` (Kabir Malhotra, client at a fictional logistics company)

Every initial seed (`pnpm demo:seed` or **Seed demo data**) that creates at least one freelancer and one client creates both, through Better Auth, so they have a real password login. They are the only demo accounts with one (`users.isShowcase`).

### What a visitor sees

When the quantities leave room (the default seed does; so does a seed of 16 freelancers, 4 clients, 24 jobs, 80 proposals, 20 contracts and 10 reviews), the seed pins the showcase accounts' history so both dashboards hold every state. The pinned records count towards the requested totals.

- Sample freelancer: a complete profile with four portfolio projects (everything except a photo: demo accounts never get one), proposals in every state (submitted, shortlisted, accepted, rejected, withdrawn), one offer waiting for an answer, three active projects (one milestone approved and paid outside FORGE with the next submitted for review, one with changes requested, one in progress), two completed projects reviewed by both sides, simulated earnings confirmed and in review, saved jobs, at least three conversations with two unread, and notifications.
- Sample client: a company profile, two open jobs with proposals to review (at least three of them shortlisted), a closed job, two active projects with a milestone waiting for review (one of them with the sample freelancer), a completed project reviewed by both sides, at least three conversations with two unread, and notifications.

`tests/integration/demo/showcase.test.ts` checks these states. A smaller seed still creates the accounts, with whatever history fits.

### Password

By default nobody chooses, stores or sees the sample password: the server derives it from `BETTER_AUTH_SECRET` (HMAC-SHA256 keyed with the secret over a fixed label per account, encoded as base64url; `showcasePassword()` in `src/server/seed/showcase.ts`), so the seed and the server compute the same password from the same environment. Only Better Auth's hash is stored. The password is never written in plain text, logged, printed, returned by an action or sent to the browser: the sign-in button names the account and the server signs in through Better Auth.

`DEMO_SHOWCASE_PASSWORD` (optional, at least 12 characters) overrides the derived password. Automated tests use it to sign in through the ordinary form; leave it unset otherwise.

If the password the server computes no longer matches the stored hash (because `BETTER_AUTH_SECRET` changed, or `DEMO_SHOWCASE_PASSWORD` was set, changed or removed after the seed), sample sign-in repairs itself: when Better Auth answers that the password does not match, `signInAsShowcaseAction` sets that account's login to the current password and tries once more (audit `demo.showcase_repaired`, reason `sign_in`). A Super Admin can repair both accounts from the admin page (**Repair sample accounts**, reason `admin`).

### Signing in

Visitors sign in from the panel on `/login` ("Explore with a sample account"). The panel and `signInAsShowcaseAction` work only while both of these hold:

- `features.showcaseLogins` is on in `/admin/settings` (off by default);
- the accounts exist.

Sign-ins are rate limited per visitor and per account and recorded in the audit log (`demo.showcase_sign_in`; refusals `demo.showcase_sign_in_failed`). Better Auth's session hook refuses any demo account that is not a showcase account, and showcase accounts while the setting is off.

### Signing out

Sample accounts are signed out at once, never left to session expiry or the 300-second session cookie cache:

- Turning **Showcase sign-ins** off in `/admin/settings` deletes every session of both accounts in the same transaction as the settings change, and records `demo.showcase_signed_out` with the number of sessions ended (reason `showcase_logins_off`).
- While the setting is off, the server treats a showcase account as signed out on every request, even if a session were left: pages send the visitor to `/login`, server actions refuse as unauthenticated and API routes answer 401.
- **Sign out all sample accounts** on the admin page (Super Admin) ends every sample session without changing the setting (`demo.showcase_signed_out`, reason `admin`).
- A reset deletes the accounts with their sessions and logins.

`tests/e2e/smoke/showcase-sign-in.spec.ts` checks this end to end on desktop and mobile.

### Activity after the seed

What a visitor does in a sample account (a message, a proposal, a review) goes through the ordinary services, so it is stored as demo data (`isDemo: true`, because the account is a demo account) without a batch id. The integrity checks accept such records when they are newer than the batch that created the showcase accounts, and a reset deletes them with every other demo record.

## Disabling demo mode

Demo mode (`features.demoMode`, on by default) is a platform setting in `/admin/settings`. While it is off:

- public listings, search and directories exclude demo records;
- the demo environment banner and the simulated-marketplace notes on pricing and membership pages are not shown;
- the demo records stay in the database, labelled, until they are reset.

Turn showcase sign-in off as well when demo mode is off, so nobody signs in to an account whose marketplace is hidden. Turning it off also signs the sample accounts out at once.

## Resetting

`pnpm demo:reset --yes`, or **Reset demo data** on the admin page, deletes:

- every document whose `isDemo` is exactly `true`, in every collection that can hold demo records;
- the Better Auth sessions and logins of demo accounts (the showcase accounts included);
- uploaded files owned by demo accounts (the stored objects and their records);
- real members' saved jobs that point at demo jobs, and real members' notifications about demo records.

It never deletes a real account, job, payment record, membership or anything else whose `isDemo` is not `true`. Batches are marked RESET (their history stays), the reset is recorded in the audit log, and the command prints the counts. A reset refuses to run while a batch is seeding. After a reset, `pnpm demo:seed` can run again.
