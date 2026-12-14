// What: collision-free test identities for E2E specs: unique emails and accounts per test, worker and run, and a per-test client IP (X-Forwarded-For).
// Inputs: the run id (E2E_RUN_ID, set once by the global setup), the Playwright TestInfo (worker index, test id) and a per-process counter.
// Outputs: emails on the reserved e2e.forge.test domain, passwords that satisfy the sign-up rules, display names, addresses in 198.18.0.0/15.
import { createHash, randomBytes } from "node:crypto";
import { E2E_EMAIL_DOMAIN } from "./constants";

export type AccountRole = "FREELANCER" | "CLIENT" | "ADMIN" | "SUPER_ADMIN";

export interface TestAccount {
  role: AccountRole;
  email: string;
  password: string;
  fullName: string;
}

/** The parts of Playwright's TestInfo the helpers need (kept structural so plain objects work in unit tests). */
export interface TestIdentity {
  workerIndex: number;
  testId: string;
  retry?: number;
  repeatEachIndex?: number;
}

let fallbackRunId: string | null = null;
let sequence = 0;

/** A short id for this test run: E2E_RUN_ID from the global setup, else one per process. */
export function currentRunId(): string {
  const fromSetup = process.env.E2E_RUN_ID?.trim().toLowerCase();
  if (fromSetup && /^[a-z0-9]{4,16}$/.test(fromSetup)) return fromSetup;
  fallbackRunId ??= newRunId();
  return fallbackRunId;
}

/** Base-36 time (seconds) plus 3 random characters: sortable and unique across runs. */
export function newRunId(now: number = Date.now()): string {
  return `${Math.floor(now / 1000).toString(36)}${randomBytes(2).toString("hex").slice(0, 3)}`;
}

function roleSlug(role: AccountRole): string {
  return role.toLowerCase().replace(/_/g, "-");
}

/**
 * e2e-<role>-<run>-w<worker>-<seq><rand>@e2e.forge.test
 *
 * The domain is recorded by the email outbox (see constants.ts), the run id
 * separates runs that share the database (E2E_SKIP_RESET=1), the worker index
 * separates parallel workers, and the per-process counter plus random
 * characters separate calls within a worker.
 */
export function uniqueEmail(role: AccountRole, identity: TestIdentity): string {
  sequence += 1;
  const random = randomBytes(2).toString("hex");
  return `e2e-${roleSlug(role)}-${currentRunId()}-w${identity.workerIndex}-${sequence}${random}@${E2E_EMAIL_DOMAIN}`;
}

const ROLE_NAMES: Record<AccountRole, string> = {
  FREELANCER: "Freelancer",
  CLIENT: "Client",
  ADMIN: "Admin",
  SUPER_ADMIN: "Super Admin",
};

/** A fresh account (nothing is created yet: register it through the UI flows). */
export function newAccount(role: AccountRole, identity: TestIdentity): TestAccount {
  const email = uniqueEmail(role, identity);
  const localPart = email.split("@")[0] ?? email;
  const tag = localPart.slice(localPart.lastIndexOf("-") + 1);
  return {
    role,
    email,
    // 10-128 characters, not only spaces (src/lib/validation/auth.ts).
    password: `E2e-${randomBytes(9).toString("base64url")}-pw`,
    fullName: `E2E ${ROLE_NAMES[role]} ${tag}`,
  };
}

const CLIENT_IP_SPACE = 1 << 17; // 198.18.0.0/15 (RFC 2544 benchmarking range): 131072 addresses
const WORKER_STRIDE = 4099;
let ipSequence = 0;

/**
 * A client address for one test, sent as X-Forwarded-For. The app keys its
 * public-action rate limits by client IP (src/server/security/ip.ts); without
 * a header every request from the harness would share one "unknown" bucket
 * (sign-up allows 5 per hour). Each call in a worker gets the next address of
 * that worker's block (unique for 4099 tests per worker); the run id moves the
 * blocks between runs, so runs that keep the database (E2E_SKIP_RESET=1) do
 * not inherit each other's rate-limit buckets.
 */
export function clientIpFor(identity: Pick<TestIdentity, "workerIndex">, runId: string = currentRunId()): string {
  const runOffset = createHash("sha256").update(runId).digest().readUInt32BE(0) % CLIENT_IP_SPACE;
  const slot = ipSequence % WORKER_STRIDE;
  ipSequence += 1;
  const index = (runOffset + identity.workerIndex * WORKER_STRIDE + slot) % CLIENT_IP_SPACE;
  const second = 18 + (index >> 16);
  const third = (index >> 8) & 0xff;
  const fourth = index & 0xff;
  return `198.${second}.${third}.${fourth}`;
}
