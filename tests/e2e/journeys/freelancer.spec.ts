// What: the freelancer journey end to end through the real UI: registration, the setup wizard (profile, skills and experience, photo, portfolio, preview), plan selection and payment in the Razorpay simulator with the server's verification, the dashboard, job search with filters, the job page, a proposal and tracking it, notifications, messages with the client, accepting the contract offer, delivering a milestone, and the earnings and payment history. The client's side (a paying client who posts the job, messages, sends the offer, approves the milestone and records its payment) runs in a second browser context.
// Inputs: two new accounts (freelancer and client), forge_e2e (outbox links and records), the Razorpay simulator.
// Outputs: Playwright results tagged @journey-freelancer and @smoke.
import { clientIpFor } from "../support/accounts";
import { E2E_APP_URL } from "../support/constants";
import { expect, test } from "../support/fixtures";
import { pngFile, textFile } from "../support/files";
import { registerWithRole, verifyEmailViaOutbox } from "../support/flows/auth";
import {
  acceptOffer,
  approveMilestone,
  confirmMilestonePayment,
  expectMilestoneStatus,
  openApplicant,
  recordMilestonePayment,
  sendOffer,
  startMilestone,
  submitMilestoneWork,
} from "../support/flows/contracts";
import { applyToJob, categoryFilter, checkFilter, jobCard, openJobFromResults, postJob, radioFilter, searchJobs, withJobFilters } from "../support/flows/jobs";
import { createMember } from "../support/flows/member";
import { expectMessage, openConversation, sendMessage, startConversation } from "../support/flows/messages";
import {
  completeBasicInfo,
  completeFreelancerDetails,
  completePicture,
  completePortfolio,
  confirmReview,
  continueAfterMembership,
  DEFAULT_FREELANCER_DETAILS,
  expectStep,
  finishWelcome,
} from "../support/flows/onboarding";
import { checkoutUi, payForMembership } from "../support/flows/payments";
import { dataCell, dataRow, definitionFor, escapeRegExp, mainHeading } from "../support/flows/ui";

