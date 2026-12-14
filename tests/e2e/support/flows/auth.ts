// What: account flows for E2E specs through the real UI: register (then choose the role in onboarding), verify the email with the outbox link, sign in, sign out.
// Inputs: a Playwright page, a TestAccount from the `newAccount` fixture, and the worker's `db` helper (forge_e2e outbox and users).
// Outputs: the browser ends on the expected page with the expected session; the user record is checked in the database where it matters.
import { expect, type Locator, type Page } from "@playwright/test";
import type { TestAccount } from "../accounts";
import type { E2EDatabase, UserRecord } from "../db";

/**
 * Every locator the auth flows use, in one place. Role and label locators
 * only (no CSS or test ids), so they double as an accessibility check.
 * The auth pages (/register, /login, /verify-email) and the onboarding role
 * step are F3's: if their copy changes, adjust the patterns here.
 */
export const authUi = {
  fullName: (page: Page) => input(page, /^full name\b/i),
  email: (page: Page) => input(page, /^email\b/i),
  password: (page: Page) => input(page, /^password\b/i),
  confirmPassword: (page: Page) => input(page, /^confirm (your )?password\b/i),
  acceptTerms: (page: Page) => page.getByRole("checkbox", { name: /terms|privacy/i }),
  createAccount: (page: Page) => page.getByRole("button", { name: /^(create( my| your)? account|sign up|register)$/i }),
  signIn: (page: Page) => page.getByRole("button", { name: /^(sign in|log in)$/i }),
  /** The onboarding header's button, the dashboard "Account menu for <name>" item, or the public mobile sheet's button. */
  signOutButton: (page: Page) => page.getByRole("button", { name: /^sign out$/i }),
  signOutMenuItem: (page: Page) => page.getByRole("menuitem", { name: /^sign out$/i }),
  accountMenu: (page: Page) => page.getByRole("button", { name: /^account menu for /i }),
  openMenu: (page: Page) => page.getByRole("button", { name: /^open menu$/i }),
  /**
   * Onboarding role choice: a radio (or radio-like card button) whose name
   * STARTS with the role, so "Client: hire freelancers" never matches FREELANCER.
   */
  roleOption: (page: Page, role: "FREELANCER" | "CLIENT") => {
    const name = new RegExp(`^(i'?m an? |i am an? |as an? )?${role === "FREELANCER" ? "freelancer" : "client"}\\b`, "i");
    return page.getByRole("radio", { name }).or(page.getByRole("button", { name }));
  },
  continueButton: (page: Page) => page.getByRole("button", { name: /^(continue|next|save and continue|get started)$/i }),
} as const;

/** A form control by its label (password inputs have no ARIA role, so getByLabel is used, narrowed to form controls). */
function input(page: Page, label: RegExp): Locator {
  return page.getByLabel(label).and(page.locator("input, textarea, select"));
}

