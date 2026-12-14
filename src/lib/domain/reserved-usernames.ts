/**
 * Username rules (isomorphic).
 *
 * Usernames are lowercase, 3 to 30 characters, letters, digits, "_" and "-",
 * starting and ending with a letter or digit. Reserved names cannot be taken:
 * route segments (a username becomes /freelancers/<username>), system words,
 * and names that could impersonate FORGE staff.
 */

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 30;
export const USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{1,28}[a-z0-9])$/;

export const RESERVED_USERNAMES: ReadonlySet<string> = new Set([
  // Routes and route groups
  "about",
  "admin",
  "api",
  "applications",
  "apply",
  "auth",
  "categories",
  "client",
  "contact",
  "contracts",
  "dashboard",
  "dev",
  "earnings",
  "explore",
  "files",
  "forgot-password",
  "freelancer",
  "freelancers",
  "health",
  "invitations",
  "invoices",
  "jobs",
  "login",
  "logout",
  "messages",
  "notifications",
  "onboarding",
  "outbox",
  "payments",
  "portfolio",
  "pricing",
  "privacy",
  "profile",
  "projects",
  "register",
  "reset-password",
  "saved-jobs",
  "settings",
  "sign-in",
  "sign-out",
  "sign-up",
  "signin",
  "signout",
  "signup",
  "sitemap",
  "subscription",
  "terms",
  "unauthorized",
  "uploads",
  "verify-email",
  "webhooks",
  // Platform and system words
  "account",
  "accounts",
  "administrator",
  "anonymous",
  "assets",
  "billing",
  "blog",
  "careers",
  "cron",
  "demo",
  "docs",
  "email",
  "forge",
  "guest",
  "help",
  "home",
  "index",
  "info",
  "legal",
  "mail",
  "moderator",
  "new",
  "no-reply",
  "noreply",
  "null",
  "official",
  "owner",
  "press",
  "public",
  "robots",
  "root",
  "search",
  "security",
  "staff",
  "static",
  "status",
  "superadmin",
  "super-admin",
  "super_admin",
  "support",
  "sysadmin",
  "system",
  "team",
  "test",
  "undefined",
  "user",
  "users",
  "www",
]);

/**
 * First words that suggest an official account ("forge-team", "admin_raj",
 * "support-desk"). Only the first token is checked, so "supportive_dev" is fine.
 */
const RESERVED_FIRST_TOKENS: ReadonlySet<string> = new Set([
  "admin",
  "administrator",
  "forge",
  "moderator",
  "official",
  "staff",
  "superadmin",
  "support",
  "sysadmin",
  "system",
]);

export function isReservedUsername(value: string): boolean {
  const username = value.trim().toLowerCase();
  if (RESERVED_USERNAMES.has(username)) return true;
  const firstToken = username.split(/[_-]/)[0] ?? "";
  return RESERVED_FIRST_TOKENS.has(firstToken);
}

/** Format check only (use `isReservedUsername` for the reserved list). */
export function isValidUsernameFormat(value: string): boolean {
  return USERNAME_PATTERN.test(value);
}
