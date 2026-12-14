// What: the 10-step setup wizard (/onboarding) through the real UI, one helper per step for both roles, plus fast paths that take a new account to the membership step or through the whole wizard.
// Inputs: a Playwright page signed in as the account, the TestAccount, the forge_e2e helper and per-step data (sensible defaults for everything).
// Outputs: the browser ends on the next step (checked by its heading and the ?step= URL); profile data is saved by the app's own actions.
import { expect, type Locator, type Page } from "@playwright/test";
import type { TestAccount } from "../accounts";
import type { E2EDatabase } from "../db";
import { pngFile, type FilePayload } from "../files";
import { registerWithRole, verifyEmailViaOutbox } from "./auth";
import { chooseFile, mainHeading, pickOption, pickOptions, selectOption } from "./ui";

export type MemberRole = "FREELANCER" | "CLIENT";

/** Step titles (src/lib/validation/onboarding.ts), keyed by the wizard's step number. */
export const STEP_TITLES = {
  FREELANCER: { 2: "Account type", 3: "Basic information", 4: "Your work", 6: "Profile photo", 7: "Portfolio", 8: "Review", 9: "Membership", 10: "Welcome" },
  CLIENT: { 2: "Account type", 3: "Basic information", 5: "Your company", 6: "Logo and photo", 7: "Hiring preferences", 8: "Review", 9: "Membership", 10: "Welcome" },
} as const satisfies Record<MemberRole, Record<number, string>>;

/** The wizard's order of steps for a role. */
export const STEP_ORDER: Record<MemberRole, readonly number[]> = {
  FREELANCER: [2, 3, 4, 6, 7, 8, 9, 10],
  CLIENT: [2, 3, 5, 6, 7, 8, 9, 10],
};

export function stepTitle(role: MemberRole, step: number): string {
  const title = (STEP_TITLES[role] as Record<number, string>)[step];
  if (!title) throw new Error(`Step ${step} is not part of the ${role} wizard.`);
  return title;
}

export const wizardUi = {
  /** The form region of the current step ("<title> form"). */
  form: (page: Page, title: string) => page.getByRole("region", { name: `${title} form` }),
  continueButton: (page: Page) => page.getByRole("main").getByRole("button", { name: "Continue", exact: true }),
  backLink: (page: Page) => page.getByRole("main").getByRole("link", { name: "Back", exact: true }),
  skipButton: (page: Page) => page.getByRole("button", { name: "Skip for now" }),
  progress: (page: Page) => page.getByRole("navigation", { name: "Setup progress" }),
  /** "Step N of M" eyebrow above the title. */
  position: (page: Page) => page.getByRole("main").getByText(/^Step \d+ of \d+$/),
} as const;

/** Waits until the wizard shows `step` (heading and URL; the first visit to /onboarding has no ?step=). */
export async function expectStep(page: Page, role: MemberRole, step: number): Promise<void> {
  await expect(mainHeading(page)).toHaveText(stepTitle(role, step));
  await expect(page).toHaveURL(/\/onboarding(\?|$)/);
  await expect(wizardUi.form(page, stepTitle(role, step))).toBeVisible();
}

async function continueTo(page: Page, role: MemberRole, nextStep: number): Promise<void> {
  await wizardUi.continueButton(page).click();
  await page.waitForURL(new RegExp(`/onboarding\\?step=${nextStep}(&|$)`));
  await expectStep(page, role, nextStep);
}

// Step 3 ------------------------------------------------------------------------------------

export interface BasicInfoInput {
  fullName?: string;
  username?: string;
  country?: string;
  city?: string;
  /** Freelancers: proficiency of the preset first language (English). */
  languageProficiency?: "Basic" | "Conversational" | "Fluent" | "Native or bilingual";
}

