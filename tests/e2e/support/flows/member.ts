// What: a paying FORGE member created through the real UI in one call: register, verify the email from the outbox, complete the setup wizard, pay for the membership in the Razorpay simulator, finish on the dashboard.
// Inputs: a Playwright page, the forge_e2e helper, a TestAccount (FREELANCER or CLIENT) and optional wizard data and plan.
// Outputs: the browser on the role's dashboard with an ACTIVE membership; the user's id from forge_e2e.
import { expect, type Page } from "@playwright/test";
import type { TestAccount } from "../accounts";
import type { E2EDatabase } from "../db";
import { continueAfterMembership, finishWelcome, memberRole, newAccountAtMembershipStep, type WizardProfileOptions } from "./onboarding";
import { payForMembership, type Plan } from "./payments";

export interface MemberOptions extends WizardProfileOptions {
  plan?: Plan;
}

export interface Member {
  account: TestAccount;
  userId: string;
}

export async function createMember(page: Page, db: E2EDatabase, account: TestAccount, options: MemberOptions = {}): Promise<Member> {
  const role = memberRole(account);
  await newAccountAtMembershipStep(page, db, account, options);
  await payForMembership(page, options.plan ?? "MONTHLY");
  await continueAfterMembership(page, role);
  await finishWelcome(page, role);
  const user = await db.findUserByEmail(account.email);
  expect(user?.onboarding?.completedAt, "onboarding is complete").toBeTruthy();
  return { account, userId: String(user?._id) };
}
