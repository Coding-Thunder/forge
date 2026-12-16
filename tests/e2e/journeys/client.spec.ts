// What: the client journey end to end through the real UI: registration as a client, the setup wizard (personal and company details, logo and photo, hiring preferences, company profile preview), plan selection and payment in the Razorpay simulator with the server's verification, the client dashboard, publishing a job, managing it (edit, pause, reopen), receiving proposals from two paying freelancers, reviewing their profiles, comparing, shortlisting, declining one, hiring the other, the contract with milestones (review, change request, approval and payment per the configured milestone mode), messaging, completing the contract, reviews, and spending and invoices with membership receipts and project payments kept apart. A second test pays a milestone through FORGE (Razorpay milestone mode, set on that test's own contract in forge_e2e): a failed attempt first, then the payment, with its own invoice and receipt kept apart from the membership.
// Inputs: new accounts (a client and two freelancers, or a client and one freelancer, each in its own browser context), forge_e2e (outbox links, records, platform settings, one contract's payment mode) and the Razorpay simulator.
// Outputs: Playwright results tagged @journey-client (the full journey also @smoke).
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";
import { pngFile, textFile } from "../support/files";
import { registerWithRole, verifyEmailViaOutbox } from "../support/flows/auth";
import {
  closeComparison,
  compareApplicants,
  declineInDrawer,
  openApplicantProfile,
  savePrivateNote,
  shortlistInDrawer,
} from "../support/flows/applicants";
import {
  acceptOffer,
  approveMilestone,
  completeContract,
  confirmMilestonePayment,
  expectMilestoneStatus,
  leaveReview,
  milestoneCard,
  openApplicant,
  recordMilestonePayment,
  requestMilestoneChanges,
  sendOffer,
  startMilestone,
  submitMilestoneWork,
} from "../support/flows/contracts";
import { applyToJob, editJob, jobCard, jobListingPath, openJobFromResults, pauseJob, postJob, reopenJob, searchJobs } from "../support/flows/jobs";
import { createMember } from "../support/flows/member";
import { expectMessage, openConversation, sendMessage, startConversation } from "../support/flows/messages";
import {
  completeBasicInfo,
  completeCompany,
  completeHiringPreferences,
  completePicture,
  confirmReview,
  continueAfterMembership,
  expectStep,
  finishWelcome,
} from "../support/flows/onboarding";
import { checkoutUi, chooseCheckoutOutcome, membershipPricing, payForMembership, rupees } from "../support/flows/payments";
import { dataCell, dataRow, definitionFor, escapeRegExp, expectStatCard, mainHeading } from "../support/flows/ui";
import { closeParties, openParty, type Party } from "../support/parties";

/** The milestone payment mode new contracts copy from the platform settings (OFF_PLATFORM unless an admin changed it). */
function configuredMilestoneMode(settings: Record<string, unknown> | null): "OFF_PLATFORM" | "RAZORPAY" {
  const features = settings?.features;
  const mode = typeof features === "object" && features !== null ? (features as Record<string, unknown>).milestonePaymentsMode : undefined;
  return mode === "RAZORPAY" ? "RAZORPAY" : "OFF_PLATFORM";
}

