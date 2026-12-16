// What: the admin journey through the real UI: a super admin makes a new account an ADMIN; the admin signs in and works through the console: overview (production and demo figures apart), users (search, inspect, suspend with a reason, reactivate), jobs (flag, remove and restore with reasons), applications, contracts, payments (live, test-mode and off-platform records apart), subscriptions, disputes, reports, analytics, a support view that hides message content, and the audit log listing every action just taken. A second test proves an ADMIN is refused the super-admin-only areas (settings changes, role changes, payout details, membership grants) in the UI and on the server.
// Inputs: new accounts (a paying client and freelancer with real activity, the admin, a fresh member), the bootstrapped super admin's saved session (staff.setup.ts) to promote the admin, forge_e2e and the Razorpay simulator.
// Outputs: Playwright results tagged @journey-admin.
import { ObjectId } from "mongodb";
import { expect, test } from "../support/fixtures";
import { register, signIn, verifyEmailViaOutbox } from "../support/flows/auth";
import {
  adminJobRow,
  adminUi,
  confirmWithReason,
  createStaffAccount,
  endSupportView,
  filterAuditLog,
  filterList,
  findRowOnPages,
  moderateJob,
  openAdminArea,
  reactivateUser,
  searchList,
  settingsFormInput,
  startSupportView,
  suspendUser,
} from "../support/flows/admin";
import { createMemberPair, hireApplicant, jobSlug, messageApplicant, openDispute, payMilestoneOffPlatform, postAndApply, reportJob } from "../support/flows/activity";
import { postJob } from "../support/flows/jobs";
import { confirmDialog, dataCell, dataRow, definitionFor, mainHeading, toast } from "../support/flows/ui";
import { closeParties, openParty, type Party } from "../support/parties";
import { expectActionRefused } from "../support/server-actions";

