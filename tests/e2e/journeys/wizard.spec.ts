// What: the 10-step setup wizard for freelancers and clients: every step, validation errors, Back and Continue, saved progress after signing out and in, the profile preview, the membership step's prices and terms, and each checkout outcome (success, failure and retry, pending, invalid signature).
// Inputs: new accounts registered through the UI, forge_e2e (outbox links, platform settings, transactions) and the Razorpay simulator's Checkout modal and control endpoint.
// Outputs: Playwright results tagged @wizard; each test leaves only its own accounts behind.
import type { Page } from "@playwright/test";
import type { E2EDatabase } from "../support/db";
import { expect, test } from "../support/fixtures";
import { pngFile } from "../support/files";
import { register, signIn, signOut, verifyEmailViaOutbox } from "../support/flows/auth";
import {
  addPortfolioProject,
  completeBasicInfo,
  completeCompany,
  completeFreelancerDetails,
  continueAfterMembership,
  DEFAULT_COMPANY,
  DEFAULT_FREELANCER_DETAILS,
  expectStep,
  fillBasicInfo,
  fillCompany,
  fillFreelancerDetails,
  finishWelcome,
  newAccountAtMembershipStep,
  stepTitle,
  wizardUi,
  type MemberRole,
} from "../support/flows/onboarding";
import { chooseCheckoutOutcome, checkoutUi, membershipPricing, openCheckout, rupees, waitForTransactionStatus } from "../support/flows/payments";
import { chooseFile, expectFieldError, mainHeading, pickOptions, selectOption } from "../support/flows/ui";

const ROLES: readonly MemberRole[] = ["FREELANCER", "CLIENT"];

/** Clicks the step's Continue and checks that the wizard stayed on `step` (a validation error blocks it). */
async function continueBlocked(page: Page, role: MemberRole, step: number): Promise<void> {
  await wizardUi.continueButton(page).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(mainHeading(page)).toHaveText(stepTitle(role, step));
}

async function clickContinue(page: Page, role: MemberRole, next: number): Promise<void> {
  await wizardUi.continueButton(page).click();
  await page.waitForURL(new RegExp(`/onboarding\\?step=${next}(&|$)`));
  await expectStep(page, role, next);
}

async function clickBack(page: Page, role: MemberRole, previous: number): Promise<void> {
  await wizardUi.backLink(page).click();
  await page.waitForURL(new RegExp(`/onboarding\\?step=${previous}(&|$)`));
  await expectStep(page, role, previous);
}

/** Opens `path` in a second tab of the same session and returns where the app sent it (the tab is closed again). */
async function landingOf(page: Page, path: string, expected: RegExp): Promise<string> {
  const tab = await page.context().newPage();
  try {
    await tab.goto(path);
    await tab.waitForURL(expected);
    return new URL(tab.url()).pathname;
  } finally {
    await tab.close();
  }
}

/** No paid membership: no active subscription, no paid period, no captured payment. */
async function expectNoMembership(db: E2EDatabase, userId: string): Promise<void> {
  const subscription = await db.currentSubscription(userId);
  expect(subscription?.status ?? null, "the membership is not active").not.toBe("ACTIVE");
  expect(subscription?.currentPeriodEnd ?? null, "no paid period").toBeNull();
  expect(await db.transactionsFor(userId, { status: "CAPTURED" }), "no captured payment").toHaveLength(0);
}

/** The user's id in forge_e2e. */
async function userIdOf(db: E2EDatabase, email: string): Promise<string> {
  const user = await db.findUserByEmail(email);
  if (!user) throw new Error(`No user ${email}`);
  return user._id.toHexString();
}