test.describe("freelancer journey", { tag: ["@journey-freelancer", "@smoke"] }, () => {
  test("signs up, pays, finds and wins a job, delivers a milestone and sees earnings and payment history", async ({
    page,
    browser,
    db,
    newAccount,
    pageHealthMonitor,
  }, testInfo) => {
    test.setTimeout(360_000);
    const freelancer = newAccount("FREELANCER");
    const client = newAccount("CLIENT");
    // A word only this test's job has, so the search finds exactly that job among everything else in forge_e2e.
    const token = `jr${Date.now().toString(36)}w${testInfo.workerIndex}`;
    const jobTitle = `Razorpay checkout for a spice shop ${token}`;
    const [first, second] = [
      { title: "Checkout and payment flow", amount: "6000" },
      { title: "Order emails and handover", amount: "6000" },
    ] as const;
    const clientMessage = "Thanks for the proposal. Could you start on Monday?";
    const freelancerReply = "Yes, Monday works. I will share a plan for the first milestone.";

    // The client works in a second browser context with the same device, locale and time zone and its own client IP; the page-health check watches it too.
    const use = testInfo.project.use;
    const clientContext = await browser.newContext({
      baseURL: use.baseURL ?? E2E_APP_URL,
      viewport: use.viewport,
      userAgent: use.userAgent,
      deviceScaleFactor: use.deviceScaleFactor,
      isMobile: use.isMobile,
      hasTouch: use.hasTouch,
      locale: use.locale,
      timezoneId: use.timezoneId,
      extraHTTPHeaders: { "X-Forwarded-For": clientIpFor(testInfo) },
    });
    pageHealthMonitor.watchContext(clientContext);
    const clientPage = await clientContext.newPage();

    try {
      await test.step("freelancer: registers, picks the freelancer role and verifies the email address", async () => {
        await registerWithRole(page, freelancer, db);
        await verifyEmailViaOutbox(page, db, freelancer.email);
        await page.goto("/onboarding");
        await expectStep(page, "FREELANCER", 3);
      });

      await test.step("freelancer: profile, skills and experience, photo and portfolio", async () => {
        await completeBasicInfo(page, "FREELANCER", { city: "Kochi" });
        await completeFreelancerDetails(page);
        await completePicture(page, "FREELANCER");
        await completePortfolio(page, [
          {
            title: "Spice shop storefront",
            description: "Catalogue, cart and checkout for an online spice shop, with order emails.",
            link: "https://example.com/spice-storefront",
            image: pngFile("storefront.png", { rgb: [190, 90, 30] }),
          },
        ]);
      });

      await test.step("freelancer: the profile preview shows what clients will see", async () => {
        await expectStep(page, "FREELANCER", 8);
        const basics = page.getByRole("region", { name: "Basic information" });
        await expect(basics).toContainText(freelancer.fullName);
        await expect(basics).toContainText("Kochi, India");
        const work = page.getByRole("region", { name: "Your work" });
        await expect(work).toContainText(DEFAULT_FREELANCER_DETAILS.headline);
        await expect(work).toContainText(DEFAULT_FREELANCER_DETAILS.skills.join(", "));
        await expect(work).toContainText("Expert, 6 years");
        await expect(page.getByRole("region", { name: "Profile photo" })).toContainText("Added.");
        await expect(page.getByRole("region", { name: "Portfolio" })).toContainText("1 project added.");
        await confirmReview(page, "FREELANCER");
      });

      await test.step("freelancer: picks the monthly plan, pays in the simulator, and the server verifies the payment", async () => {
        await expect(checkoutUi.planCard(page, "MONTHLY")).toContainText("₹79 for each of your first 2 monthly payments, then ₹99 a month.");
        await payForMembership(page, "MONTHLY", { expectedAmount: "₹79" });
        await continueAfterMembership(page, "FREELANCER");
        const user = await db.findUserByEmail(freelancer.email);
        const userId = String(user?._id);
        expect(await db.transactionsFor(userId, { status: "CAPTURED" }), "one verified payment").toHaveLength(1);
        expect((await db.currentSubscription(userId))?.status, "membership").toBe("ACTIVE");
      });

      await test.step("freelancer: the welcome step opens the dashboard, which shows the active membership", async () => {
        await finishWelcome(page, "FREELANCER");
        await expect(mainHeading(page)).toBeVisible();
        const membership = page.getByRole("region", { name: "Membership", exact: true });
        await expect(membership).toContainText("Monthly membership");
        await expect(membership).toContainText(/Active until .+\./);
        expect((await db.findUserByEmail(freelancer.email))?.onboarding?.completedAt, "setup is complete").toBeTruthy();
      });

      let jobId = "";
      await test.step("client (second browser): becomes a paying member and posts a job", async () => {
        await createMember(clientPage, db, client);
        ({ jobId } = await postJob(clientPage, {
          title: jobTitle,
          attachment: textFile("checkout-brief.txt", "Checkout brief: cart, payment and order emails.\n"),
        }));
      });

      await test.step("freelancer: searches jobs and narrows the results with filters", async () => {
        await searchJobs(page, token);
        await expect(jobCard(page, jobTitle)).toBeVisible();
        await withJobFilters(page, async (panel) => {
          await checkFilter(panel, "Experience level", "Entry level", "experience", "ENTRY");
        });
        await expect(page.locator("#main-content").getByText("No jobs match your search")).toBeVisible();
        await expect(jobCard(page, jobTitle)).toHaveCount(0);
        await withJobFilters(page, async (panel) => {
          await panel.getByRole("group", { name: "Experience level" }).getByRole("checkbox", { name: "Entry level", exact: true }).uncheck();
          await page.waitForURL((url) => !url.searchParams.has("experience"));
          await checkFilter(panel, "Experience level", "Expert", "experience", "EXPERT");
          await radioFilter(panel, "Budget type", "Fixed price", "type", "FIXED");
          await categoryFilter(panel, "Web development", "web-development");
        });
        await expect(jobCard(page, jobTitle)).toBeVisible();
        await expect(page.getByText(`1 job for “${token}” with 3 filters`, { exact: true })).toBeVisible();
      });

      let proposalId = "";
      await test.step("freelancer: opens the job, reads the details and sends a proposal", async () => {
        await openJobFromResults(page, jobTitle);
        const apply = page.getByRole("region", { name: "Apply to this job" });
        await expect(apply).toContainText("Fixed budget");
        await expect(apply).toContainText("₹8,000");
        const details = page.getByRole("region", { name: "Job details" });
        await expect(definitionFor(details, "Experience level")).toHaveText("Expert");
        await expect(definitionFor(details, "Budget type")).toHaveText("Fixed price");
        await expect(page.getByRole("region", { name: "Description" })).toContainText("checkout page for our spice web shop");
        await expect(page.getByRole("region", { name: "Attachments" })).toContainText("checkout-brief.txt");
        proposalId = await applyToJob(page, { bid: "12000", deliveryDays: "14" });
        await expect(mainHeading(page)).toHaveText(jobTitle);
      });

      const proposalCard = page.getByRole("article").filter({ has: page.getByRole("link", { name: jobTitle, exact: true }) });
      await test.step("freelancer: tracks the proposal in My proposals", async () => {
        await page.goto("/dashboard/applications");
        await expect(mainHeading(page)).toHaveText("My proposals");
        await expect(proposalCard).toContainText("Submitted");
        await expect(proposalCard).toContainText("₹12,000");
        await expect(proposalCard).toContainText("14 days");
        await expect(proposalCard.getByRole("link", { name: `Details for ${jobTitle}` })).toHaveAttribute("href", `/dashboard/applications/${proposalId}`);
      });

      await test.step("client: is told about the proposal, shortlists it and messages the freelancer", async () => {
        await clientPage.goto("/client/notifications");
        await expect(clientPage.getByRole("link", { name: new RegExp(`New proposal for ${escapeRegExp(jobTitle)}`) })).toBeVisible();
        const drawer = await openApplicant(clientPage, jobId, freelancer.fullName);
        await drawer.getByRole("button", { name: "Shortlist", exact: true }).click();
        await expect(drawer.getByRole("button", { name: "Remove from shortlist" })).toBeVisible();
        await startConversation(clientPage, drawer, "Message", freelancer.fullName);
        await sendMessage(clientPage, freelancer.fullName, clientMessage);
      });

      await test.step("freelancer: sees both notifications, opens the message and replies", async () => {
        await page.goto("/dashboard/notifications");
        await expect(page.getByRole("link", { name: /Your proposal was shortlisted/ })).toBeVisible();
        await page.getByRole("link", { name: new RegExp(`New message from ${escapeRegExp(client.fullName)}`) }).click();
        await page.waitForURL(/\/dashboard\/messages/);
        await expectMessage(page, client.fullName, clientMessage);
        await sendMessage(page, client.fullName, freelancerReply);
        await page.goto("/dashboard/applications");
        await expect(proposalCard).toContainText("Shortlisted");
      });

      let contractId = "";
      await test.step("client: reads the reply and sends a contract offer with two milestones", async () => {
        await openConversation(clientPage, "/client/messages", freelancer.fullName);
        await expectMessage(clientPage, freelancer.fullName, freelancerReply);
        const drawer = await openApplicant(clientPage, jobId, freelancer.fullName);
        contractId = await sendOffer(clientPage, drawer, { amount: "12000", milestones: [first, second] });
        await expect(clientPage.getByText(`Waiting for ${freelancer.fullName} to answer your offer`)).toBeVisible();
      });

      await test.step("freelancer: opens the offer from its notification and accepts it", async () => {
        await page.goto("/dashboard/notifications");
        await page.getByRole("link", { name: /New contract offer/ }).click();
        await page.waitForURL(new RegExp(`/dashboard/projects/${contractId}$`));
        await expect(page.getByText(`${client.fullName} sent you a contract offer`)).toBeVisible();
        await acceptOffer(page);
        await expectMilestoneStatus(page, first.title, "Not started");
        await expectMilestoneStatus(page, second.title, "Not started");
        await page.goto("/dashboard/applications");
        await expect(proposalCard).toContainText("Accepted");
        await expect(proposalCard.getByRole("link", { name: "View contract" })).toHaveAttribute("href", `/dashboard/projects/${contractId}`);
      });

      await test.step("freelancer: starts the first milestone and submits the work with a file", async () => {
        await page.goto(`/dashboard/projects/${contractId}`);
        await startMilestone(page, first.title);
        await submitMilestoneWork(page, first.title, {
          note: "The checkout, the Razorpay payment and the order confirmation email are done. The preview uses test cards.",
          links: "https://example.com/spice-checkout-preview",
          file: textFile("delivery-notes.txt", "Delivery notes for the checkout milestone.\n"),
        });
      });

      await test.step("client: approves the milestone and records the payment made outside FORGE", async () => {
        await clientPage.goto(`/client/contracts/${contractId}`);
        await expectMilestoneStatus(clientPage, first.title, "Submitted for review");
        await approveMilestone(clientPage, first.title, "Works well on mobile too. Thank you!");
        await recordMilestonePayment(clientPage, first.title, "UPI 4821 0093");
      });

      await test.step("freelancer: confirms the payment from its notification", async () => {
        await page.goto("/dashboard/notifications");
        await expect(page.getByRole("link", { name: /Milestone approved/ })).toBeVisible();
        await page.getByRole("link", { name: /Payment recorded as paid outside FORGE/ }).click();
        await page.waitForURL(new RegExp(`/dashboard/projects/${contractId}`));
        await confirmMilestonePayment(page, first.title);
        await expectMilestoneStatus(page, second.title, "Not started");
      });

      await test.step("freelancer: earnings show the confirmed payment", async () => {
        await page.goto("/dashboard/earnings");
        await expect(mainHeading(page)).toHaveText("Earnings");
        const row = dataRow(page, "Earnings by contract", jobTitle);
        await expect(row).toHaveCount(1);
        await expect(await dataCell(page, "Earnings by contract", row, "Paid outside FORGE (confirmed)")).toHaveText("₹6,000");
        await expect(await dataCell(page, "Earnings by contract", row, "Approved, not yet paid")).toHaveText("—");
        await expect(await dataCell(page, "Earnings by contract", row, "Paid through FORGE")).toHaveText("—");
      });

      await test.step("freelancer: payment history lists the membership payment with its invoice", async () => {
        const user = await db.findUserByEmail(freelancer.email);
        const invoices = await db.invoicesFor(String(user?._id));
        expect(invoices, "one membership invoice").toHaveLength(1);
        const number = String(invoices[0]?.number);
        await page.goto("/dashboard/subscription");
        await expect(mainHeading(page)).toHaveText("Membership and billing");
        const payment = dataRow(page, "Membership payments", number);
        await expect(payment).toHaveCount(1);
        await expect(await dataCell(page, "Membership payments", payment, "Amount")).toHaveText("₹79");
        await expect(await dataCell(page, "Membership payments", payment, "Status")).toContainText("Paid");
        await payment.getByRole("link", { name: number }).click();
        await page.waitForURL(new RegExp(`/invoices/${String(invoices[0]?._id)}$`));
        await expect(mainHeading(page)).toHaveText(number);
      });
    } finally {
      await clientContext.close();
    }
  });
});