test.describe("admin journey", { tag: "@journey-admin" }, () => {
  test("an admin signs in, works through every area of the console with reasons, and finds each action in the audit log", async ({
    page,
    browser,
    db,
    newAccount,
    pageHealthMonitor,
  }, testInfo) => {
    test.setTimeout(600_000);
    const adminAccount = newAccount("ADMIN");
    const clientAccount = newAccount("CLIENT");
    const freelancerAccount = newAccount("FREELANCER");
    // A word only this test's records carry, so lists shared with parallel specs can be searched for exactly them.
    const token = `aj${Date.now().toString(36)}w${testInfo.workerIndex}`;
    const hireTitle = `Order tracking dashboard for a tea exporter ${token}`;
    const reportedTitle = `Bulk listing copy for a tea exporter ${token}`;
    const milestone = { title: "Dashboard and order list", amount: "12000" };
    const clientMessage = `Thanks for applying. Can you start next week? ${token}`;
    const reportDetails = `This listing repeats another job word for word ${token}.`;
    const disputeText = `The dashboard was due last Friday and nothing was delivered after the first milestone ${token}.`;
    const reasons = {
      suspend: `Payment dispute under review ${token}`,
      reactivate: `Checked with the member, the account is fine ${token}`,
      flag: `Reported as a duplicate listing ${token}`,
      remove: `Duplicate of another listing ${token}`,
      restore: `The client explained the listing, it is genuine ${token}`,
      note: `Called both parties; the freelancer will deliver by Monday ${token}`,
      decision: `Both parties agreed to continue: the freelancer delivers by Monday ${token}`,
      report: `Removed the listing for review, then restored it after talking to the client ${token}`,
      support: `The client says a conversation does not load ${token}`,
    };

    let clientParty: Party | null = null;
    let freelancerParty: Party | null = null;
    try {
      clientParty = await openParty(browser, testInfo, pageHealthMonitor);
      freelancerParty = await openParty(browser, testInfo, pageHealthMonitor);
      const clientPage = clientParty.page;
      const freelancerPage = freelancerParty.page;
      const pages = { client: clientPage, freelancer: freelancerPage };

      const members = await test.step("members: a paying client and a paying freelancer (test-mode memberships in the simulator)", () =>
        createMemberPair(pages, db, { client: clientAccount, freelancer: freelancerAccount }),
      );

      const { reported, contractId } = await test.step("members: two jobs, a proposal, a message and a hire", async () => {
        const applied = await postAndApply(pages, db, hireTitle);
        const second = await postJob(clientPage, { title: reportedTitle });
        await messageApplicant(clientPage, applied.jobId, freelancerAccount.fullName, clientMessage);
        const contract = await hireApplicant(pages, applied.jobId, freelancerAccount.fullName, milestone);
        return { reported: { ...second, slug: await jobSlug(db, second.jobId) }, contractId: contract };
      });

      await test.step("members: a milestone paid outside FORGE, a dispute and a reported job", async () => {
        await payMilestoneOffPlatform(pages, contractId, milestone.title, `UPI ${token}`);
        await openDispute(clientPage, `/client/contracts/${contractId}`, { reason: "Missed deadline", description: disputeText });
        await reportJob(freelancerPage, reported.slug, { reason: "Spam", details: reportDetails });
      });

      await test.step("a super admin makes a new account an ADMIN; the admin signs in to the console", () =>
        createStaffAccount(page, db, adminAccount, "ADMIN", { browser, testInfo, monitor: pageHealthMonitor }),
      );

      await test.step("overview: genuine figures by default, sample figures only in their own labelled scope", async () => {
        const scope = page.getByRole("navigation", { name: "Data shown" });
        await expect(scope.getByRole("link", { name: "Genuine" })).toHaveAttribute("aria-current", "page");
        const revenue = adminUi.section(page, "Subscription revenue (actual)");
        await expect(revenue.getByText("Live", { exact: true })).toBeVisible();
        await expect(revenue.getByText("Test mode", { exact: true })).toBeVisible();
        // "1 off-platform record is …" or "N off-platform records are …". The clause is left out while there are none,
        // which depends on whether another worker's journey has recorded one yet, so both states are accepted.
        const volume = adminUi.section(page, "Milestone payment volume");
        await expect(volume).toContainText("Milestone payments collected through Razorpay.");
        const volumeText = await volume.innerText();
        if (volumeText.includes("off-platform")) {
          const clause = /([\d,]+) off-platform (record is|records are) not counted as volume/.exec(volumeText);
          expect(clause, volumeText).not.toBeNull();
          expect(clause?.[2]).toBe(clause?.[1] === "1" ? "record is" : "records are");
        }
        // The payments strip starts with the configuration's own title: test keys outside a real production deployment open checkout.
        await expect(page.getByRole("link", { name: /^Checkout is open\b.*Test keys/ })).toBeVisible();
        await scope.getByRole("link", { name: "Sample data" }).click();
        await page.waitForURL((url) => url.searchParams.get("scope") === "demo");
        await expect(scope.getByRole("link", { name: "Sample data" })).toHaveAttribute("aria-current", "page");
        await expect(page.getByRole("alert").filter({ hasText: "Sample data" })).toContainText("never mixed with genuine numbers");
        await scope.getByRole("link", { name: "Genuine" }).click();
        await page.waitForURL((url) => !url.searchParams.has("scope"));
        await expect(page.getByRole("alert").filter({ hasText: "never mixed with genuine numbers" })).toHaveCount(0);
      });

      await test.step("users: finds the freelancer, inspects the account, suspends it with a reason and reactivates it", async () => {
        await openAdminArea(page, "Users");
        await searchList(page, "Search users", freelancerAccount.email);
        const row = dataRow(page, "Users", freelancerAccount.email);
        await expect(row).toHaveCount(1);
        await expect(await dataCell(page, "Users", row, "Role")).toHaveText("Freelancer");
        await row.getByRole("link", { name: freelancerAccount.fullName }).click();
        await page.waitForURL(`**/admin/users/${members.freelancer.userId}`);
        await expect(mainHeading(page)).toContainText(freelancerAccount.fullName);
        await expect(definitionFor(adminUi.section(page, "Account"), "Email")).toContainText(freelancerAccount.email);
        const membership = adminUi.section(page, "Membership");
        await expect(definitionFor(membership, "Status")).toHaveText("Active");
        await expect(definitionFor(membership, "Plan")).toHaveText("Monthly membership");
        await expect(membership).toContainText("Only super admins can grant or revoke memberships.");
        const payment = dataRow(page, "Membership payments", "Subscription payment");
        await expect(payment).toHaveCount(1);
        await expect(payment).toContainText("Test mode");

        await suspendUser(page, freelancerAccount.fullName, reasons.suspend);
        // Suspension ends every session at once: the freelancer's next page load is the sign-in page.
        await freelancerPage.goto("/dashboard");
        await freelancerPage.waitForURL(/\/login(\?|$)/);

        await reactivateUser(page, freelancerAccount.fullName, reasons.reactivate);
        await expect(adminUi.section(page, "Status and role history")).toContainText(reasons.suspend);
        await expect(adminUi.section(page, "Status and role history")).toContainText(reasons.reactivate);
        await signIn(freelancerPage, freelancerAccount);
        await freelancerPage.waitForURL(/\/dashboard(\?|$)/);
      });

      await test.step("jobs: flags the reported job, removes it, then restores it, each with a reason", async () => {
        await openAdminArea(page, "Jobs");
        await searchList(page, "Search jobs", reportedTitle);
        await expect(adminJobRow(page, reportedTitle)).toHaveCount(1);
        await moderateJob(page, reportedTitle, "Flag", reasons.flag, "Flagged");
        await expect(toast(page, "Job flagged for review.")).toBeVisible();
        await expect(adminJobRow(page, reportedTitle)).toContainText(`Moderation note: ${reasons.flag}`);
        await moderateJob(page, reportedTitle, "Remove", reasons.remove, "Removed");
        // A removed job leaves the marketplace: its page shows "not found" (the page streams, so the HTTP status stays 200 with noindex).
        await freelancerPage.goto(`/jobs/${reported.slug}`);
        await expect(mainHeading(freelancerPage)).toHaveText("We could not find that page");
        await expect(freelancerPage.getByText(reportedTitle)).toHaveCount(0);
        await moderateJob(page, reportedTitle, "Restore", reasons.restore, "OK");
        await freelancerPage.goto(`/jobs/${reported.slug}`);
        await expect(mainHeading(freelancerPage)).toHaveText(reportedTitle);
      });

      await test.step("applications and contracts: the proposal and the disputed contract, read-only", async () => {
        await page.goto(`/admin/users/${members.freelancer.userId}`);
        const activity = adminUi.section(page, "Activity");
        await activity.getByRole("link", { name: "Their proposals" }).click();
        await expect(mainHeading(page)).toHaveText("Applications");
        const proposal = dataRow(page, "Proposals", hireTitle);
        await expect(proposal).toHaveCount(1);
        const proposalStatus = await dataCell(page, "Proposals", proposal, "Status");
        await expect(proposalStatus).toContainText("Accepted");
        await expect(proposalStatus).toContainText("Contract created");
        await expect(await dataCell(page, "Proposals", proposal, "Client")).toHaveText(clientAccount.fullName);

        await openAdminArea(page, "Contracts");
        await searchList(page, "Search contracts", hireTitle);
        const contract = dataRow(page, "Contracts", hireTitle);
        await expect(contract).toHaveCount(1);
        await expect(await dataCell(page, "Contracts", contract, "Status")).toContainText("In dispute");
        await expect(await dataCell(page, "Contracts", contract, "Freelancer")).toHaveText(freelancerAccount.fullName);
      });

      await test.step("payments: live, test-mode and off-platform records are kept apart", async () => {
        await openAdminArea(page, "Payments");
        const configuration = adminUi.section(page, "Payment configuration");
        await expect(definitionFor(configuration, "Key mode")).toHaveText("Test keys");
        const captured = definitionFor(configuration, "Captured payments");
        await expect(captured).toContainText(/^0 live · \d+ test/);
        await expect(captured).toContainText("Live and test payments are never added together.");

        // The client's records: the membership payment (test mode) and the milestone paid outside FORGE (not processed).
        await page.goto(`/admin/payments?user=${members.client.userId}`);
        await expect(page.getByText("Showing one user's transactions.")).toBeVisible();
        const subscription = dataRow(page, "Transactions", "Subscription payment");
        const offPlatform = dataRow(page, "Transactions", "Off-platform payment record");
        await expect(subscription).toHaveCount(1);
        await expect(subscription).toContainText("Test mode");
        await expect(offPlatform).toHaveCount(1);
        await expect(offPlatform).toContainText("Not processed");
        await expect(offPlatform).toContainText("Recorded (not processed by FORGE)");

        await filterList(page, "Mode", "Live", "environment", "LIVE");
        await expect(page.locator("#main-content").getByText("No transactions match these filters", { exact: true })).toBeVisible();
        await filterList(page, "Mode", "Test mode", "environment", "TEST");
        await expect(subscription).toHaveCount(1);
        await expect(offPlatform).toHaveCount(0);
        await filterList(page, "Mode", "Not processed", "environment", "NONE");
        await expect(offPlatform).toHaveCount(1);
        await expect(subscription).toHaveCount(0);
      });

      await test.step("subscriptions: the client's paid test-mode membership", async () => {
        await openAdminArea(page, "Subscriptions");
        const row = await findRowOnPages(page, "Membership records", clientAccount.email);
        await expect(await dataCell(page, "Membership records", row, "Plan")).toHaveText("Monthly membership");
        await expect(await dataCell(page, "Membership records", row, "Source")).toHaveText("Paid");
        await expect(await dataCell(page, "Membership records", row, "Status")).toContainText("Active");
        await expect(await dataCell(page, "Membership records", row, "Mode")).toHaveText("Test mode");
      });

      await test.step("disputes: moves the client's dispute under review, adds an internal note and resolves it", async () => {
        await openAdminArea(page, "Disputes");
        const row = dataRow(page, "Disputes", hireTitle);
        await expect(row).toHaveCount(1);
        await expect(row).toContainText("Missed deadline");
        await row.getByRole("link", { name: hireTitle }).click();
        await expect(mainHeading(page)).toHaveText(hireTitle);
        await expect(adminUi.section(page, "What was raised")).toContainText(disputeText);
        await page.getByRole("button", { name: "Move under review" }).click();
        await confirmDialog(page, "Move this dispute under review?", "Move under review");
        await expect(toast(page, "Dispute marked as under review.")).toBeVisible();

        const notes = adminUi.section(page, "Internal notes");
        await notes.getByRole("textbox", { name: "Internal note" }).fill(reasons.note);
        await notes.getByRole("button", { name: "Add note" }).click();
        await expect(toast(page, "Note added.")).toBeVisible();
        await expect(notes).toContainText(reasons.note);

        const decide = adminUi.section(page, "Decide the outcome");
        await decide.getByRole("radio", { name: /^Resume the contract/ }).check();
        await decide.getByRole("textbox", { name: "Decision" }).fill(reasons.decision);
        await decide.getByRole("button", { name: "Resolve dispute" }).click();
        await expect(toast(page, "Dispute resolved.")).toBeVisible();
        await expect(page.getByRole("main").getByText("Resolved", { exact: true }).first()).toBeVisible();
        // The client sees the decision and the contract running again.
        await clientPage.goto(`/client/contracts/${contractId}`);
        await expect(clientPage.getByRole("main")).toContainText(reasons.decision);
      });

      await test.step("reports: marks the freelancer's report about the job as actioned, saying what was done", async () => {
        await openAdminArea(page, "Reports");
        const card = page.getByRole("region", { name: "Reports", exact: true }).getByRole("listitem").filter({ hasText: reportDetails });
        await expect(card).toHaveCount(1);
        await expect(card).toContainText("Job reported for spam");
        await expect(card).toContainText(reportedTitle);
        await confirmWithReason(page, card.getByRole("button", { name: "Mark actioned" }), "Mark this report as actioned?", "Mark actioned", reasons.report, "What did you do?");
        await expect(toast(page, "Report marked as actioned.")).toBeVisible();
        await expect(card).toContainText(`Actioned by ${adminAccount.fullName}`);
        await expect(card).toContainText(reasons.report);
      });

      await test.step("analytics: genuine by default, sample figures only in their own labelled scope", async () => {
        await openAdminArea(page, "Analytics");
        const scope = page.getByRole("navigation", { name: "Data shown" });
        await expect(scope.getByRole("link", { name: "Genuine" })).toHaveAttribute("aria-current", "page");
        await expect(adminUi.section(page, "Proposal funnel")).toBeVisible();
        await expect(page.getByRole("alert").filter({ hasText: "never mixed with genuine numbers" })).toHaveCount(0);
        await scope.getByRole("link", { name: "Sample data" }).click();
        await page.waitForURL((url) => url.searchParams.get("scope") === "demo");
        await expect(page.getByRole("alert").filter({ hasText: "Sample data" })).toContainText("never mixed with genuine numbers");
        await expect(adminUi.section(page, "Proposal funnel").getByText("Simulated")).toBeVisible();
      });

      await test.step("support view: an admin sees who the client talks to, never what was written", async () => {
        await page.goto(`/admin/users/${members.client.userId}`);
        const banner = await startSupportView(page, clientAccount.fullName, reasons.support);
        await expect(banner).toContainText(`Opened by ${adminAccount.fullName} (Admin)`);
        await page.goto("/client/messages");
        await expect(page.getByRole("main")).toContainText(`Conversation list of ${clientAccount.fullName}. Message content needs Super Admin access.`);
        // The proposal's conversation (the client's message) and the contract's: both are listed, neither shows a preview.
        const withFreelancer = page.getByRole("complementary", { name: "Conversations" }).getByRole("link", { name: new RegExp(freelancerAccount.fullName) });
        await expect(withFreelancer.first()).toBeVisible();
        for (const row of await withFreelancer.all()) await expect(row).not.toContainText(clientMessage);
        const conversation = withFreelancer.filter({ has: page.getByText("Proposal", { exact: true }) });
        await expect(conversation).toContainText("Message content hidden in support view");
        await conversation.click();
        await expect(page.getByRole("alert").filter({ hasText: "Message content is hidden" })).toBeVisible();
        await expect(page.getByText(clientMessage)).toHaveCount(0);
        await expect(page.getByRole("log", { name: `Messages with ${freelancerAccount.fullName}` })).toHaveCount(0);
        await endSupportView(page, members.client.userId);
      });

      await test.step("audit log: every action the admin just took is listed with its reason", async () => {
        const expected: Record<string, string[]> = {
          "user.": ["user.suspended", "user.reactivated"],
          "job.": ["job.flagged", "job.removed", "job.restored"],
          "dispute.": ["dispute.under_review", "dispute.note_added", "dispute.resolved"],
          "report.": ["report.actioned"],
          "support_view.": ["support_view.started", "support_view.ended"],
        };
        for (const [prefix, actions] of Object.entries(expected)) {
          await filterAuditLog(page, { actor: adminAccount.email, action: prefix });
          for (const action of actions) await expect(adminUi.auditEntry(page, action), action).toHaveCount(1);
        }
        await filterAuditLog(page, { actor: adminAccount.email, action: "user.suspended" });
        const suspended = adminUi.auditEntry(page, "user.suspended");
        await suspended.getByText(/^Details/).click();
        await expect(suspended).toContainText(reasons.suspend);
        await expect(suspended).toContainText(freelancerAccount.fullName);
      });
    } finally {
      await closeParties([clientParty, freelancerParty]);
    }
  });

  test("an admin is refused the super-admin-only areas: settings changes, role changes, payout details and membership grants", async ({
    page,
    browser,
    db,
    newAccount,
    pageHealthMonitor,
  }, testInfo) => {
    test.setTimeout(240_000);
    const adminAccount = newAccount("ADMIN");
    const memberAccount = newAccount("CLIENT");
    let memberParty: Party | null = null;
    try {
      const memberId = await test.step("a new member registers and verifies the email address", async () => {
        memberParty = await openParty(browser, testInfo, pageHealthMonitor);
        await register(memberParty.page, memberAccount);
        await verifyEmailViaOutbox(memberParty.page, db, memberAccount.email);
        return db.userIdByEmail(memberAccount.email);
      });
      const admin = await test.step("a super admin makes a new account an ADMIN; the admin signs in", () =>
        createStaffAccount(page, db, adminAccount, "ADMIN", { browser, testInfo, monitor: pageHealthMonitor }),
      );

      await test.step("settings: read-only for an admin, and the server refuses a save", async () => {
        await openAdminArea(page, "Settings", "Platform settings");
        await expect(page.getByText("Only a super admin can change platform settings.")).toBeVisible();
        await expect(page.getByRole("button", { name: "Save settings" })).toHaveCount(0);
        await expect(page.getByRole("spinbutton", { name: "Open jobs at once (clients)" })).toBeDisabled();
        const before = await db.platformSettings();
        expect(before).not.toBeNull();
        // The form's own input, as the super admin's browser would send it.
        const error = await db.withLock("platform-settings", "exclusive", () =>
          expectActionRefused(page, {
            file: "src/server/actions/admin/settings.ts",
            name: "updatePlatformSettingsAction",
            path: "/admin/settings",
            input: settingsFormInput(before ?? {}),
          }),
        );
        expect(error.code).toBe("FORBIDDEN");
        expect((await db.platformSettings())?.version, "the settings were not saved").toBe(before?.version);
      });

      await test.step("roles: no role control for an admin, and the server refuses role changes (also the admin's own)", async () => {
        await page.goto(`/admin/users/${memberId}`);
        const role = adminUi.section(page, "Role");
        await expect(role).toContainText("Only super admins can change roles.");
        await expect(role.getByRole("button", { name: "Change role" })).toHaveCount(0);
        for (const [userId, label] of [
          [memberId, "the member"],
          [admin.userId, "the admin's own account"],
        ] as const) {
          const error = await expectActionRefused(page, {
            file: "src/server/actions/admin/users.ts",
            name: "changeUserRoleAction",
            path: `/admin/users/${userId}`,
            input: { userId, role: "SUPER_ADMIN", reason: `Trying to make ${label} a super admin` },
          });
          expect(error.code, label).toBe("FORBIDDEN");
        }
        expect((await db.userById(memberId))?.role ?? null, "the member's role").toBeNull();
        expect((await db.userById(admin.userId))?.role, "the admin's role").toBe("ADMIN");
        expect(await db.auditLogs({ action: "user.role_changed", actor: admin.userId }), "no role change by the admin").toHaveLength(0);
      });

      await test.step("payout details: hidden from an admin, and the server refuses them", async () => {
        await page.goto("/admin/payments?view=withdrawals");
        await expect(page.getByRole("region", { name: "Withdrawals" })).toBeVisible();
        await expect(page.getByRole("button", { name: "Payout details" })).toHaveCount(0);
        const error = await expectActionRefused(page, {
          file: "src/server/actions/admin/payments.ts",
          name: "viewPayoutDetailsAction",
          path: "/admin/payments",
          input: { withdrawalId: new ObjectId().toHexString() },
        });
        expect(error.code).toBe("FORBIDDEN");
        expect(await db.auditLogs({ action: "withdrawals.payout_details_viewed", actor: admin.userId })).toHaveLength(0);
      });

      await test.step("memberships: no grant control for an admin, and the server refuses a grant", async () => {
        await page.goto(`/admin/users/${memberId}`);
        await expect(page.getByRole("button", { name: "Grant complimentary months" })).toHaveCount(0);
        const error = await expectActionRefused(page, {
          file: "src/server/actions/admin/users.ts",
          name: "grantMembershipAction",
          path: `/admin/users/${memberId}`,
          input: { userId: memberId, months: "1", reason: "Trying to grant a free month" },
        });
        expect(error.code).toBe("FORBIDDEN");
        expect(await db.subscriptionsFor(memberId), "no membership was granted").toHaveLength(0);
      });
    } finally {
      await closeParties([memberParty]);
    }
  });
});