test.describe("setup wizard", { tag: "@wizard" }, () => {
  for (const role of ROLES) {
    const roleName = role === "FREELANCER" ? "freelancer" : "client";

    test.describe(roleName, () => {
      test("every step: validation errors, Back and Continue, the profile preview, then checkout unlocks the dashboard", async ({ page, db, newAccount }) => {
        test.setTimeout(150_000);
        const account = newAccount(role);
        const city = role === "FREELANCER" ? "Kochi" : "Jaipur";
        const photo = pngFile("profile-photo.png");
        const logo = pngFile("company-logo.png", { rgb: [40, 80, 160] });

        await test.step("sign up: the wizard opens on the account type step", async () => {
          await register(page, account);
          await expectStep(page, role, 2);
          await expect(wizardUi.progress(page).getByRole("img", { name: /: Account type, current step$/ })).toBeVisible();
        });

        await test.step("account type: Continue without a choice shows an error, then the role is saved", async () => {
          await wizardUi.continueButton(page).click();
          await expect(page.getByText("Choose freelancer or client.")).toBeVisible();
          await expect(mainHeading(page)).toHaveText(stepTitle(role, 2));
          await page.getByRole("radio", { name: new RegExp(`^${role === "FREELANCER" ? "Freelancer" : "Client"}`) }).check();
          await clickContinue(page, role, 3);
          await expect.poll(async () => (await db.findUserByEmail(account.email))?.role).toBe(role);
        });

        await test.step("basic information: missing name, country and language level are flagged", async () => {
          const form = wizardUi.form(page, stepTitle(role, 3));
          await form.getByRole("textbox", { name: "Full name" }).fill("");
          await continueBlocked(page, role, 3);
          await expectFieldError(form.getByRole("textbox", { name: "Full name" }), "Enter your full name.");
          await expectFieldError(form.getByRole("combobox", { name: "Country" }), "Choose your country.");
          if (role === "FREELANCER") {
            await expect(form.getByRole("group", { name: /^Languages/ })).toHaveAccessibleDescription(/Choose how well you speak it\./);
          }
          await fillBasicInfo(page, role, { fullName: account.fullName, city });
          await clickContinue(page, role, role === "FREELANCER" ? 4 : 5);
        });

        if (role === "FREELANCER") {
          await test.step("your work: every required field is flagged", async () => {
            const form = wizardUi.form(page, stepTitle(role, 4));
            await continueBlocked(page, role, 4);
            await expectFieldError(form.getByRole("textbox", { name: "Headline" }), "Enter at least 10 characters.");
            await expectFieldError(form.getByRole("textbox", { name: "Bio" }), "Enter at least 100 characters.");
            await expectFieldError(form.getByRole("combobox", { name: "Main category" }), "Choose your main category.");
            await expectFieldError(form.getByRole("combobox", { name: "Skills" }), "Choose at least one skill.");
            await expectFieldError(form.getByRole("textbox", { name: "Hourly rate" }), "Enter an amount.");
            await expect(form.getByText("Choose your experience level.")).toBeVisible();
          });
          await test.step("Back keeps the saved basic information; Continue returns to the step", async () => {
            await clickBack(page, role, 3);
            const form = wizardUi.form(page, stepTitle(role, 3));
            await expect(form.getByRole("textbox", { name: "Full name" })).toHaveValue(account.fullName);
            await expect(form.getByRole("textbox", { name: /^City/ })).toHaveValue(city);
            await expect(form.getByRole("combobox", { name: "Country" })).toContainText("India");
            await clickContinue(page, role, 4);
          });
          await test.step("your work: fill and continue, then Back shows the saved details", async () => {
            await fillFreelancerDetails(page);
            await clickContinue(page, role, 6);
            await clickBack(page, role, 4);
            const form = wizardUi.form(page, stepTitle(role, 4));
            await expect(form.getByRole("textbox", { name: "Headline" })).toHaveValue(DEFAULT_FREELANCER_DETAILS.headline);
            await expect(form.getByRole("textbox", { name: "Hourly rate" })).toHaveValue(/1,?500/);
            await expect(form.getByRole("radio", { name: DEFAULT_FREELANCER_DETAILS.experienceLevel, exact: true })).toBeChecked();
            await clickContinue(page, role, 6);
          });
        } else {
          await test.step("your company: a missing name and a malformed website are flagged", async () => {
            const form = wizardUi.form(page, stepTitle(role, 5));
            await form.getByRole("textbox", { name: "Company name" }).fill("");
            await form.getByRole("textbox", { name: /^Website/ }).fill("lumen-spice");
            await continueBlocked(page, role, 5);
            await expectFieldError(
              form.getByRole("textbox", { name: "Company name" }),
              "Enter your company name, or choose that you hire as an individual.",
            );
            await expectFieldError(form.getByRole("textbox", { name: /^Website/ }), "Enter a full link starting with https://");
          });
          await test.step("Back keeps the saved basic information; Continue returns to the step", async () => {
            await clickBack(page, role, 3);
            const form = wizardUi.form(page, stepTitle(role, 3));
            await expect(form.getByRole("textbox", { name: "Full name" })).toHaveValue(account.fullName);
            await expect(form.getByRole("textbox", { name: /^City/ })).toHaveValue(city);
            await clickContinue(page, role, 5);
          });
          await test.step("your company: fill and continue, then Back shows the saved details", async () => {
            await fillCompany(page);
            await clickContinue(page, role, 6);
            await clickBack(page, role, 5);
            const form = wizardUi.form(page, stepTitle(role, 5));
            await expect(form.getByRole("textbox", { name: "Company name" })).toHaveValue(DEFAULT_COMPANY.companyName);
            await expect(form.getByRole("textbox", { name: /^Website/ })).toHaveValue(DEFAULT_COMPANY.website ?? "");
            await clickContinue(page, role, 6);
          });
        }

        await test.step("picture: upload the photo (and the company logo)", async () => {
          const slots: Array<[string, typeof photo]> =
            role === "CLIENT" ? [["Company logo", logo], ["Your photo (optional)", photo]] : [["Profile photo", photo]];
          for (const [name, file] of slots) {
            const slot = page.getByRole("region", { name });
            await chooseFile(slot.getByRole("button", { name: "Choose file", exact: true }), file);
            await expect(slot.getByRole("button", { name: `Remove ${file.name}` })).toBeVisible();
          }
          await clickContinue(page, role, 7);
        });

        if (role === "FREELANCER") {
          await test.step("portfolio: add a project with an image", async () => {
            await addPortfolioProject(page, {
              title: "Spice shop checkout",
              description: "Built the cart, Razorpay checkout and order emails for an online spice shop.",
              link: "https://example.com/spice-shop",
              image: pngFile("checkout-screenshot.png", { rgb: [200, 120, 40] }),
            });
            await clickContinue(page, role, 8);
          });
        } else {
          await test.step("hiring preferences: categories, budget and experience", async () => {
            const form = wizardUi.form(page, stepTitle(role, 7));
            await pickOptions(form, /^Categories you hire in/, ["Web development"]);
            await form.getByRole("textbox", { name: "From" }).fill("5000");
            await form.getByRole("textbox", { name: "Up to" }).fill("50000");
            await selectOption(form, "Experience you usually look for", "Intermediate");
            await clickContinue(page, role, 8);
          });
        }

        await test.step("review: the profile preview shows what was entered", async () => {
          const basics = page.getByRole("region", { name: "Basic information" });
          await expect(basics).toContainText(account.fullName);
          await expect(basics).toContainText(`${city}, India`);
          await expect(wizardUi.form(page, stepTitle(role, 8)).getByRole("progressbar", { name: /^Profile completion: \d+%$/ })).toBeVisible();
          if (role === "FREELANCER") {
            await expect(basics).toContainText("English (Fluent)");
            const work = page.getByRole("region", { name: "Your work" });
            await expect(work).toContainText(DEFAULT_FREELANCER_DETAILS.headline);
            await expect(work).toContainText(DEFAULT_FREELANCER_DETAILS.category);
            await expect(work).toContainText(DEFAULT_FREELANCER_DETAILS.skills.join(", "));
            await expect(work).toContainText("Expert, 6 years");
            await expect(work).toContainText("₹1,500/hr");
            await expect(work).toContainText("Available now");
            await expect(page.getByRole("region", { name: "Profile photo" })).toContainText("Added.");
            await expect(page.getByRole("region", { name: "Portfolio" })).toContainText("1 project added.");
          } else {
            const company = page.getByRole("region", { name: "Your company" });
            await expect(company).toContainText(DEFAULT_COMPANY.companyName);
            await expect(company).toContainText(DEFAULT_COMPANY.companySize);
            await expect(company).toContainText(DEFAULT_COMPANY.industry ?? "");
            await expect(company).toContainText(DEFAULT_COMPANY.website ?? "");
            await expect(page.getByRole("region", { name: "Logo and photo" })).toContainText("Logo added. Photo added.");
            const hiring = page.getByRole("region", { name: "Hiring preferences" });
            await expect(hiring).toContainText("Web development");
            await expect(hiring).toContainText("₹5,000 to ₹50,000");
            await expect(hiring).toContainText("Intermediate");
          }
          await clickContinue(page, role, 9);
        });

        await test.step("membership: checkout waits for a verified email address", async () => {
          await expect(page.getByText("Verify your email to continue")).toBeVisible();
          await expect(checkoutUi.payButton(page)).toBeDisabled();
          await verifyEmailViaOutbox(page, db, account.email);
          await page.goto("/onboarding");
          await expectStep(page, role, 9);
          await expect(page.getByText("Verify your email to continue")).toBeHidden();
          await expect(checkoutUi.payButton(page)).toBeEnabled();
        });

        await test.step("membership: a successful checkout unlocks the account", async () => {
          await openCheckout(page, "MONTHLY", "₹79");
          await chooseCheckoutOutcome(page, "Pay successfully");
          await expect(checkoutUi.dialog(page)).toBeHidden();
          await continueAfterMembership(page, role);
        });

        await test.step("welcome: Get started opens the dashboard; member pages open", async () => {
          await finishWelcome(page, role);
          await expect(mainHeading(page)).toBeVisible();
          await page.goto("/jobs");
          await expect(page).toHaveURL(/\/jobs$/);
          await expect(mainHeading(page)).toHaveText("Jobs");
          const user = await db.findUserByEmail(account.email);
          expect(user?.onboarding?.completedAt, "onboarding is complete").toBeTruthy();
        });
      });

      test("progress is saved: after signing out and in, the wizard resumes at the saved step with the details kept", async ({ page, db, newAccount }) => {
        const account = newAccount(role);
        const city = "Pune";

        await test.step("complete the first steps", async () => {
          await register(page, account);
          await expectStep(page, role, 2);
          await page.getByRole("radio", { name: new RegExp(`^${role === "FREELANCER" ? "Freelancer" : "Client"}`) }).check();
          await clickContinue(page, role, 3);
          await completeBasicInfo(page, role, { city });
          if (role === "FREELANCER") await completeFreelancerDetails(page);
          else await completeCompany(page);
          await expect.poll(async () => (await db.findUserByEmail(account.email))?.onboarding?.step).toBe(6);
        });

        await test.step("sign out, then sign in again", async () => {
          await signOut(page);
          await signIn(page, account);
        });

        await test.step("the wizard opens on the saved step, with the earlier steps done", async () => {
          await page.waitForURL(/\/onboarding(\?|$)/);
          await expectStep(page, role, 6);
          const progress = wizardUi.progress(page);
          await expect(progress.getByRole("link", { name: /: Basic information, done$/ })).toBeVisible();
          await expect(progress.getByRole("link", { name: new RegExp(`: ${stepTitle(role, role === "FREELANCER" ? 4 : 5)}, done$`) })).toBeVisible();
          await expect(progress.getByRole("img", { name: new RegExp(`: ${stepTitle(role, 6)}, current step$`) })).toBeVisible();
          await expect(progress.getByRole("img", { name: /: Review, not started$/ })).toBeVisible();
        });

        await test.step("Back shows the details saved before signing out", async () => {
          if (role === "FREELANCER") {
            await clickBack(page, role, 4);
            await expect(wizardUi.form(page, stepTitle(role, 4)).getByRole("textbox", { name: "Headline" })).toHaveValue(DEFAULT_FREELANCER_DETAILS.headline);
          } else {
            await clickBack(page, role, 5);
            await expect(wizardUi.form(page, stepTitle(role, 5)).getByRole("textbox", { name: "Company name" })).toHaveValue(DEFAULT_COMPANY.companyName);
          }
          await clickBack(page, role, 3);
          await expect(wizardUi.form(page, stepTitle(role, 3)).getByRole("textbox", { name: /^City/ })).toHaveValue(city);
          await expect(wizardUi.form(page, stepTitle(role, 3)).getByRole("textbox", { name: "Full name" })).toHaveValue(account.fullName);
        });
      });

      test("membership step: prices from the settings, the introductory and renewal prices, billing periods and cancellation terms", async ({ page, db, newAccount }) => {
        const pricing = await membershipPricing(db);
        // The owner's prices (docs/ARCHITECTURE.md §18): the page must show exactly these, from the settings.
        expect(pricing).toEqual({ monthly: 9900, introMonthly: 7900, introPeriods: 2, annual: 79900 });
        const savings = 12 * pricing.monthly - pricing.annual;
        const perMonth = Math.round(pricing.annual / 12);
        const account = newAccount(role);
        await newAccountAtMembershipStep(page, db, account);

        await test.step("monthly: introductory price, regular price and what follows", async () => {
          const card = checkoutUi.planCard(page, "MONTHLY");
          await expect(card.getByText("Introductory price")).toBeVisible();
          await expect(card.getByText(rupees(pricing.introMonthly), { exact: true })).toBeVisible();
          await expect(card.getByText("for 1 month", { exact: true })).toBeVisible();
          await expect(card.getByText(rupees(pricing.monthly), { exact: true })).toBeVisible();
          await expect(card).toContainText(
            `${rupees(pricing.introMonthly)} for each of your first ${pricing.introPeriods} monthly payments, then ${rupees(pricing.monthly)} a month.`,
          );
          await expect(checkoutUi.chooseButton(page, "MONTHLY")).toHaveAttribute("aria-pressed", "true");
          await expect(checkoutUi.payButton(page)).toHaveText(`Pay ${rupees(pricing.introMonthly)} with Razorpay`);
        });

        await test.step("annual: price for 12 months, monthly equivalent and the saving", async () => {
          const card = checkoutUi.planCard(page, "ANNUAL");
          await expect(card.getByText(rupees(pricing.annual), { exact: true })).toBeVisible();
          await expect(card.getByText("for 12 months", { exact: true })).toBeVisible();
          await expect(card.getByText(`Save ${rupees(savings)}`, { exact: true })).toBeVisible();
          await expect(card).toContainText(`Works out to ${rupees(perMonth)} a month, paid once for the year.`);
          await expect(card).toContainText(`Save ${rupees(savings)} compared with 12 monthly payments of ${rupees(pricing.monthly)}.`);
          expect([rupees(pricing.monthly), rupees(pricing.introMonthly), rupees(pricing.annual), rupees(savings)]).toEqual(["₹99", "₹79", "₹799", "₹389"]);
        });

        await test.step("renewal and cancellation terms are spelled out", async () => {
          const terms = page.getByRole("heading", { name: "How renewal works" }).locator("xpath=following-sibling::ul[1]");
          await expect(terms.getByRole("listitem")).toHaveText([
            "Prepaid: each payment adds 1 month or 12 months to your membership.",
            "No automatic charges. We email you a reminder 3 days before your membership ends.",
            "Cancel any time from your billing page. You keep access until the end of the period you paid for.",
            "Every payment comes with an emailed receipt and an invoice in your account.",
          ]);
          // No test-mode wording for members (§21).
          await expect(page.getByText(/test mode/i)).toHaveCount(0);
        });

        await test.step("choosing annual charges the annual price; closing Checkout charges nothing", async () => {
          await openCheckout(page, "ANNUAL", rupees(pricing.annual));
          await chooseCheckoutOutcome(page, "Close");
          await expect(checkoutUi.dialog(page)).toBeHidden();
          await expect(page.getByText("Checkout closed. You have not been charged.")).toBeVisible();
          await expectNoMembership(db, await userIdOf(db, account.email));
        });
      });

      test("a failed payment shows the reason and can be retried until it succeeds", async ({ page, db, sim, newAccount }) => {
        const account = newAccount(role);
        await newAccountAtMembershipStep(page, db, account);
        const userId = await userIdOf(db, account.email);

        await test.step("the payment fails: the reason is shown with Try again, nothing is unlocked", async () => {
          await openCheckout(page, "MONTHLY", "₹79");
          await chooseCheckoutOutcome(page, "Fail payment");
          await sim.waitForEvents({ email: account.email, event: "payment.failed" });
          await chooseCheckoutOutcome(page, "Close");
          await expect(checkoutUi.dialog(page)).toBeHidden();
          const alert = page.getByRole("alert").filter({ hasText: "You can try again.", has: page.getByRole("button", { name: "Try again" }) });
          await expect(alert).toBeVisible();
          await expect(page.getByRole("alert").filter({ hasText: "Your last checkout did not complete" })).toBeVisible();
          await waitForTransactionStatus(db, userId, "FAILED");
          await expectNoMembership(db, userId);
          expect(await landingOf(page, role === "FREELANCER" ? "/dashboard/jobs" : "/client/jobs", /\/onboarding(\?|$)/)).toBe("/onboarding");
        });

        await test.step("Try again opens a new checkout that succeeds", async () => {
          await page.getByRole("button", { name: "Try again" }).click();
          await expect(checkoutUi.dialog(page)).toBeVisible();
          await expect(checkoutUi.dialog(page)).toContainText("₹79.00");
          await chooseCheckoutOutcome(page, "Pay successfully");
          await expect(checkoutUi.dialog(page)).toBeHidden();
          await continueAfterMembership(page, role);
          await finishWelcome(page, role);
        });

        await test.step("one captured payment, the failed attempt kept, the membership active", async () => {
          expect(await db.transactionsFor(userId, { kind: "SUBSCRIPTION_PAYMENT", status: "CAPTURED" })).toHaveLength(1);
          expect((await db.transactionsFor(userId, { kind: "SUBSCRIPTION_PAYMENT", status: "FAILED" })).length).toBeGreaterThanOrEqual(1);
          expect((await db.currentSubscription(userId))?.status).toBe("ACTIVE");
        });
      });

      test("a pending payment waits on the status page and unlocks only after Razorpay confirms it", async ({ page, db, sim, newAccount }) => {
        test.setTimeout(120_000);
        const account = newAccount(role);
        await newAccountAtMembershipStep(page, db, account);
        const userId = await userIdOf(db, account.email);

        await test.step("leave the payment pending: the status page waits", async () => {
          await openCheckout(page, "MONTHLY", "₹79");
          await chooseCheckoutOutcome(page, "Leave payment pending");
          await page.waitForURL(/\/membership\/status\?tx=[a-f0-9]{24}/);
          await expect(page.getByText("Waiting for Razorpay to confirm your payment")).toBeVisible();
        });

        await test.step("while it is pending, nothing is unlocked", async () => {
          await expectNoMembership(db, userId);
          expect(await landingOf(page, role === "FREELANCER" ? "/dashboard" : "/client/dashboard", /\/onboarding(\?|$)/)).toBe("/onboarding");
        });

        await test.step("Razorpay captures the payment: the status page confirms it and the wizard continues", async () => {
          const payment = (await sim.paymentsFor(account.email)).find((item) => item.status === "created");
          expect(payment, "the simulator holds the pending payment").toBeTruthy();
          await sim.completePayment(payment?.id ?? "");
          await expect(page.getByText(/^Payment received\. Your membership is active until /)).toBeVisible({ timeout: 30_000 });
          await page.getByRole("link", { name: "Continue" }).or(page.getByRole("button", { name: "Continue" })).first().click();
          await page.waitForURL(/\/onboarding/);
          await continueAfterMembership(page, role);
          await finishWelcome(page, role);
          expect((await db.currentSubscription(userId))?.status).toBe("ACTIVE");
        });
      });

      test("a payment with an invalid signature is refused and never unlocks access", async ({ page, db, newAccount }) => {
        const account = newAccount(role);
        await newAccountAtMembershipStep(page, db, account);
        const userId = await userIdOf(db, account.email);

        await test.step("the forged success is refused by the server", async () => {
          await openCheckout(page, "MONTHLY", "₹79");
          await chooseCheckoutOutcome(page, "Pay with invalid signature");
          await expect(checkoutUi.dialog(page)).toBeHidden();
          await expect(page.getByRole("alert").filter({ hasText: "We could not verify this payment, so nothing was activated." })).toBeVisible();
        });

        await test.step("nothing is activated: no membership, no captured payment, member pages stay locked", async () => {
          await waitForTransactionStatus(db, userId, "FAILED");
          await expectNoMembership(db, userId);
          expect(await landingOf(page, "/jobs", /\/onboarding(\?|$)/)).toBe("/onboarding");
          await page.reload();
          await expectStep(page, role, 9);
          await expect(page.getByText(/^Your membership is active/)).toBeHidden();
        });
      });
    });
  }
});
