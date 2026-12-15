# Demo data

FORGE can show a marketplace of labelled samples: sample freelancers, clients, jobs and the activity between them, so the product looks lived-in from the first visit while staying honest about what is real. The public word for them is always "sample"; "demo" is the word in code and on admin pages. There are two generators: the development seed (`pnpm demo:seed` and the admin page), which runs only on a local development database, and the production sample seed (`pnpm marketplace:seed-production`), which inserts the sample marketplace telosforge.in launches with (owner decision 2026-12-15). This document describes what they create, how samples are kept apart from real records and labelled, the commands and the admin page, the production-data guards, the production sample marketplace, the two showcase accounts (development databases only), and how to switch samples off, retire them or remove development demo data.

Code: `src/server/seed/**` (service and generator), `scripts/demo.ts` (development command line), `scripts/seed-production.ts` and `src/server/seed/production.ts` (production sample seed), `src/app/admin/demo-data/**` and `src/components/demo/**` (admin page and showcase sign-in), `src/server/actions/demo.ts` (server actions), `src/components/marketplace/sample-copy.ts` (every public sample label and notice). Rules: `docs/ARCHITECTURE.md` §17 (demo versus production data), §22 (interfaces), §27 (production-data guards) and §28 (telosforge.in).

## What is generated

An initial development seed creates these records by default (every number can be changed on the command line). The production sample seed creates the same main quantities, fixed, without notifications and without anything financial ([Production sample marketplace](#production-sample-marketplace)).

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
- The writing varies. Each batch counts the job titles, job openings, headlines, portfolio titles and review comments it has used, and every pick prefers the variant used least so far (`src/server/seed/variety.ts`): an open job takes a title no other open job of the batch uses while variants remain, a title that contradicts the job (work that continues on a job that does not, a limited term on long-term work, or experience an entry-level job does not ask for) comes last, a freelancer's portfolio never repeats a title, and a headline is one no other freelancer of the batch has while patterns remain. Every job template has five opening paragraphs (the excerpt on its card); an open job takes the one the fewest open jobs use, and an entry-level job never one that asks for experience, so in a full seed no opening appears on more than five open jobs. A job lists part of its template's work, deliverables and requirements, leaves out requirements that ask for experience on an entry-level job, and speaks in its client's voice ("What I'm looking for" from a person hiring for themselves, "What we're looking for" from a company). The count is per batch, so an additional batch (`demo:generate`) can repeat what an earlier batch used. Each pick makes one random draw, so the same seed still gives the same content.
- Profiles agree with their role. A freelancer's role ("Bookkeeper", "UI/UX designer") is picked first and steers the skills and portfolio (`src/server/seed/content/role-skills.ts`): skills that fit the role come first, a skill foreign to it appears only where one of the profile's portfolio projects uses it, and the headline and bio name the fitting skills, written in lower case mid-sentence unless they are names (React, Tally). A job that names a head count goes only to a client of that size.
- Demo memberships are prepaid monthly or annual periods with a `SUBSCRIPTION_PAYMENT` record (provider `MANUAL`, environment `NONE`, note "Demo record"). They never grant access (demo accounts get demo access from `user.isDemo`), never count as revenue, and never get an invoice.

### Integrity checks

`pnpm demo:verify` and **Run checks** on the admin page run these read-only checks (`src/server/seed/verify.ts`), and so does `pnpm marketplace:seed-production --verify-only`. When the database holds a production sample batch, a tenth check runs too: "Production sample has no logins or payments" (its accounts cannot sign in and none is marked verified; the batch has no memberships, payment records, invoices, withdrawals or notifications, and its milestones are unpaid). A failed check lists up to five examples; `tests/integration/demo/verify.test.ts` breaks each rule in the table below on purpose and expects its check to fail.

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
- Demo accounts use the reserved `.invalid` domain: `first.last.1234@demo.forge.invalid`. Sign-up refuses `.invalid` addresses ("Use an email address that can receive mail."), so no real account can take one. Demo accounts are onboarded and active and have no password or other login, so nobody can sign in as them; the development seed marks their emails verified, the production sample seed does not. The only accounts with a login are the two showcase accounts of the development seed (below).
- Real accounts cannot act on demo records (apply, save, invite, message, hire, review, report); the services refuse with `DemoRestrictedError` ("This is a sample that shows how FORGE works. You can browse it, but you can't act on it.") and the interface puts a note in place of the action, for example "This is a sample listing that shows how FORGE works, so it can't receive proposals." Showcase accounts can act only on demo records ("This is a sample account, so it can only act on samples.").
- Staff moderation is the one exception: real (non-demo) admins and super admins moderate samples like real records (`assertCanModerate` in `src/server/security/demo-guard.ts`): they remove or restore a job, a review or a portfolio project, and suspend, ban or reactivate a sample client or freelancer. Payments, refunds, withdrawals, memberships, disputes, roles, sessions and support view keep the realm rule. See [Retiring samples](#retiring-samples).
- Genuine listings come first: every marketplace listing and sort ranks genuine records before samples (`genuineFirst` in `src/server/services/marketplace/listing.ts`).
- Analytics count either genuine records or sample records, never both: the admin overview switches between "Genuine" and "Sample data". A job, proposal, contract or membership counts as genuine only when it is not a demo record and every account and job it references is genuine (`src/server/services/analytics/genuine.ts`). The "Marketplace inventory" panel on the overview is the only place that shows both, side by side under "Genuine" and "Sample", never added together. Demo memberships and payment records never involve a real account.
- Presentation follows §17. Every sample carries its own label wherever it is shown: "Sample" on cards, "Sample listing" on a job's page, "Sample profile" on a freelancer's profile, "Sample client" next to the client and "Sample review" on reviews, with the tooltip "A sample that shows how FORGE works. Not a real person, job or transaction." The money of a sample account says "Sample amounts. No money moved." Admin pages mark samples with a "Sample" badge (the DemoBadge component) and can filter them ("Genuine records only" by default, "Sample records only", "Genuine and sample records"). Marketing pages never use demo data as evidence.
- The disclosures follow the data. While "Show demo data" is on and the database holds a complete batch, every page starts with the sample notice, "Most profiles and jobs on FORGE are samples that show how it works. They're marked “Sample” and can't be applied to, hired, messaged or paid." with a "Learn more" link to `/about#sample-content` (visitors can hide it for the rest of their browser session); the note before every purchase (on /pricing, in the checkout panel and in the setup wizard's membership step) is titled "Most listings are samples right now"; and /about ("Sample profiles and jobs"), /terms and /privacy explain sample content. "Most" applies while samples outnumber genuine records among the open public jobs or among the listed freelancer profiles; once genuine listings lead in both, the texts say "Some" ("Some listings are samples"); once no sample job or profile is listed, none of them shows. Each server recounts the share at most once a minute.

## Commands

These commands work only on the local development database. The production sample seed has its own command ([Production sample marketplace](#production-sample-marketplace)).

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

`/admin/demo-data` (permission `admin.demo.manage`) shows the demo records by type, the recent batches, "Show demo data" and the sample account settings (whether "Showcase sign-ins" is on, with a link to `/admin/settings`; where the sample password comes from, "Derived on the server" or "Set by DEMO_SHOWCASE_PASSWORD", never the password itself; and whether each account exists), and the tools:

- **Seed demo data**: only while no complete seed exists. Runs in the background; the page shows its progress and refreshes itself until it finishes.
- **Generate more**: jobs, freelancers and clients for an additional batch (up to 2,000, 1,000 and 500 from the page; larger batches with `pnpm demo:generate`).
- **Run checks**: the integrity report.
- **Reset demo data**: asks for confirmation; the admin types `RESET DEMO DATA`.
- **Repair sample accounts** (Super Admin only, permission `admin.settings.manage`): sets the sample accounts' login to the password the server currently derives, for example after `BETTER_AUTH_SECRET` changed.
- **Sign out all sample accounts** (Super Admin only, asks for confirmation): ends every session of both sample accounts at once, without changing the setting.

Every operation is recorded in the audit log (`demo.seed_started`, `demo.seed`, `demo.generate_started`, `demo.generate`, `demo.verify`, `demo.reset`, `demo.showcase_repaired`, `demo.showcase_signed_out`). The page is read-only during a support view.

On a database marked production the page only reads. It says "Demo data tools are disabled on this database: the server is running in production mode" in place of the seed, generate and reset tools, and shows a "Sample marketplace" card with the production batch (Batch, Status, Sample records, Runs, Started, Finished): "Not seeded yet. …" before the seed, and once it is complete, "Seeded with pnpm marketplace:seed-production. Running it again changes nothing. Show demo data can be turned on in platform settings from a minute after it finished." The sample accounts show as "Not created on production: sample sign-in accounts exist only on development databases", and **Run checks** still works because it only reads.

## Production-data guards

The development demo tools never write to or delete from a production database (§27). The only command that writes samples there is the insert-only production sample seed, which has its own guard (below). The development tools' guards:

- `seedDemoData`, `generateAdditionalDemoData` and `resetDemoData` (and preparing a batch for the admin page) call `assertSafeForDestructiveOperation()` from `src/server/db/safety.ts` as their first statement. It refuses when the server runs in production mode, when the database is not on this machine, when the database is marked as production, and when the database is not marked as a development database (`pnpm db:init` marks the local one). Vitest's temporary test databases are allowed.
- `scripts/demo.ts` calls `guardScriptTarget("demo:<command>", { remoteAllowed: false })` from `scripts/lib/target.ts` before connecting, for every command, so no command reaches a remote database.
- The admin page calls `checkDestructiveOperationSafety()`. When it refuses, the page shows "Demo data tools are disabled on this database: <reason>" instead of the seed, generate and reset tools. The integrity checks stay available because they only read.

The production sample seed does not call `assertSafeForDestructiveOperation()`, which keeps refusing production: it only inserts, updates nothing but its own batch record and deletes nothing. `scripts/seed-production.ts` calls `guardScriptTarget("marketplace:seed-production", { remoteAllowed: true })` (a non-local database needs `--allow-remote` and `NODE_ENV=production`), connects, and then calls `assertProductionSeedTarget()`: `--confirm-database` must name the connected database, a production process seeds only a database marked production, and any other process seeds only a local database marked development (a rehearsal) or, under Vitest, its own throwaway `forge_test_*` database. Details: [DATABASE.md](DATABASE.md#the-production-sample-seed).

There is no flag, setting or environment variable that bypasses these checks.

## Production sample marketplace

Owner decision 2026-12-15: telosforge.in launches with a populated marketplace of labelled sample records. `pnpm marketplace:seed-production` inserts them once into the production database. Only the operator runs it there, from a trusted machine, after the owner's explicit authorization; agents and automated workflows never do. The procedure, with what each command prints, is in [DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §6, and its messages are explained in [TROUBLESHOOTING.md](TROUBLESHOOTING.md) §8.

### What it inserts

One batch: a `demoMetadata` document of kind `SEED` with profile `PRODUCTION` and an id such as `prod-seed-20261215T103000Z-1a2b3c` (the start time in UTC and six random hex characters). Every record carries `isDemo: true` and the batch id. The quantities are fixed, and no flag changes them: 800 freelancer profiles, 200 client profiles, 1,000 portfolio projects, 1,000 jobs, 4,000 proposals, 500 contracts, 500 reviews and 5,000 messages. With the current release, the default categories and skills and seed 20261211, that makes 17,547 records: 1,000 accounts, those quantities, 333 job invitations, 960 saved jobs, 1,342 milestones and 912 conversations. The derived counts follow from the categories and skills and can change with a release; the dry run prints the plan of the release it runs.

Unlike the development seed, it creates:

- no showcase accounts and no login of any kind (no password, sign-in method or session), and no account marked verified;
- no education or certifications on profiles, because the catalogue names real institutions and issuers;
- no memberships, payment records, invoices, withdrawals or notifications, and every milestone stays unpaid.

### How it writes

- Dry run by default: it runs the checks, builds the sample world in memory and prints the plan and the next command, and writes nothing. `--yes --actor <super admin email>` seeds, `--verify-only` checks the stored batch, and `--confirm-database <name>` is always required. There are no flags for quantities, profiles or sample sign-in accounts.
- Insert only. It never updates a document other than its own batch record, never changes or deletes a real record and never writes the settings. The sample world is built around the emails, usernames, company names and job slugs that already exist.
- Before it claims the batch it runs these checks, each printed as `[passed]` or `[FAILED]`: "Indexes are built", "Show demo data is off" (on production "Showcase sign-ins" must be off too), "The taxonomy is ready", "No other demo data", "No real account uses the sample email domain", "No real record carries a demo batch id" and "The actor is an active super admin"; for a batch it resumes, also "The batch can be resumed". A failed check stops it before it writes anything. Then, before any sample record is written, "The world matches the first attempt" (it can fail only for a batch it resumes) and "No collisions with existing records" run; when one fails, a dry run refuses like the others, and `--yes`, which has claimed the batch by then, marks it FAILED.
- The batch becomes COMPLETE only when "Every planned record is stored" and every integrity check passes: the nine checks in [Integrity checks](#integrity-checks), plus "Production sample has no logins or payments", which confirms the list above.
- Resumable and idempotent. Once the batch is complete, a rerun writes nothing. A FAILED batch, or a run that sent no progress for 10 minutes, is resumed by the same command, which inserts only the missing records. The rebuilt world must equal the first attempt's (compared by digest). It changes with the release, the categories and skills, and real records that took a sample email, username, slug or company name; when it differs and part of the batch is stored, the run stops and deletes nothing. `--seed` and `--anchor` apply only to a new batch; a resumed batch keeps its own.
- One batch at most: two live production batches stop every run ("… there must be at most one. Nothing was changed. Stop and ask the owner.").
- Audit: `demo.production_seed` when a batch completes, `demo.production_seed_failed` when a run fails.

### Showing the samples

Nothing is shown while "Show demo data" is off. On a database marked production the server switches it on only once a complete production batch exists and at least 60 seconds after it finished: each server caches for up to a minute whether the database holds demo data, and the sample notices must show with the first sample. Earlier attempts are refused with "Show demo data stays off on this production database until the sample marketplace is seeded: the operator runs pnpm marketplace:seed-production first, then waits at least 60 seconds." or "The sample marketplace finished seeding less than a minute ago. Wait a minute, so every server shows the sample notices along with it, then turn on Show demo data." The rule applies only to a database marked production. "Showcase sign-ins" stays off there: production has no sample sign-in accounts.

### A rehearsal on the development database

Without `NODE_ENV=production`, the same command against the local development database is a rehearsal: the output says `mode: rehearsal`, and it writes the same kind of batch there. It needs:

- the local database prepared with `pnpm db:init` (it marks it development);
- no other demo data: run `pnpm demo:reset --yes` first;
- "Show demo data" off in `/admin/settings` (a development database starts with it on); "Showcase sign-ins" on is only a warning in a rehearsal;
- an active super admin in that database (`pnpm admin:bootstrap`).

```bash
pnpm marketplace:seed-production --confirm-database forge --actor <super admin email>
pnpm marketplace:seed-production --confirm-database forge --yes --actor <super admin email>
pnpm marketplace:seed-production --confirm-database forge --verify-only
```

`forge` is the database named in the development `MONGODB_URI`. Afterwards, `pnpm demo:reset --yes` deletes the rehearsal's records and marks its batch RESET, like any other demo batch.

## Showcase accounts

On a development database, two labelled demo accounts can sign in, so a visitor can see FORGE from the inside. Production has none: the production sample seed creates no showcase accounts, and "Showcase sign-ins" stays off there.

- `showcase.freelancer@demo.forge.invalid` (Meera Iyer, freelancer)
- `showcase.client@demo.forge.invalid` (Kabir Malhotra, client at a fictional logistics company)

Every initial seed (`pnpm demo:seed` or **Seed demo data**) that creates at least one freelancer and one client creates both, through Better Auth, so they have a real password login. They are the only demo accounts with one (`users.isShowcase`).

### What a visitor sees

When the quantities leave room (the default seed does; so does a seed of 16 freelancers, 4 clients, 24 jobs, 80 proposals, 20 contracts and 10 reviews), the seed pins the showcase accounts' history so both dashboards hold every state. The pinned records count towards the requested totals.

- Sample freelancer: a complete profile with four portfolio projects (everything except a photo: demo accounts never get one), proposals in every state (submitted, shortlisted, accepted, rejected, withdrawn), one offer waiting for an answer, three active projects (one milestone approved and paid outside FORGE with the next submitted for review, one with changes requested, one in progress), two completed projects reviewed by both sides, sample earnings confirmed and in review (marked "Sample amounts. No money moved."), saved jobs, at least three conversations with two unread, and notifications.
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

Demo mode (`features.demoMode`, the "Show demo data" switch under "Features" in `/admin/settings`) is on by default on a development database and off after `db:init` on a production database. Its description ends: "Turning it off hides every sample at once. Nothing shows while the database holds no sample data." While it is off:

- public listings, search and directories exclude demo records, and a sample job's or profile's own page no longer shows it to members (staff still see it);
- the sample notice on every page, the sample notes before every purchase and the sample-content sections of /about, /terms and /privacy are not shown;
- the demo records stay in the database, labelled. On a development database a reset removes them; on production nothing does, and switching it on again shows them again.

On production this switch is the rollback for the sample marketplace ([DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md) §10). The disclosures need both: the switch on and a complete batch in the database, so a database without one shows none of them even if the switch was left on.

On a development database, turn showcase sign-in off as well when demo mode is off, so nobody signs in to an account whose marketplace is hidden. Turning it off also signs the sample accounts out at once.

## Retiring samples

The About page tells visitors that samples are retired as genuine activity grows. Production has no command that deletes them, and the development reset refuses a production database. Samples give way in three ways:

- **On their own, as genuine listings grow.** Genuine listings always rank first. The notices say "Most" while samples outnumber genuine records among the open public jobs or among the listed freelancer profiles, "Some" once genuine listings lead in both, and disappear once no sample job or profile is listed.
- **One at a time, by staff.** A real admin or super admin moderates a sample like a real record. On the admin lists, the "Records" filter ("Sample records only") finds samples.
  - A sample job: Admin → Jobs, "Remove job"; it leaves every listing. "Restore" brings it back.
  - A sample review or portfolio project: on the sample account's page in Admin → Users, "Remove review" or "Remove project".
  - A sample client or freelancer: on its page in Admin → Users, which says "This is a sample account. You can suspend or ban it to hide it and its listings; other changes are turned off." Suspending: "The sample account disappears from the marketplace and its open jobs are paused." Banning: "The sample account disappears from the marketplace. Its jobs close, open proposals are withdrawn and invitations end." Reactivating: "The sample account appears in the marketplace again. Jobs paused or closed earlier stay that way."

  Each change is made on the seeded record itself and audited, and sample accounts are never notified. Nothing is deleted, so the insert-only seed never brings a removed sample back, and the integrity checks still pass afterwards (`tests/integration/demo/staff-moderation.test.ts`).
- **All at once.** Switch "Show demo data" off ([Disabling demo mode](#disabling-demo-mode)).

## Resetting

Resetting works only on a local development database; the guards refuse it on production, where samples are retired instead ([Retiring samples](#retiring-samples)). `pnpm demo:reset --yes`, or **Reset demo data** on the admin page, deletes:

- every document whose `isDemo` is exactly `true`, in every collection that can hold demo records;
- the Better Auth sessions and logins of demo accounts (the showcase accounts included);
- uploaded files owned by demo accounts (the stored objects and their records);
- real members' saved jobs that point at demo jobs, and real members' notifications about demo records.

It never deletes a real account, job, payment record, membership or anything else whose `isDemo` is not `true`. Batches are marked RESET (their history stays), the reset is recorded in the audit log, and the command prints the counts. A reset refuses to run while a batch is seeding. After a reset, `pnpm demo:seed` can run again.