export async function fillBasicInfo(page: Page, role: MemberRole, input: BasicInfoInput = {}): Promise<void> {
  const form = wizardUi.form(page, stepTitle(role, 3));
  if (input.fullName !== undefined) await form.getByRole("textbox", { name: "Full name" }).fill(input.fullName);
  if (input.username !== undefined) await form.getByRole("textbox", { name: "Username" }).fill(input.username);
  await pickOption(form, "Country", input.country ?? "India");
  if (input.city !== undefined) await form.getByRole("textbox", { name: /^City/ }).fill(input.city);
  if (role === "FREELANCER") {
    await selectOption(form, "How well you speak language 1", input.languageProficiency ?? "Fluent");
  }
}

export async function completeBasicInfo(page: Page, role: MemberRole, input: BasicInfoInput = {}): Promise<void> {
  await expectStep(page, role, 3);
  await fillBasicInfo(page, role, input);
  await continueTo(page, role, role === "FREELANCER" ? 4 : 5);
}

// Step 4 (freelancers) ------------------------------------------------------------------------

export interface FreelancerDetailsInput {
  headline: string;
  bio: string;
  category: string;
  skills: string[];
  experienceLevel: "Entry level" | "Intermediate" | "Expert";
  yearsExperience: string;
  hourlyRate: string;
  availability?: "Available now" | "Limited availability" | "Not available";
}

export const DEFAULT_FREELANCER_DETAILS: FreelancerDetailsInput = {
  headline: "Full-stack developer for marketplace and payments products",
  bio:
    "I build web applications end to end with TypeScript, React and Next.js, from the database schema to the last pixel. " +
    "I have shipped payment integrations, dashboards and onboarding flows for small product teams, and I write clear updates.",
  category: "Web development",
  skills: ["TypeScript", "React", "Next.js"],
  experienceLevel: "Expert",
  yearsExperience: "6",
  hourlyRate: "1500",
  availability: "Available now",
};

export async function fillFreelancerDetails(page: Page, input: Partial<FreelancerDetailsInput> = {}): Promise<FreelancerDetailsInput> {
  const details = { ...DEFAULT_FREELANCER_DETAILS, ...input };
  const form = wizardUi.form(page, stepTitle("FREELANCER", 4));
  await form.getByRole("textbox", { name: "Headline" }).fill(details.headline);
  await form.getByRole("textbox", { name: "Bio" }).fill(details.bio);
  await pickOption(form, "Main category", details.category);
  await pickOptions(form, "Skills", details.skills);
  await form.getByRole("radio", { name: details.experienceLevel, exact: true }).check();
  await form.getByRole("textbox", { name: "Years of experience" }).fill(details.yearsExperience);
  await form.getByRole("textbox", { name: "Hourly rate" }).fill(details.hourlyRate);
  if (details.availability) await selectOption(form, "Availability", details.availability);
  return details;
}

export async function completeFreelancerDetails(page: Page, input: Partial<FreelancerDetailsInput> = {}): Promise<FreelancerDetailsInput> {
  await expectStep(page, "FREELANCER", 4);
  const details = await fillFreelancerDetails(page, input);
  await continueTo(page, "FREELANCER", 6);
  return details;
}

// Step 5 (clients) ------------------------------------------------------------------------------

export interface CompanyInput {
  companyName: string;
  companySize: "Just me" | "2–10 people" | "11–50 people" | "51–200 people" | "201–1,000 people" | "1,000+ people";
  industry?: string;
  website?: string;
  description?: string;
}

export const DEFAULT_COMPANY: CompanyInput = {
  companyName: "Lumen Spice Exports",
  companySize: "11–50 people",
  industry: "Food exports",
  website: "https://lumen-spice.example.com",
  description: "We export single-origin spices and hire freelancers for our web shop, catalogue photography and data work.",
};