/** Client: settles an approved milestone the way the contract's payment mode says. */
async function settleMilestone(page: Page, mode: "OFF_PLATFORM" | "RAZORPAY", title: string, amount: number, reference: string): Promise<void> {
  if (mode === "OFF_PLATFORM") {
    await recordMilestonePayment(page, title, reference);
    return;
  }
  const card = milestoneCard(page, title);
  await card.getByRole("button", { name: `Pay ${rupees(amount)} with Razorpay` }).click();
  const dialog = checkoutUi.dialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(`${rupees(amount)}.00`);
  await dialog.getByRole("button", { name: "Pay successfully", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expectMilestoneStatus(page, title, "Approved", "Paid through FORGE");
}

test.describe("client journey", { tag: ["@journey-client", "@smoke"] }, () => {
  test("signs up, pays, publishes and manages a job, hires from two proposals, runs the contract to a review and sees spending and invoices", async ({
    page,
    browser,
    db,
    newAccount,
    pageHealthMonitor,
  }, testInfo) => {
    test.setTimeout(600_000);
    const client = newAccount("CLIENT");
    const hired = newAccount("FREELANCER");
    const declined = newAccount("FREELANCER");
    // A word only this test's job has, so searches find exactly this job among everything else in forge_e2e.
    const token = `cj${Date.now().toString(36)}w${testInfo.workerIndex}`;
    const firstTitle = `Checkout for a spice web shop ${token}`;
    const jobTitle = `Razorpay checkout and order emails for a spice shop ${token}`;
    const company = { companyName: `Lumen Spice Exports ${token}`, industry: "Food exports", website: "https://lumen-spice.example.com" };
    const [first, second] = [
      { title: "Checkout and payment flow", amount: 600_000 },
      { title: "Order emails and handover", amount: 600_000 },
    ] as const;
    const declineMessage = "Thank you for applying. We chose someone with more Razorpay experience.";
    const changeRequest = "Please add the GST line to the order summary before we approve this.";
    const clientMessage = "The first milestone looks good. Can you send the handover notes by Friday?";
    const freelancerReply = "Yes, the handover notes will be ready on Friday.";
    const clientReview = "Clear communication and a careful, well-tested checkout. We would hire again.";
    const freelancerReview = "Quick feedback and clear requirements. A pleasure to work with.";
    const pricing = await membershipPricing(db);
    const milestoneMode = configuredMilestoneMode(await db.platformSettings());

    let hiredParty: Party | null = null;
    let declinedParty: Party | null = null;

    try {
      hiredParty = await openParty(browser, testInfo, pageHealthMonitor);
      declinedParty = await openParty(browser, testInfo, pageHealthMonitor);
      const hiredPage = hiredParty.page;
      const declinedPage = declinedParty.page;

      await test.step("client: registers, picks the client role and verifies the email address", async () => {
        await registerWithRole(page, client, db);
        await verifyEmailViaOutbox(page, db, client.email);
        await page.goto("/onboarding");
        await expectStep(page, "CLIENT", 3);
      });

      await test.step("client: personal and company details, logo and photo, hiring preferences", async () => {
        await completeBasicInfo(page, "CLIENT", { city: "Kochi" });
        await completeCompany(page, company);
        await completePicture(page, "CLIENT", { logo: pngFile("lumen-logo.png", { rgb: [30, 90, 60] }) });
        await completeHiringPreferences(page, {
          categories: ["Web development", "Design and creative"],
          budgetFrom: "5000",
          budgetTo: "20000",
          experience: "Expert",
        });
      });

      await test.step("client: the company profile preview shows what freelancers will see", async () => {
        await expectStep(page, "CLIENT", 8);
        const basics = page.getByRole("region", { name: "Basic information" });
        await expect(basics).toContainText(client.fullName);
        await expect(basics).toContainText("Kochi, India");
        const companyPreview = page.getByRole("region", { name: "Your company" });
        await expect(companyPreview).toContainText(company.companyName);
        await expect(companyPreview).toContainText("11–50 people");
        await expect(companyPreview).toContainText(company.industry);
        await expect(companyPreview).toContainText(company.website);
        await expect(page.getByRole("region", { name: "Logo and photo" })).toContainText("Logo added. Photo added.");
        const hiring = page.getByRole("region", { name: "Hiring preferences" });
        await expect(hiring).toContainText("Web development, Design and creative");
        await expect(hiring).toContainText("₹5,000 to ₹20,000");
        await expect(hiring).toContainText("Expert");
        await confirmReview(page, "CLIENT");
      });

      await test.step("client: picks the annual plan, pays in the simulator, and the server verifies the payment", async () => {
        const annual = checkoutUi.planCard(page, "ANNUAL");
        await expect(annual).toContainText(new RegExp(`${escapeRegExp(rupees(pricing.annual))}\\s*for 12 months`));
        await expect(annual).toContainText(`Save ${rupees(12 * pricing.monthly - pricing.annual)}`);
        await payForMembership(page, "ANNUAL", { expectedAmount: rupees(pricing.annual) });
        await continueAfterMembership(page, "CLIENT");
        const userId = String((await db.findUserByEmail(client.email))?._id);
        const payments = await db.transactionsFor(userId, { kind: "SUBSCRIPTION_PAYMENT", status: "CAPTURED" });
        expect(payments, "one verified membership payment").toHaveLength(1);
        expect(payments[0]?.amount, "the annual price from the settings").toBe(pricing.annual);
        expect(payments[0]?.environment, "Razorpay test mode").toBe("TEST");
        const subscription = await db.currentSubscription(userId);
        expect(subscription?.status, "membership").toBe("ACTIVE");
        expect(subscription?.plan, "billing period").toBe("ANNUAL");
      });

      await test.step("client: the welcome step opens the client dashboard with the active membership", async () => {
        await finishWelcome(page, "CLIENT");
        await expect(mainHeading(page)).toBeVisible();
        const membership = page.getByRole("region", { name: "Membership", exact: true });
        await expect(membership).toContainText("Annual membership");
        await expect(membership).toContainText(/Active until .+\./);
        const numbers = page.getByRole("region", { name: "Your hiring in numbers" });
        await expectStatCard(numbers, "Published jobs", "0");
        await expectStatCard(numbers, "Applications received", "0");
        await expectStatCard(numbers, "Active contracts", "0");
      });

      await test.step("freelancers (two more browsers): become paying members", async () => {
        await Promise.all([
          createMember(hiredPage, db, hired, {
            basics: { city: "Kochi" },
            freelancer: { headline: `Next.js developer for checkouts and payments ${token}` },
            portfolio: [
              {
                title: "Spice shop storefront",
                description: "Catalogue, cart and Razorpay checkout for an online spice shop, with order emails.",
                link: "https://example.com/spice-storefront",
              },
            ],
          }),
          createMember(declinedPage, db, declined, {
            basics: { city: "Pune" },
            freelancer: {
              headline: `Front-end developer for small business sites ${token}`,
              experienceLevel: "Intermediate",
              yearsExperience: "3",
              hourlyRate: "900",
            },
          }),
        ]);
      });

      let jobId = "";
      let listing = "";
      await test.step("client: publishes a job from the dashboard", async () => {
        await page.goto("/client/dashboard");
        await page.getByRole("main").getByRole("link", { name: "Post a job" }).first().click();
        await page.waitForURL(/\/client\/jobs\/create$/);
        ({ jobId } = await postJob(page, { title: firstTitle }));
        listing = await jobListingPath(page);
        await page.goto("/client/jobs");
        await expect(mainHeading(page)).toHaveText("My jobs");
        const row = dataRow(page, "Open jobs", firstTitle);
        await expect(row).toHaveCount(1);
        await expect(await dataCell(page, "Open jobs", row, "Status")).toHaveText("Open");
        await expect(await dataCell(page, "Open jobs", row, "Proposals")).toHaveText("0");
      });

      await test.step("client: edits the title and the budget", async () => {
        await editJob(page, jobId, { title: jobTitle, budgetMax: "18000" });
        const details = page.getByRole("region", { name: "Details" });
        await expect(definitionFor(details, "Budget")).toHaveText("₹8,000 – ₹18,000");
        expect(await jobListingPath(page), "the public address does not change with the title").toBe(listing);
      });

      await test.step("client: pauses the job, and freelancers can no longer find or open it", async () => {
        await pauseJob(page);
        await page.goto("/client/jobs?tab=paused");
        await expect(dataRow(page, "Paused jobs", jobTitle)).toHaveCount(1);
        await searchJobs(hiredPage, token);
        await expect(hiredPage.getByText("No jobs match your search")).toBeVisible();
        await hiredPage.goto(listing);
        await expect(hiredPage.getByRole("heading", { name: "We could not find that page" })).toBeVisible();
        await expect(hiredPage.getByText(jobTitle)).toHaveCount(0);
      });

      await test.step("client: reopens the job, and it is listed again", async () => {
        await page.goto(`/client/jobs/${jobId}`);
        await reopenJob(page);
        await page.goto("/client/jobs");
        await expect(dataRow(page, "Open jobs", jobTitle)).toHaveCount(1);
        await searchJobs(hiredPage, token);
        await expect(jobCard(hiredPage, jobTitle)).toBeVisible();
      });

      let hiredProposalId = "";
      await test.step("freelancers: both send proposals", async () => {
        await openJobFromResults(hiredPage, jobTitle);
        const apply = hiredPage.getByRole("region", { name: "Apply to this job" });
        await expect(apply).toContainText("₹8,000");
        await expect(apply).toContainText("₹18,000");
        hiredProposalId = await applyToJob(hiredPage, { bid: "12000", deliveryDays: "14" });
        await declinedPage.goto(listing);
        await expect(mainHeading(declinedPage)).toHaveText(jobTitle);
        await applyToJob(declinedPage, {
          bid: "9000",
          deliveryDays: "10",
          coverLetter:
            "I build fast storefronts for small shops and can deliver the checkout page in ten days. I would reuse a tested cart component and keep you updated twice a week.",
        });
      });

      await test.step("client: is told about both proposals by notification and email", async () => {
        await page.goto("/client/notifications");
        await expect(page.getByRole("link", { name: new RegExp(`New proposal for ${escapeRegExp(jobTitle)}`) })).toHaveCount(2);
        await db.waitFor(
          async () => {
            const found = await db.emailsTo(client.email, `New proposal: ${jobTitle}`);
            return found.length === 2 && found.every((email) => email.status === "SENT");
          },
          { message: "two proposal emails to the client, delivered" },
        );
        await page.goto("/client/dashboard");
        const numbers = page.getByRole("region", { name: "Your hiring in numbers" });
        await expectStatCard(numbers, "Published jobs", "1");
        await expectStatCard(numbers, "Applications received", "2");
        await expect(numbers).toContainText("2 proposals to review");
      });

      await test.step("client: compares the two proposals side by side", async () => {
        const table = await compareApplicants(page, jobId, [hired.fullName, declined.fullName]);
        await expect(table).toContainText(hired.fullName);
        await expect(table).toContainText(declined.fullName);
        await expect(table).toContainText("₹12,000");
        await expect(table).toContainText("₹9,000");
        await expect(table).toContainText("14 days");
        await expect(table).toContainText("10 days");
        await closeComparison(page);
      });

      let hiredUsername = "";
      await test.step("client: opens a proposal from its notification and reviews the applicant's profile", async () => {
        await page.goto("/client/notifications");
        await page
          .getByRole("link", { name: new RegExp(`New proposal for ${escapeRegExp(jobTitle)}.*${escapeRegExp(hired.fullName)}`) })
          .click();
        await page.waitForURL((url) => url.searchParams.get("proposal") === hiredProposalId);
        const drawer = page.getByRole("dialog", { name: hired.fullName });
        await expect(drawer).toBeVisible();
        await expect(definitionFor(drawer, "Bid")).toContainText("₹12,000");
        await expect(definitionFor(drawer, "Delivery")).toHaveText("14 days");
        await expect(definitionFor(drawer, "Skill match")).toContainText("2 of 2 job skills");
        await expect(drawer.getByRole("region", { name: "Cover letter" })).toContainText("Razorpay checkouts on Next.js");
        hiredUsername = await openApplicantProfile(page, drawer, hired.fullName);
        await expect(page.getByText(`Next.js developer for checkouts and payments ${token}`).first()).toBeVisible();
        await expect(page.getByRole("region", { name: "Portfolio" })).toContainText("Spice shop storefront");
        await expect(page.getByRole("region", { name: "Skills" })).toContainText("TypeScript");
      });

      await test.step("client: shortlists one applicant with a private note", async () => {
        const drawer = await openApplicant(page, jobId, hired.fullName);
        await shortlistInDrawer(drawer);
        await savePrivateNote(drawer, "Strongest Razorpay experience. Ask about GST invoices.");
      });

      await test.step("client: declines the other applicant with a message", async () => {
        const drawer = await openApplicant(page, jobId, declined.fullName);
        await declineInDrawer(page, drawer, declined.fullName, declineMessage);
      });

      await test.step("declined freelancer: is told and sees the proposal as not selected", async () => {
        await declinedPage.goto("/dashboard/notifications");
        await declinedPage.getByRole("link", { name: /Update on your proposal/ }).click();
        await declinedPage.waitForURL(/\/dashboard\/applications\/[a-f0-9]{24}$/);
        await expect(declinedPage.getByText("Not selected", { exact: true }).first()).toBeVisible();
        await declinedPage.goto("/dashboard/applications");
        const card = declinedPage.getByRole("article").filter({ has: declinedPage.getByRole("link", { name: jobTitle, exact: true }) });
        await expect(card).toContainText("Not selected");
      });

      let contractId = "";
      await test.step("client: hires the shortlisted freelancer with a two-milestone contract offer", async () => {
        const drawer = await openApplicant(page, jobId, hired.fullName);
        await expect(drawer.getByText("Shortlisted", { exact: true }).first()).toBeVisible();
        contractId = await sendOffer(page, drawer, {
          amount: "12000",
          milestones: [
            { title: first.title, amount: String(first.amount / 100) },
            { title: second.title, amount: String(second.amount / 100) },
          ],
        });
        await expect(page.getByText(`Waiting for ${hired.fullName} to answer your offer`)).toBeVisible();
        await page.goto("/client/contracts?tab=offers");
        await expect(page.getByRole("article").filter({ hasText: jobTitle })).toContainText("Offer pending");
      });

      await test.step("hired freelancer: accepts the offer, and the job is filled", async () => {
        await hiredPage.goto("/dashboard/notifications");
        await hiredPage.getByRole("link", { name: /New contract offer/ }).click();
        await hiredPage.waitForURL(new RegExp(`/dashboard/projects/${contractId}$`));
        await acceptOffer(hiredPage);
        await page.goto(`/client/contracts/${contractId}`);
        await expect(page.getByRole("region", { name: "Activity" })).toContainText("Offer accepted");
        await expectMilestoneStatus(page, first.title, "Not started");
        await expectMilestoneStatus(page, second.title, "Not started");
        await page.goto("/client/jobs?tab=closed");
        const row = dataRow(page, "Closed and filled jobs", jobTitle);
        await expect(row).toHaveCount(1);
        await expect(await dataCell(page, "Closed and filled jobs", row, "Status")).toHaveText("Filled");
        await expect(await dataCell(page, "Closed and filled jobs", row, "Hired")).toHaveText("1 of 1");
      });

      await test.step("hired freelancer: starts the first milestone and submits the work with a link and a file", async () => {
        await hiredPage.goto(`/dashboard/projects/${contractId}`);
        await startMilestone(hiredPage, first.title);
        await submitMilestoneWork(hiredPage, first.title, {
          note: "The checkout and the Razorpay payment are ready to review on the preview site.",
          links: "https://example.com/spice-checkout-preview",
          file: textFile("checkout-notes.txt", "Checkout milestone notes: cart, payment and confirmation.\n"),
        });
      });

      await test.step("client: reviews the submitted work and asks for a change", async () => {
        await page.goto(`/client/contracts/${contractId}`);
        const card = milestoneCard(page, first.title);
        await expectMilestoneStatus(page, first.title, "Submitted for review");
        await expect(card).toContainText("The checkout and the Razorpay payment are ready to review on the preview site.");
        await expect(card.getByRole("link", { name: /example\.com\/spice-checkout-preview/ })).toHaveAttribute(
          "href",
          "https://example.com/spice-checkout-preview",
        );
        const file = card.getByRole("link", { name: /checkout-notes\.txt/ });
        await expect(file).toBeVisible();
        const href = await file.getAttribute("href");
        expect(href, "the deliverable is served through the private file route").toMatch(/^\/api\/files\//);
        const download = await page.request.get(href ?? "");
        expect(download.status(), "the client can open the private deliverable").toBe(200);
        expect(await download.text()).toContain("Checkout milestone notes");
        await requestMilestoneChanges(page, first.title, changeRequest);
      });

      await test.step("hired freelancer: makes the change and resubmits", async () => {
        await hiredPage.goto(`/dashboard/projects/${contractId}`);
        await expectMilestoneStatus(hiredPage, first.title, "Changes requested");
        await expect(milestoneCard(hiredPage, first.title)).toContainText(changeRequest);
        await submitMilestoneWork(hiredPage, first.title, {
          note: "The order summary now shows the GST line. The preview site has the update.",
          resubmit: true,
        });
      });

      await test.step(`client: approves the first milestone and settles it (${milestoneMode === "RAZORPAY" ? "pays through FORGE" : "records a payment made outside FORGE"})`, async () => {
        await page.goto(`/client/contracts/${contractId}`);
        await expectMilestoneStatus(page, first.title, "Submitted for review");
        await expect(milestoneCard(page, first.title)).toContainText("The order summary now shows the GST line.");
        await approveMilestone(page, first.title, "Looks right on mobile and desktop. Thank you.");
        await settleMilestone(page, milestoneMode, first.title, first.amount, "UPI 7731 0042");
      });

      await test.step("hired freelancer: confirms the payment and delivers the second milestone", async () => {
        await hiredPage.goto(`/dashboard/projects/${contractId}`);
        if (milestoneMode === "OFF_PLATFORM") await confirmMilestonePayment(hiredPage, first.title);
        else await expectMilestoneStatus(hiredPage, first.title, "Approved", "Paid through FORGE");
        await startMilestone(hiredPage, second.title);
        await submitMilestoneWork(hiredPage, second.title, {
          note: "Order emails are live and the handover notes are in the shared folder.",
        });
      });

      await test.step("client: approves and settles the second milestone", async () => {
        await page.goto(`/client/contracts/${contractId}`);
        await expectMilestoneStatus(page, second.title, "Submitted for review");
        await approveMilestone(page, second.title);
        await settleMilestone(page, milestoneMode, second.title, second.amount, "UPI 7731 0043");
        if (milestoneMode === "OFF_PLATFORM") {
          await expectMilestoneStatus(page, first.title, "Approved", "Paid outside FORGE, receipt confirmed");
        }
      });

      await test.step("client and freelancer: message each other about the contract", async () => {
        await startConversation(page, page.getByRole("main"), "Message freelancer", hired.fullName);
        await sendMessage(page, hired.fullName, clientMessage);
        await openConversation(hiredPage, "/dashboard/messages", client.fullName);
        await expectMessage(hiredPage, client.fullName, clientMessage);
        await sendMessage(hiredPage, client.fullName, freelancerReply);
        await expectMessage(page, hired.fullName, freelancerReply);
      });

      await test.step("client: completes the contract", async () => {
        await page.goto(`/client/contracts/${contractId}`);
        await expect(page.getByText("Every milestone is approved")).toBeVisible();
        await completeContract(page);
        await expect(page.getByText("Completed", { exact: true }).first()).toBeVisible();
        await page.goto("/client/contracts?tab=completed");
        await expect(page.getByRole("article").filter({ hasText: jobTitle })).toContainText("Completed");
      });

      await test.step("client: reviews the freelancer, and the review appears on the public profile", async () => {
        await page.goto(`/client/contracts/${contractId}`);
        await leaveReview(page, { rating: 5, comment: clientReview });
        await page.goto(`/freelancers/${hiredUsername}`);
        const reviews = page.getByRole("region", { name: "Reviews" });
        await expect(reviews).toContainText(clientReview);
        await expect(reviews.getByRole("img", { name: "5 out of 5 stars" })).toBeVisible();
        await expect(reviews).toContainText("1 review");
      });

      await test.step("hired freelancer: reviews the client, and the client sees it on the contract", async () => {
        await hiredPage.goto(`/dashboard/projects/${contractId}`);
        await leaveReview(hiredPage, { rating: 4, comment: freelancerReview });
        await page.goto(`/client/contracts/${contractId}`);
        const reviews = page.getByRole("region", { name: "Reviews", exact: true });
        await expect(reviews).toContainText(`${hired.fullName}'s review of you`);
        await expect(reviews).toContainText(freelancerReview);
        await expect(reviews.getByRole("img", { name: "Rated 4 out of 5" })).toBeVisible();
      });

      await test.step("client: spending shows the project payments apart from the membership, which has its own receipt and invoice", async () => {
        const userId = String((await db.findUserByEmail(client.email))?._id);
        const projectTotal = first.amount + second.amount;
        await page.goto("/client/payments");
        await expect(mainHeading(page)).toHaveText("Payments and billing");

        const spending = page.getByRole("region", { name: "Milestone payments", exact: true });
        await expectStatCard(spending, "Paid through FORGE", rupees(milestoneMode === "RAZORPAY" ? projectTotal : 0));
        await expectStatCard(spending, "Recorded as paid outside FORGE", rupees(milestoneMode === "OFF_PLATFORM" ? projectTotal : 0));
        await expectStatCard(spending, "Approved, not yet paid", rupees(0));

        const membershipPayments = dataRow(page, "Membership payments", rupees(pricing.annual));
        await expect(membershipPayments, "only the membership payment is listed with membership payments").toHaveCount(1);
        await expect(await dataCell(page, "Membership payments", membershipPayments, "Membership")).toHaveText("Annual membership");
        await expect(await dataCell(page, "Membership payments", membershipPayments, "Status")).toContainText("Paid");

        const invoices = await db.invoicesFor(userId);
        const membershipInvoice = invoices.find((invoice) => invoice.subscription);
        expect(membershipInvoice, "the membership invoice").toBeTruthy();
        const number = String(membershipInvoice?.number);
        expect(invoices, "an invoice for the membership, plus one per milestone paid through FORGE").toHaveLength(milestoneMode === "RAZORPAY" ? 3 : 1);

        const records = await db.transactionsFor(userId, { kind: "MILESTONE_OFF_PLATFORM_RECORD" });
        const onPlatform = await db.transactionsFor(userId, { kind: "MILESTONE_PAYMENT", status: "CAPTURED" });
        if (milestoneMode === "OFF_PLATFORM") {
          expect(records.map((record) => [record.amount, record.status, record.environment]), "two off-platform records, not processed by FORGE").toEqual([
            [second.amount, "RECORDED", "NONE"],
            [first.amount, "RECORDED", "NONE"],
          ]);
          expect(onPlatform, "no milestone payment went through Razorpay").toHaveLength(0);
          // Scoped to the region: while React streams the page, a hidden copy of the section can sit at the end of <body>.
          await expect(
            page.getByRole("region", { name: "Payments made through FORGE", exact: true }).getByText("No milestone payments through FORGE"),
          ).toBeVisible();
        } else {
          expect(onPlatform.map((payment) => payment.amount)).toEqual([second.amount, first.amount]);
          await expect(dataRow(page, "Milestone payments made through FORGE", first.title)).toHaveCount(1);
          await expect(dataRow(page, "Milestone payments made through FORGE", second.title)).toHaveCount(1);
        }

        const invoiceRow = dataRow(page, "Invoices", number);
        await expect(invoiceRow).toHaveCount(1);
        await expect(await dataCell(page, "Invoices", invoiceRow, "Total")).toHaveText(rupees(pricing.annual));

        const receipts = await db.emailsTo(client.email, /Receipt /);
        expect(receipts.map((email) => email.subject), "receipts only for payments FORGE processed").toEqual(
          milestoneMode === "RAZORPAY" ? expect.arrayContaining([`Receipt ${number}`]) : [`Receipt ${number}`],
        );

        await invoiceRow.getByRole("link", { name: number }).click();
        await page.waitForURL(new RegExp(`/invoices/${String(membershipInvoice?._id)}$`));
        await expect(mainHeading(page)).toHaveText(number);
        const invoice = page.getByRole("article", { name: number });
        await expect(invoice).toContainText("Subscription payment");
        await expect(invoice).toContainText(company.companyName);
        await expect(invoice).toContainText(rupees(pricing.annual));
        // The payment environment is an admin-only label (§21): members see no test-mode wording.
        await expect(invoice).not.toContainText(/test mode/i);
        await page.getByRole("link", { name: "Back to billing" }).click();
        await page.waitForURL(/\/client\/payments$/);
      });

      await test.step("client: the dashboard sums up the finished hire, without membership fees in project spending", async () => {
        await page.goto("/client/dashboard");
        const numbers = page.getByRole("region", { name: "Your hiring in numbers" });
        await expectStatCard(numbers, "Published jobs", "1");
        await expectStatCard(numbers, "Open jobs", "0");
        await expectStatCard(numbers, "Applications received", "2");
        await expectStatCard(numbers, "Active contracts", "0");
        await expectStatCard(numbers, "Completed contracts", "1");
        const spending = page.getByRole("region", { name: "Project spending" });
        await expect(spending).toContainText("Membership fees are not included.");
        const projectTotal = first.amount + second.amount;
        await expectStatCard(spending, "Paid through FORGE", rupees(milestoneMode === "RAZORPAY" ? projectTotal : 0));
        await expectStatCard(spending, "Recorded as paid outside FORGE", rupees(milestoneMode === "OFF_PLATFORM" ? projectTotal : 0));
      });
    } finally {
      await closeParties([hiredParty, declinedParty]);
    }
  });
});

test.describe("client journey: milestones paid through FORGE", { tag: ["@journey-client"] }, () => {
  test("on a contract in Razorpay milestone mode a failed payment changes nothing, and a paid milestone gets its own invoice and receipt, apart from the membership", async ({
    page,
    browser,
    db,
    sim,
    newAccount,
    pageHealthMonitor,
  }, testInfo) => {
    test.setTimeout(300_000);
    const client = newAccount("CLIENT");
    const freelancer = newAccount("FREELANCER");
    const token = `cr${Date.now().toString(36)}w${testInfo.workerIndex}`;
    const jobTitle = `Payment reminders for a tiffin service ${token}`;
    const milestone = { title: "Reminder emails and payment links", amount: 750_000 };
    const pay = `Pay ${rupees(milestone.amount)} with Razorpay`;
    let freelancerParty: Party | null = null;

    try {
      freelancerParty = await openParty(browser, testInfo, pageHealthMonitor);
      const freelancerPage = freelancerParty.page;

      let clientId = "";
      await test.step("client and freelancer (second browser): become paying members", async () => {
        const [member] = await Promise.all([
          createMember(page, db, client),
          createMember(freelancerPage, db, freelancer, { freelancer: { headline: `Node.js developer for payment reminders ${token}` } }),
        ]);
        clientId = member.userId;
      });

      let contractId = "";
      await test.step("client: hires the freelancer for one milestone on a contract paid through FORGE", async () => {
        const { jobId } = await postJob(page, { title: jobTitle, budgetMin: "5000", budgetMax: "9000" });
        const listing = await jobListingPath(page);
        await freelancerPage.goto(listing);
        await applyToJob(freelancerPage, { bid: "7500", deliveryDays: "7" });
        const drawer = await openApplicant(page, jobId, freelancer.fullName);
        contractId = await sendOffer(page, drawer, {
          amount: String(milestone.amount / 100),
          milestones: [{ title: milestone.title, amount: String(milestone.amount / 100) }],
        });
        // Fixture: a contract copies the platform's milestone payment mode when the offer is sent (OFF_PLATFORM in
        // forge_e2e). Switching that shared setting would change the contracts other tests create at the same time, so
        // only this contract is put in RAZORPAY mode: the state an offer sent under that setting has.
        await db.setContractPaymentMode(contractId, "RAZORPAY");
        await page.reload();
        await expect(page.getByRole("region", { name: "Summary" })).toContainText("The client pays each approved milestone through FORGE with Razorpay.");
      });

      await test.step("freelancer: accepts the offer and submits the milestone", async () => {
        await freelancerPage.goto(`/dashboard/projects/${contractId}`);
        await acceptOffer(freelancerPage);
        await startMilestone(freelancerPage, milestone.title);
        await submitMilestoneWork(freelancerPage, milestone.title, {
          note: "Reminder emails go out three days before each due date, with a payment link.",
        });
      });

      await test.step("client: approves the milestone, which is paid through FORGE rather than recorded", async () => {
        await page.goto(`/client/contracts/${contractId}`);
        await approveMilestone(page, milestone.title);
        const card = milestoneCard(page, milestone.title);
        await expect(card.getByRole("button", { name: pay })).toBeEnabled();
        await expect(card.getByRole("button", { name: `Record payment for ${milestone.title}` })).toHaveCount(0);
      });

      await test.step("client: a failed payment shows the reason with Try again and leaves the milestone unpaid", async () => {
        const card = milestoneCard(page, milestone.title);
        await card.getByRole("button", { name: pay }).click();
        const dialog = checkoutUi.dialog(page);
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText(`${rupees(milestone.amount)}.00`);
        await chooseCheckoutOutcome(page, "Fail payment");
        await sim.waitForEvents({ email: client.email, event: "payment.failed" });
        await chooseCheckoutOutcome(page, "Close");
        await expect(dialog).toBeHidden();
        await expect(card.getByRole("alert").filter({ hasText: "You can try again.", has: page.getByRole("button", { name: "Try again" }) })).toBeVisible();
        await db.waitFor(async () => (await db.latestTransaction(clientId, "MILESTONE_PAYMENT"))?.status === "FAILED", {
          message: "the milestone payment to be recorded as failed",
        });
        await page.reload();
        await expectMilestoneStatus(page, milestone.title, "Approved", "Not paid yet");
        expect(await db.invoicesFor(clientId), "no invoice for a failed payment").toHaveLength(1);
      });

      await test.step("client: pays the milestone from Payments and billing", async () => {
        await page.goto("/client/payments");
        const spending = page.getByRole("region", { name: "Milestone payments", exact: true });
        await expectStatCard(spending, "Approved, not yet paid", rupees(milestone.amount));
        await expectStatCard(spending, "Paid through FORGE", rupees(0));
        const unpaid = page.getByRole("region", { name: "Approved, not yet paid" });
        await expect(unpaid.getByRole("link", { name: milestone.title })).toBeVisible();
        await unpaid.getByRole("button", { name: pay }).click();
        const dialog = checkoutUi.dialog(page);
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText(`${rupees(milestone.amount)}.00`);
        await chooseCheckoutOutcome(page, "Pay successfully");
        await expect(dialog).toBeHidden();
        await expect(unpaid).toContainText("Nothing to pay right now");
        await expectStatCard(spending, "Paid through FORGE", rupees(milestone.amount));
        await expectStatCard(spending, "Recorded as paid outside FORGE", rupees(0));
        await expectStatCard(spending, "Approved, not yet paid", rupees(0));
      });

      await test.step("both sides see the milestone paid through FORGE, and the freelancer is told", async () => {
        await page.goto(`/client/contracts/${contractId}`);
        await expectMilestoneStatus(page, milestone.title, "Approved", "Paid through FORGE");
        await expect(definitionFor(page.getByRole("region", { name: "Summary" }), "Paid through FORGE")).toHaveText(rupees(milestone.amount));
        await freelancerPage.goto("/dashboard/notifications");
        await freelancerPage.getByRole("link", { name: /Milestone paid through FORGE/ }).click();
        await freelancerPage.waitForURL(new RegExp(`/dashboard/projects/${contractId}$`));
        await expectMilestoneStatus(freelancerPage, milestone.title, "Approved", "Paid through FORGE");
        await db.latestEmailTo(freelancer.email, `Milestone paid: ${milestone.title}`);
        await freelancerPage.goto("/dashboard/earnings");
        const row = dataRow(freelancerPage, "Earnings by contract", jobTitle);
        await expect(row).toHaveCount(1);
        await expect(await dataCell(freelancerPage, "Earnings by contract", row, "Paid through FORGE")).toHaveText(rupees(milestone.amount));
        await expect(await dataCell(freelancerPage, "Earnings by contract", row, "Paid outside FORGE (confirmed)")).toHaveText("—");
      });

      await test.step("client: the milestone payment has its own invoice and receipt, listed apart from the membership", async () => {
        const captured = await db.transactionsFor(clientId, { kind: "MILESTONE_PAYMENT", status: "CAPTURED" });
        expect(captured.map((tx) => [tx.amount, tx.environment]), "one milestone payment captured in Razorpay test mode").toEqual([[milestone.amount, "TEST"]]);
        expect(await db.transactionsFor(clientId, { kind: "MILESTONE_PAYMENT", status: "FAILED" }), "the failed attempt").toHaveLength(1);
        expect(await db.transactionsFor(clientId, { kind: "MILESTONE_OFF_PLATFORM_RECORD" }), "no off-platform record").toHaveLength(0);
        const invoices = await db.invoicesFor(clientId);
        expect(invoices, "the membership invoice and the milestone invoice").toHaveLength(2);
        const membershipNumber = String(invoices.find((invoice) => invoice.subscription)?.number);
        const milestoneInvoice = invoices.find((invoice) => invoice.milestone);
        expect(milestoneInvoice, "an invoice for the milestone").toBeTruthy();
        const milestoneNumber = String(milestoneInvoice?.number);
        const receipts = await db.waitFor(
          async () => {
            const found = await db.emailsTo(client.email, /Receipt /);
            return found.length === 2 ? found : null;
          },
          { message: "a receipt for the membership and one for the milestone" },
        );
        expect(receipts.map((email) => email.subject).sort()).toEqual([`Receipt ${membershipNumber}`, `Receipt ${milestoneNumber}`].sort());

        await page.goto("/client/payments");
        await expect(dataRow(page, "Membership payments", rupees(milestone.amount)), "the milestone is not a membership payment").toHaveCount(0);
        const attempts = dataRow(page, "Milestone payments made through FORGE", `Milestone: ${milestone.title}`);
        await expect(attempts, "the failed attempt and the payment").toHaveCount(2);
        await expect(attempts.filter({ hasText: "Failed" })).toHaveCount(1);
        const paid = attempts.filter({ hasText: milestoneNumber });
        await expect(paid).toHaveCount(1);
        await expect(await dataCell(page, "Milestone payments made through FORGE", paid, "Amount")).toHaveText(rupees(milestone.amount));
        await expect(await dataCell(page, "Milestone payments made through FORGE", paid, "Status")).toContainText("Paid");
        await expect(dataRow(page, "Invoices", membershipNumber)).toHaveCount(1);
        const invoiceRow = dataRow(page, "Invoices", milestoneNumber);
        await expect(invoiceRow).toHaveCount(1);
        await expect(await dataCell(page, "Invoices", invoiceRow, "Total")).toHaveText(rupees(milestone.amount));

        await paid.getByRole("link", { name: milestoneNumber }).click();
        await page.waitForURL(new RegExp(`/invoices/${String(milestoneInvoice?._id)}$`));
        const invoice = page.getByRole("article", { name: milestoneNumber });
        await expect(invoice).toContainText("Milestone payment");
        await expect(invoice).toContainText(milestone.title);
        await expect(invoice).toContainText(rupees(milestone.amount));
        await expect(invoice).not.toContainText(/test mode/i);
      });
    } finally {
      await closeParties([freelancerParty]);
    }
  });
});
