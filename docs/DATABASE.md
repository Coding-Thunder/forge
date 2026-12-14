# Database

FORGE uses MongoDB and nothing else. This page covers the databases FORGE may use, the local development replica set, preparing a database with `pnpm db:init`, the collections and their indexes, the production-data guards, and backups.

The binding rules are in [ARCHITECTURE.md](ARCHITECTURE.md) §7 (conventions), §8 (collections) and §27 (production data safety). Model files in `src/server/models` are the source of truth for fields and indexes.

## 1. Overview

- **Models.** One Mongoose 9 model per file in `src/server/models`. `src/server/models/registry.ts` imports them all and exports `ALL_MODELS` (33 models); `tests/integration/models/registry.test.ts` fails when a model file is missing from it.
- **Better Auth** uses the same database through the native MongoDB driver, with plural collection names. It shares the `users` collection with the app. Its client comes only from `getAuthMongoClient()` in `src/server/db/connect.ts`, which applies the same production-data guards as Mongoose (section 7), and the only way to Better Auth is `await getAuth()` (`src/server/auth/auth.ts`).
- **Connections.** `connectDB()` opens the Mongoose connection (pool of 10, 8-second server selection timeout) and is called at the start of every service function that touches the database. Better Auth gets its own client (pool of 5). Both are cached per process.
- **Replica set.** Multi-document operations run through `withTransaction()` (`src/server/db/transaction.ts`), and transactions need a replica set. On a standalone server FORGE runs those operations without a transaction and logs `db.transactions_unavailable`. Use a replica set everywhere: `pnpm db:dev` starts one, Vitest starts one, and production must be one (MongoDB Atlas clusters are).
- **Indexes.** Outside production, Mongoose builds missing indexes when it connects. Production servers never build indexes (`autoIndex` is off); `pnpm db:init` creates them.
- **Money** is stored as integer paise (`9900` is ₹99.00). Dates are stored as `Date`.

## 2. Databases FORGE may use