export async function fillCompany(page: Page, input: Partial<CompanyInput> = {}): Promise<CompanyInput> {
  const company = { ...DEFAULT_COMPANY, ...input };
  const form = wizardUi.form(page, stepTitle("CLIENT", 5));
  await form.getByRole("textbox", { name: "Company name" }).fill(company.companyName);
  await selectOption(form, "Company size", company.companySize);
  if (company.industry !== undefined) await form.getByRole("textbox", { name: /^Industry/ }).fill(company.industry);
  if (company.website !== undefined) await form.getByRole("textbox", { name: /^Website/ }).fill(company.website);
  if (company.description !== undefined) await form.getByRole("textbox", { name: /^About the company/ }).fill(company.description);
  return company;
}

export async function completeCompany(page: Page, input: Partial<CompanyInput> = {}): Promise<CompanyInput> {
  await expectStep(page, "CLIENT", 5);
  const company = await fillCompany(page, input);
  await continueTo(page, "CLIENT", 6);
  return company;
}

// Step 6 ------------------------------------------------------------------------------------------

/** The upload section ("Profile photo", "Company logo", "Your photo (optional)") of the picture step. */
export function pictureSlot(page: Page, title: string | RegExp): Locator {
  return page.getByRole("region", { name: title });
}

/** Uploads a profile photo (and, for clients, a logo), waits for each upload, then continues. */
export async function completePicture(page: Page, role: MemberRole, files: { photo?: FilePayload; logo?: FilePayload } = {}): Promise<void> {
  await expectStep(page, role, 6);
  const photo = files.photo ?? pngFile("profile-photo.png");
  const slots: [Locator, FilePayload][] = [[pictureSlot(page, role === "CLIENT" ? "Your photo (optional)" : "Profile photo"), photo]];
  if (role === "CLIENT") slots.unshift([pictureSlot(page, "Company logo"), files.logo ?? pngFile("company-logo.png", { rgb: [40, 80, 160] })]);
  for (const [slot, file] of slots) {
    await chooseFile(slot.getByRole("button", { name: "Choose file", exact: true }), file);
    await expect(slot.getByText(file.name, { exact: true })).toBeVisible();
    await expect(slot.getByRole("button", { name: `Remove ${file.name}` })).toBeVisible();
  }
  await continueTo(page, role, 7);
}

export async function skipStep(page: Page, role: MemberRole, step: 6 | 7): Promise<void> {
  await expectStep(page, role, step);
  await wizardUi.skipButton(page).click();
  await page.waitForURL(new RegExp(`/onboarding\\?step=${step + 1}(&|$)`));
  await expectStep(page, role, step + 1);
}

// Step 7 ------------------------------------------------------------------------------------------

export interface PortfolioProjectInput {
  title: string;
  description?: string;
  link?: string;
  image?: FilePayload;
}

/** Adds one portfolio project in the wizard (freelancers) and waits for it to be listed. */
export async function addPortfolioProject(page: Page, project: PortfolioProjectInput): Promise<void> {
  const form = wizardUi.form(page, stepTitle("FREELANCER", 7));
  await form.getByRole("textbox", { name: "Project title" }).fill(project.title);
  if (project.description !== undefined) await form.getByRole("textbox", { name: /^What you did/ }).fill(project.description);
  if (project.image) {
    await chooseFile(form.getByRole("button", { name: /^Choose files?$/ }), project.image);
    await expect(form.getByRole("button", { name: `Remove ${project.image.name}` })).toBeVisible();
  }
  if (project.link !== undefined) await form.getByRole("textbox", { name: /^Link/ }).fill(project.link);
  await form.getByRole("button", { name: "Add project" }).click();
  await expect(form.getByRole("heading", { name: /^Your projects \(\d+\)$/ })).toBeVisible();
  await expect(form.getByText(project.title, { exact: true }).first()).toBeVisible();
}

export async function completePortfolio(page: Page, projects: PortfolioProjectInput[]): Promise<void> {
  await expectStep(page, "FREELANCER", 7);
  for (const project of projects) await addPortfolioProject(page, project);
  await continueTo(page, "FREELANCER", 8);
}

export interface HiringPreferencesInput {
  categories?: string[];
  budgetFrom?: string;
  budgetTo?: string;
  experience?: "No preference" | "Entry level" | "Intermediate" | "Expert";
}

