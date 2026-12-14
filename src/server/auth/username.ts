import "server-only";
import { isReservedUsername, isValidUsernameFormat } from "@/lib/domain/reserved-usernames";
import { randomSlugSuffix } from "@/lib/slug";
import { connectDB } from "@/server/db/connect";
import { UserModel } from "@/server/models/user";

/**
 * Usernames generated at sign-up (docs/ARCHITECTURE.md §9): a readable base
 * from the person's name (or the email's local part) plus "-" and a short
 * random suffix, e.g. "priya-sharma-k3x9". Users can change it later in
 * onboarding or settings.
 */

const BASE_MAX_LENGTH = 20;
const SUFFIX_LENGTH = 4;
const FALLBACK_BASE = "member";
const MAX_ATTEMPTS = 6;

function toBase(text: string): string {
  const slug = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length <= BASE_MAX_LENGTH) return slug;
  const cut = slug.slice(0, BASE_MAX_LENGTH);
  const lastDash = cut.lastIndexOf("-");
  return (lastDash >= 3 ? cut.slice(0, lastDash) : cut).replace(/-+$/g, "");
}

/** Readable base for a username, never reserved-looking ("admin-raj" becomes "raj"). */
export function usernameBase(name: string, email?: string | null): string {
  const candidates = [toBase(name), toBase(email?.split("@")[0] ?? "")];
  for (const candidate of candidates) {
    let base = candidate;
    // Drop leading words that would make the username look official.
    while (base && isReservedUsername(`${base}-x0x0`)) {
      const dash = base.indexOf("-");
      base = dash === -1 ? "" : base.slice(dash + 1);
    }
    if (base.length >= 2) return base;
  }
  return FALLBACK_BASE;
}

/** A candidate username (format-valid and not reserved); uniqueness is not checked. */
export function usernameCandidate(name: string, email?: string | null, suffix: string = randomSlugSuffix(SUFFIX_LENGTH)): string {
  const candidate = `${usernameBase(name, email)}-${suffix}`;
  return isValidUsernameFormat(candidate) && !isReservedUsername(candidate)
    ? candidate
    : `${FALLBACK_BASE}-${randomSlugSuffix(SUFFIX_LENGTH)}`;
}

/** A username that is format-valid, not reserved and not taken at the time of the check. */
export async function generateUniqueUsername(name: string, email?: string | null): Promise<string> {
  await connectDB();
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const suffix = randomSlugSuffix(attempt < MAX_ATTEMPTS - 1 ? SUFFIX_LENGTH : SUFFIX_LENGTH * 2);
    const candidate = usernameCandidate(name, email, suffix);
    const taken = await UserModel.exists({ username: candidate });
    if (!taken) return candidate;
  }
  // Practically unreachable (36^8 suffixes); the unique index still guards it.
  return `${FALLBACK_BASE}-${randomSlugSuffix(10)}`;
}