| Database | Location | Used by |
| --- | --- | --- |
| `forge` | `mongodb://127.0.0.1:27018/forge?replicaSet=rs0` (`pnpm db:dev`) | Development: `pnpm dev` and the CLI scripts |
| `forge_e2e` | the same server | The Playwright suite only. The URI is hard-coded in `tests/e2e/support/constants.ts`, and every run drops its collections and initializes it again. |
| `forge_test_<12 hex characters>` | a throwaway replica set that Vitest starts from the installed `mongod`, on a random loopback port | Vitest: one database per test file, dropped when the file finishes |
| the production database | known only to the hosting platform's secret store | The production server and the operator's production commands ([DEPLOYMENT.md](DEPLOYMENT.md#5-production-database-operator-only)) |

No other database is allowed. FORGE never uses port 27017: leave whatever runs there alone. Nobody working on the code opens `.env.prod`, which holds the production URI.

## 3. The development replica set

`scripts/dev-mongo.sh` runs a project-local MongoDB: one `mongod`, replica set `rs0`, bound to 127.0.0.1 only.

| Command | What it does |
| --- | --- |
| `pnpm db:dev` | Starts `mongod` on port 27018 (data in `.data/mongo`) if it is not running, initiates the replica set on first use, waits until the node is primary, then prints `ready: mongodb://127.0.0.1:27018/forge?replicaSet=rs0`. |
| `pnpm db:dev:status` | `running on port 27018 (pid …)` with the replica set name and whether the node is primary, or `not running`. |
| `pnpm db:dev:stop` | Shuts the server down cleanly. |

Files, all under the gitignored `.data/` folder:

| Path | Contents |
| --- | --- |
| `.data/mongo/` | Database files (both `forge` and `forge_e2e`) |
| `.data/mongo-27018.log` | The `mongod` log |
| `.data/mongo-27018.pid` | Process id used by `status` and `stop` |
| `.data/uploads/` | Files uploaded in development (`LOCAL_STORAGE_DIR`) |
| `.data/e2e-uploads/` | Files uploaded during E2E runs (emptied by every run) |

`pnpm db:dev` needs `mongod` and `mongosh` on your PATH (macOS: `brew tap mongodb/brew`, then `brew install mongodb-community mongosh`). `FORGE_MONGO_PORT` and `FORGE_MONGO_DIR` change the port and data directory, but the docs, `.env.local` and the E2E harness all assume port 27018.

To look at the data, connect with `mongosh "mongodb://127.0.0.1:27018/forge?replicaSet=rs0"`. Change data through the app, the services and the scripts, not by hand: the services keep counters, statuses and audit records consistent.

### Starting over with an empty development database

Everything in the development database can be rebuilt. Stop anything that uses it (your `pnpm dev`), then move the data folder aside rather than deleting it:

```bash
pnpm db:dev:stop
mv .data/mongo ".data/mongo-old-$(date +%Y-%m-%d)"
pnpm db:dev
pnpm db:init
pnpm admin:bootstrap --email you@example.com --name "Your Name"
pnpm demo:seed   # optional
```

This also removes `forge_e2e`; the next E2E run creates it again. To remove only the demo data, use `pnpm demo:reset --yes` instead ([DEMO-DATA.md](DEMO-DATA.md)).

## 4. Preparing a database: `pnpm db:init`

`scripts/db-init.ts` prepares the database that `MONGODB_URI` and `MONGODB_DB_NAME` point at. It prints the target first (credentials never appear), for example:

```text
[db:init] database: mongodb://127.0.0.1:27018/forge (local)
```

On a **local** database (every host loopback) it:

1. marks the database as a development database (see [section 7](#7-production-data-guards-and-markers));
2. closes extra open membership checkouts written before the `one_open_membership_checkout` index existed: for each member with more than one, the newest stays open and the older ones become `FAILED` ("Replaced by a newer checkout."), as starting a new checkout does ([RAZORPAY.md](RAZORPAY.md) §5.1);
3. makes every model's indexes match its schema exactly: creates missing ones and drops ones the schema no longer defines;
4. creates the missing indexes on Better Auth's collections (section 6), never dropping or changing one;
5. inserts the categories and skills from `src/server/taxonomy-data.ts` whose slug does not exist yet (existing entries are never changed);
6. creates the platform settings document with its defaults if there is none;
7. removes the retired free and premium plan limits from the settings document and adds the member limits if they are missing.

It logs JSON lines (`db_init.target`, `db_init.indexes_changed` for each model whose indexes changed, `db_init.auth_indexes_created` when it created Better Auth indexes, and `db_init.complete` with the counts, including `extraOpenCheckoutsClosed`, `authIndexesCreated` and `authIndexesPresent`). It is safe to run again; run it after pulling changes to the models.

If a local database has no environment marker but already holds accounts that are not demo accounts, it could be a copy of production, so `db:init` refuses to mark it. If it really is your development database, run `pnpm db:init --confirm-development-database` once.

On a **remote** database it runs only for the operator of a production deployment, with `--allow-remote` and `NODE_ENV=production`. There it marks the database as production, does step 2, creates missing indexes and never drops any (it logs the extra ones it kept), and does steps 4 to 7 above. See [DEPLOYMENT.md](DEPLOYMENT.md#5-production-database-operator-only). Exit codes: 0 on success, 1 on failure, 2 when the target is refused.

## 5. Collections

"Demo" marks collections whose documents carry `isDemo` and `demoBatchId`, so labelled demo records can live beside real ones and be removed by a reset ([DEMO-DATA.md](DEMO-DATA.md)). "Soft delete" marks collections that use `deletedAt` instead of removing documents.

### Accounts, security and platform

| Collection | Holds | Demo | Notes |
| --- | --- | --- | --- |
| `users` | Accounts: name, email, email verification, role, status, username, onboarding progress, notification preferences | yes | Shared by Better Auth and the app. Soft delete. Password hashes are never stored here. |
| `sessions` | Better Auth sessions | | Managed by Better Auth. The app reads them only to revoke sessions. |
| `accounts` | Better Auth sign-in methods, including password hashes (`providerId: "credential"`) | | Managed by Better Auth. Never selected by application code. |
| `verifications` | Better Auth email verification and password reset tokens | | Managed by Better Auth. |
| `rateLimits` | Better Auth's rate-limit counters (`storage: "database"`) | | Managed by Better Auth. |
| `rateLimitBuckets` | FORGE's own fixed-window rate-limit counters | | Expired buckets are removed by a TTL index. |
| `supportSessions` | Admins' audited, read-only support views of an account | | Kept for audit. |
| `auditLogs` | Append-only record of security-relevant and admin actions | | No update or delete path exists in code. |
| `notifications` | In-app notifications | yes | Deleted with their user. |
| `files` | Metadata of uploaded files; the bytes are in the storage driver under `key` | yes | |
| `emailOutbox` | One record per email attempt | | Bodies are kept for the development outbox; in production they are removed once an attempt finishes. |
| `platformSettings` | One document (`key: "global"`): prices, member limits, feature switches, billing and support details | | Changed in Admin → Settings. Uses a `version` field for optimistic concurrency. |
| `announcements` | Banners admins publish | | |
| `counters` | Named sequences such as `invoice-2026` | | Incremented atomically by `nextSequence()`. |
| `contactMessages` | Contact form submissions | | |
| `demoMetadata` | One record per demo seed or generate batch | | History stays after a reset. |
| `forgeMeta` | The environment marker | | Not a Mongoose model; see [section 7](#7-production-data-guards-and-markers). |

### Marketplace and work

| Collection | Holds | Demo | Notes |
| --- | --- | --- | --- |
| `categories` | Platform taxonomy | | Seeded by `db:init`; admins add more. Deactivated, never deleted. |
| `skills` | Skills, each in one category | | Seeded by `db:init`; slugs unique across categories. |
| `freelancerProfiles` | One profile per freelancer | yes | |
| `clientProfiles` | One company profile per client | yes | |
| `portfolioProjects` | Freelancers' work samples | yes | Soft delete. |
| `jobs` | Job posts | yes | Soft delete. |
| `proposals` | Proposals; one per job and freelancer | yes | |
| `jobInvitations` | Invitations to a job; one per job and freelancer | yes | |
| `savedJobs` | Bookmarks; one per user and job | yes (copied from the job) | |
| `contracts` | Contracts created from accepted proposals | yes | |
| `milestones` | Ordered steps of a contract, with submission, approval and payment state | yes | |
| `reviews` | Reviews of completed contracts; one per contract and reviewer | yes | Soft delete. |
| `disputes` | Disputes raised by a contract party and resolved by an admin | yes | Real disputes are never deleted (audit trail). |
| `reports` | Reports of users, jobs, proposals, messages or reviews | yes | |
| `conversations` | Two-person conversations | yes | |
| `messages` | Messages in a conversation | yes | Soft delete. |

### Money

| Collection | Holds | Demo | Notes |
| --- | --- | --- | --- |
| `transactions` | Every payment, refund, off-platform record and payout record, with its Razorpay environment (`TEST`, `LIVE` or `NONE`) | yes | Razorpay order, payment and refund ids are unique when present. At most one open membership checkout per real member. |
| `subscriptions` | Membership records | yes | At most one non-demo record per user. |
| `invoices` | Invoices for captured payments, numbered `FORGE-YYYY-000001` | yes | One per transaction. |
| `withdrawals` | Freelancers' payout requests | yes | Payout details are stored encrypted (AES-256-GCM, key derived from `BETTER_AUTH_SECRET`). Real requests are never deleted (financial records). |
| `webhookEvents` | Received Razorpay webhooks, deduplicated on the event id | | Only a hash of the payload is stored. |

`auditLogs`, `emailOutbox`, `webhookEvents`, `supportSessions` and `notifications` have no automatic expiry and grow over time.

## 6. Indexes

Defined in the model files and applied by `pnpm db:init`. Every collection marked "Demo" above also has an index on `isDemo`.

| Collection | Indexes |
| --- | --- |
| `users` | `email` (unique); `username` (unique where it is a string); `{ role, status }`; `{ isDemo, createdAt: -1 }` |
| `auditLogs` | `{ createdAt: -1 }`; `{ actor, createdAt: -1 }`; `{ targetUser, createdAt: -1 }`; `{ action, createdAt: -1 }` |
| `notifications` | `{ user, readAt, createdAt: -1 }`; `{ user, createdAt: -1 }` |
| `supportSessions` | `{ admin, endedAt }`; `{ targetUser, startedAt: -1 }` |
| `rateLimitBuckets` | `key` (unique); `expiresAt` (TTL, documents removed when they expire) |
| `files` | `key` (unique); `{ owner, createdAt: -1 }`; `{ "contexts.type", "contexts.id" }` |
| `emailOutbox` | `{ createdAt: -1 }`; `{ to, createdAt: -1 }`; `{ status, createdAt }` |
| `categories` | `slug` (unique); `{ isActive, order }` |
| `skills` | `slug` (unique); `{ category, name }` |
| `freelancerProfiles` | `user` (unique); text index `freelancer_profile_text` on `headline` (weight 5) and `bio` (weight 1); `skills`; `{ primaryCategory, ratingAvg: -1 }`; `{ visibility, isDemo }` |
| `clientProfiles` | `user` (unique) |
| `portfolioProjects` | `{ freelancer, createdAt: -1 }` |
| `jobs` | `slug` (unique); text index `job_text` on `title` (weight 10) and `description` (weight 2); `{ status, "moderation.status", publishedAt: -1 }`; `{ category, status, publishedAt: -1 }`; `{ skills, status }`; `{ client, status, createdAt: -1 }`; `{ budgetType, budgetMax }`; `{ isDemo, status }` |
| `proposals` | `{ job, freelancer }` (unique); `{ freelancer, status, createdAt: -1 }`; `{ job, status, createdAt: -1 }`; `{ client, status }` |
| `jobInvitations` | `{ job, freelancer }` (unique); `{ freelancer, status, createdAt: -1 }`; `{ client, createdAt: -1 }`; `{ status, expiresAt }` |
| `savedJobs` | `{ user, job }` (unique); `{ user, createdAt: -1 }`; `job` |
| `contracts` | `{ client, status, createdAt: -1 }`; `{ freelancer, status, createdAt: -1 }`; `job`; `proposal` |
| `milestones` | `{ contract, order }` |
| `reviews` | `{ contract, reviewer }` (unique); `{ reviewee, createdAt: -1 }` |
| `disputes` | `contract`; `{ status, createdAt: -1 }` |
| `reports` | `{ status, createdAt: -1 }`; `{ targetType, targetId }`; `{ reporter, createdAt: -1 }`; `{ reporter, targetType, targetId }` (unique among OPEN reports) |
| `conversations` | `participantKey` (unique); `{ participants, lastMessageAt: -1 }` |
| `messages` | `{ conversation, createdAt: -1 }` |
| `transactions` | `{ user, createdAt: -1 }`; `{ kind, status, environment, capturedAt }`; `razorpayOrderId`, `razorpayPaymentId` and `razorpayRefundId` (each unique where it is a string); `{ status, createdAt }`; `{ "refs.milestone", kind }`; `refundOf`; `{ counterparty, kind, status }`; `one_open_membership_checkout`: `user` (unique among real membership checkouts that are `CREATED` or `PENDING`); `{ "review.resolvedAt", "review.flaggedAt": -1 }` (only payments flagged for review) |
| `subscriptions` | `user` (unique among non-demo records); `{ user, status }`; `{ status, currentPeriodEnd }` |
| `invoices` | `number` (unique); `transaction` (unique); `{ user, issuedAt: -1 }` |
| `withdrawals` | `{ freelancer, createdAt: -1 }`; `{ status, createdAt: -1 }` |
| `webhookEvents` | `eventId` (unique); `{ receivedAt: -1 }` |
| `platformSettings` | `key` (unique) |
| `announcements` | `{ isActive, startsAt: -1 }` |
| `demoMetadata` | `batchId` (unique); `{ startedAt: -1 }`; `lock` (unique where it is a string, so only one batch runs at a time) |
| `contactMessages` | `{ status, createdAt: -1 }` |
| `counters` | only `_id` (the sequence name) |

The unique indexes enforce integrity rules: one proposal per job and freelancer, one review per contract and reviewer, one membership record per real user, one open membership checkout per real member, one invoice per transaction, and each Razorpay order, payment, refund and webhook event recorded once. Services translate duplicate-key errors into a conflict message (the membership checkout replaces or reuses the open one instead, [RAZORPAY.md](RAZORPAY.md) §5.1).

`one_open_membership_checkout` is a partial index whose filter uses `$in`, which needs MongoDB 6.0 or later (MongoDB Atlas clusters and the local `mongod` are newer). After pulling these index changes, run `pnpm db:init` again; on production the operator runs it as part of the release ([DEPLOY-TELOSFORGE.md](DEPLOY-TELOSFORGE.md)).

Better Auth's own collections have no FORGE model. `db:init` creates their indexes (`ensureAuthIndexes()` in `src/server/auth/indexes.ts`), so a database has them before the first sign-in whatever the app's database user may do:

| Collection | Index | Keys | Unique | Used for |
| --- | --- | --- | --- | --- |
| `sessions` | `sessions_token_uidx` | `token` | yes | Reading the session of every request |
| `sessions` | `sessions_userId_idx` | `userId` | | Listing and revoking a user's sessions |
| `accounts` | `accounts_userId_idx` | `userId` | | A user's sign-in methods (password checks and changes) |
| `accounts` | `accounts_providerId_accountId_idx` | `providerId`, `accountId` | | Looking up an account by provider and account id (FORGE's addition) |
| `verifications` | `verifications_identifier_idx` | `identifier` | | Email verification and password reset tokens |
| `rateLimits` | `rateLimits_key_uidx` | `key` | yes | Better Auth's rate-limit counters |

- Every name except `accounts_providerId_accountId_idx` is the one Better Auth 1.7's MongoDB adapter gives the index it also creates by itself when it starts, so both always mean the same index; `tests/integration/auth/better-auth-indexes.test.ts` fails if the installed Better Auth creates a different set. FORGE's addition follows the same naming rule.
- An existing index with the same keys and options counts as present, whatever its name. `db:init` never drops or changes one: when an index with the same name or keys has other options, or existing documents break a unique index, it stops with a message naming the index (never the values) and leaves the data as it is.
- `users` is not listed: its `email` index belongs to the user model and is synced with the other model indexes.
- Tested by `tests/integration/db/auth-indexes.test.ts`.

## 7. Production-data guards and markers

Owner decision (2026-12-11, ARCHITECTURE.md §27): demo seeding, resets and other destructive operations must never reach a production database. The guards live in `src/server/db/safety.ts`, `src/server/db/target.ts`, `src/server/db/connect.ts` and `scripts/lib/target.ts`. Never weaken, bypass or mock them outside their own tests (`tests/unit/db/safety.test.ts`, `tests/integration/db/safety.test.ts`).

### The environment marker

Every database carries one document in the `forgeMeta` collection:

```js
{ _id: "environment", environment: "development" | "production", setAt: Date, setBy: string }
```

| Who | What it does |
| --- | --- |
| `pnpm db:init` on a local database | Marks it `development`. |
| The E2E global setup | Marks `forge_e2e` `development` before resetting it. |
| A production server at startup | Marks an unmarked database `production`; refuses to start against a database marked `development`. |
| `pnpm db:init --allow-remote` (operator) | Marks the production database `production`. |

A `production` marker is permanent: FORGE code can never change it back. So even a production database reached through a tunnel on `localhost` stays protected. A `development` marker can only be set on a loopback database.

### Connection rules

Every process except a real production server (`NODE_ENV=production` without `FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION`) follows two rules, for Mongoose and for Better Auth's client, with no override:

1. Before any connection opens, every host in `MONGODB_URI` must be a loopback address (127.0.0.0/8, `localhost` or `::1`). `mongodb+srv://` is never local.
2. A database whose marker is `production` is refused.

Better Auth's client applies both rules itself: `getAuthMongoClient()` checks the host before creating the client and reads the marker through that client before handing it out, and `getAuth()` awaits it. So no Better Auth entry point (the auth route, session reads, server actions, scripts) depends on `connectDB()` having run first. A refused client is closed and not cached; the next call checks again (`tests/integration/db/auth-client-safety.test.ts`).

### Destructive operations

`assertSafeForDestructiveOperation(operation)` runs first in every operation that wipes or bulk-writes data: demo seed, generate and reset, the E2E database reset, and the Vitest database cleanup. It refuses (throws `ProductionSafetyError`) unless all of these hold:

- the process is not a real production server;
- every host of the live connection is a loopback address;
- the database is marked `development` (or, under `NODE_ENV=test` only, it is a `forge_test_*` Vitest database).

There is no flag, setting or environment variable that bypasses it. The admin demo-data page uses the non-throwing form, `checkDestructiveOperationSafety()`, to explain why its tools are disabled ("Demo data tools are disabled on this database: …").

### Script guard

Every CLI script calls `guardScriptTarget()` before it connects. It prints the target without credentials and exits with code 2 when the target is refused.

| Scripts | Non-local database |
| --- | --- |
| `demo:seed`, `demo:generate`, `demo:reset`, `demo:verify` | Always refused, whatever flags are given. |
| `db:init`, `admin:bootstrap`, `maintenance:run` | Refused unless both `--allow-remote` and `NODE_ENV=production` are given. That path exists only for the owner's production deployment, run by the operator from a trusted machine; no agent or automated workflow uses it. |

Connection strings are never printed or logged: `formatDatabaseTarget()` keeps only the scheme, hosts and database name. Shell variables override `.env.local`, so never export a production `MONGODB_URI` in a development shell (the loopback rule refuses it anyway).

## 8. Backups and restore

### Development

The development database is disposable: `pnpm db:init`, `pnpm admin:bootstrap` and `pnpm demo:seed` rebuild it, and the demo generator gives the same content for the same seed and anchor. Back it up only to keep data you created by hand. MongoDB Database Tools (`mongodump`, `mongorestore`) do the job:

```bash
# Back up the development database (and copy .data/uploads if you need the files)
mongodump --uri "mongodb://127.0.0.1:27018/?replicaSet=rs0" --db forge --out ".data/backups/$(date +%Y-%m-%d)"

# Restore it. --drop replaces each collection in the development database with the backup's copy.
mongorestore --uri "mongodb://127.0.0.1:27018/?replicaSet=rs0" --nsInclude "forge.*" --drop ".data/backups/<date>"
```

The backup includes `forgeMeta`, so a restored development database stays marked `development`.

### Production

- Use the database provider's managed backups (with MongoDB Atlas: continuous cloud backup or scheduled snapshots) and turn them on before launch. Practise a restore into a separate cluster once.
- Back up uploaded files as well: `files` records point at objects in the bucket. Turn on bucket versioning or the provider's backups so a database restore and the files stay consistent.
- To restore: restore into a new cluster or database, check it, then point `MONGODB_URI` and `MONGODB_DB_NAME` (hosting secrets) at it and redeploy. The restored data keeps its `production` marker. Afterwards the operator can run `NODE_ENV=production pnpm db:init --allow-remote` to add any missing indexes.
- Never restore production data into the development database or onto a developer machine. It holds real people's personal data, and development processes refuse a database marked `production` anyway.