export async function completeHiringPreferences(page: Page, input: HiringPreferencesInput = {}): Promise<void> {
  await expectStep(page, "CLIENT", 7);
  const form = wizardUi.form(page, stepTitle("CLIENT", 7));
  if (input.categories?.length) await pickOptions(form, /^Categories you hire in/, input.categories);
  if (input.budgetFrom !== undefined) await form.getByRole("textbox", { name: "From" }).fill(input.budgetFrom);
  if (input.budgetTo !== undefined) await form.getByRole("textbox", { name: "Up to" }).fill(input.budgetTo);
  if (input.experience) await selectOption(form, "Experience you usually look for", input.experience);
  await continueTo(page, "CLIENT", 8);
}

// Steps 8-10 ----------------------------------------------------------------------------------------

export async function confirmReview(page: Page, role: MemberRole): Promise<void> {
  await expectStep(page, role, 8);
  await continueTo(page, role, 9);
}

/** Step 10: "Get started" finishes setup and opens the role's dashboard. */
export async function finishWelcome(page: Page, role: MemberRole): Promise<void> {
  await expectStep(page, role, 10);
  await page.getByRole("button", { name: "Get started" }).click();
  await page.waitForURL(role === "FREELANCER" ? /\/dashboard(\?|$)/ : /\/client\/dashboard(\?|$)/);
}

/** Step 9 once the membership is active: "Continue" moves on to the welcome step. */
export async function continueAfterMembership(page: Page, role: MemberRole): Promise<void> {
  await expect(mainHeading(page)).toHaveText(stepTitle(role, 9));
  await expect(page.getByText(/^Your membership is active/).first()).toBeVisible();
  await continueTo(page, role, 10);
}

// Fast paths ------------------------------------------------------------------------------------------

export interface WizardProfileOptions {
  basics?: BasicInfoInput;
  freelancer?: Partial<FreelancerDetailsInput>;
  company?: Partial<CompanyInput>;
  /** Upload pictures on step 6 (default: skip the step). */
  pictures?: boolean;
  /** Freelancers: projects for step 7 (default: skip the step). */
  portfolio?: PortfolioProjectInput[];
  /** Clients: preferences for step 7 (default: skip the step). */
  hiring?: HiringPreferencesInput;
}

/** From the role's step 3 to the membership step (9), filling the required steps and skipping or filling the optional ones. */
export async function completeProfileSteps(page: Page, role: MemberRole, options: WizardProfileOptions = {}): Promise<void> {
  await completeBasicInfo(page, role, options.basics);
  if (role === "FREELANCER") await completeFreelancerDetails(page, options.freelancer);
  else await completeCompany(page, options.company);
  if (options.pictures) await completePicture(page, role);
  else await skipStep(page, role, 6);
  if (role === "FREELANCER" && options.portfolio?.length) await completePortfolio(page, options.portfolio);
  else if (role === "CLIENT" && options.hiring) await completeHiringPreferences(page, options.hiring);
  else await skipStep(page, role, 7);
  await confirmReview(page, role);
}

/**
 * A new account of `account.role`: registered, email verified from the
 * outbox, and taken through the wizard to the membership step (9). Unpaid.
 */
export async function newAccountAtMembershipStep(page: Page, db: E2EDatabase, account: TestAccount, options: WizardProfileOptions = {}): Promise<void> {
  const role = memberRole(account);
  await registerWithRole(page, account, db);
  await verifyEmailViaOutbox(page, db, account.email);
  await page.goto("/onboarding");
  await completeProfileSteps(page, role, options);
  await expectStep(page, role, 9);
}

export function memberRole(account: Pick<TestAccount, "role">): MemberRole {
  if (account.role !== "FREELANCER" && account.role !== "CLIENT") throw new Error(`${account.role} accounts do not go through the setup wizard.`);
  return account.role;
}