const ONBOARDING_URL = /\/onboarding(?:[/?#]|$)/;

export interface RegisterOptions {
  /** Tick the terms checkbox (default true). */
  acceptTerms?: boolean;
  /** Wait for the redirect to /onboarding (default true). */
  expectOnboarding?: boolean;
}

/**
 * Fills /register and submits it. The account is signed in afterwards
 * (Better Auth autoSignIn) and lands on /onboarding; the role is NOT part of
 * sign-up (it is chosen in onboarding step 2, see chooseRole).
 */
export async function register(page: Page, account: Pick<TestAccount, "fullName" | "email" | "password">, options: RegisterOptions = {}): Promise<void> {
  await page.goto("/register");
  await authUi.fullName(page).fill(account.fullName);
  await authUi.email(page).fill(account.email);
  await authUi.password(page).fill(account.password);
  await authUi.confirmPassword(page).fill(account.password);
  if (options.acceptTerms ?? true) await authUi.acceptTerms(page).check();
  await authUi.createAccount(page).click();
  if (options.expectOnboarding ?? true) await page.waitForURL(ONBOARDING_URL);
}

/**
 * Picks FREELANCER or CLIENT in the onboarding wizard (step 2) and continues.
 * Clicks "Continue" on earlier steps (at most `maxSteps`) until the role
 * options appear. Checks the stored role afterwards when `db` is given.
 */
export async function chooseRole(
  page: Page,
  role: "FREELANCER" | "CLIENT",
  options: { db?: E2EDatabase; email?: string; maxSteps?: number } = {},
): Promise<void> {
  if (!ONBOARDING_URL.test(page.url())) await page.goto("/onboarding");
  const option = authUi.roleOption(page, role).first();
  const next = authUi.continueButton(page).first();
  // The wizard may resume on an earlier step: continue (at most maxSteps times) until the role step shows.
  await option.or(next).first().waitFor({ state: "visible" });
  for (let step = 0; step < (options.maxSteps ?? 2) && !(await option.isVisible()); step += 1) {
    await next.click();
    try {
      await option.waitFor({ state: "visible", timeout: 5_000 });
    } catch {
      // Not the role step yet: continue again.
    }
  }
  await option.click();
  const isRadio = await option.evaluate((element) => element.getAttribute("role") === "radio" || (element instanceof HTMLInputElement && element.type === "radio"));
  if (isRadio) await expect(option).toBeChecked();
  await next.click();
  if (options.db && options.email) {
    const db = options.db;
    const email = options.email;
    await expect.poll(async () => (await db.findUserByEmail(email))?.role ?? null, { message: `role of ${email}` }).toBe(role);
  }
}

/**
 * register + chooseRole: a new FREELANCER or CLIENT, signed in, past the
 * role step of onboarding (not yet verified and without a membership).
 */
export async function registerWithRole(page: Page, account: TestAccount, db?: E2EDatabase): Promise<void> {
  if (account.role !== "FREELANCER" && account.role !== "CLIENT") {
    throw new Error(`registerWithRole: ${account.role} accounts cannot sign up (admins are created by the bootstrap script or an admin).`);
  }
  await register(page, account);
  await chooseRole(page, account.role, { db, email: account.email });
}

/**
 * Opens the verification link from the newest "Verify your email address"
 * email in the outbox, then waits until the user is verified in forge_e2e.
 * The page follows Better Auth's redirect (to /verify-email?status=verified).
 */
export async function verifyEmailViaOutbox(page: Page, db: E2EDatabase, email: string): Promise<UserRecord> {
  const link = await db.emailLink(email, /verify your email/i, /\/api\/auth\/verify-email\?/);
  await page.goto(link);
  await page.waitForURL((url) => !url.pathname.startsWith("/api/auth/"));
  return db.waitFor(
    async () => {
      const user = await db.findUserByEmail(email);
      return user?.emailVerified ? user : null;
    },
    { message: `${email} to be verified` },
  );
}

/** Signs in through /login (optionally with ?next=) and waits until the browser leaves the login page. */
export async function signIn(page: Page, account: Pick<TestAccount, "email" | "password">, options: { next?: string } = {}): Promise<void> {
  await page.goto(options.next ? `/login?next=${encodeURIComponent(options.next)}` : "/login");
  await authUi.email(page).fill(account.email);
  await authUi.password(page).fill(account.password);
  await authUi.signIn(page).click();
  await page.waitForURL((url) => url.pathname !== "/login");
}

/** True when the browser context holds a Better Auth session cookie for the app. */
export async function hasSessionCookie(page: Page): Promise<boolean> {
  const cookies = await page.context().cookies();
  return cookies.some((cookie) => /(^|\.)session_token$/.test(cookie.name));
}

/**
 * Signs out from wherever the page is: the onboarding header button, the
 * account menu (app pages, desktop public header) or the public mobile menu.
 * Waits for the redirect to "/" and for the session cookie to be gone.
 */
export async function signOut(page: Page): Promise<void> {
  const button = authUi.signOutButton(page);
  const accountMenu = authUi.accountMenu(page);
  const openMenu = authUi.openMenu(page);
  await button.or(accountMenu).or(openMenu).first().waitFor({ state: "visible" });
  if (await button.first().isVisible()) {
    await button.first().click();
  } else if (await accountMenu.isVisible()) {
    await accountMenu.click();
    await authUi.signOutMenuItem(page).click();
  } else {
    await openMenu.click();
    await page.getByRole("dialog").getByRole("button", { name: /^sign out$/i }).click();
  }
  await page.waitForURL((url) => url.pathname === "/");
  await expect.poll(() => hasSessionCookie(page), { message: "the session cookie is removed after sign-out" }).toBe(false);
}
