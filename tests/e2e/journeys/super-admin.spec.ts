// What: the super admin journey through the real UI: a new account made a SUPER_ADMIN signs in, opens every area of the console, inspects a paying client, starts a read-only support view with a reason, browses the client's pages under the support banner while the server refuses every mutation (member and admin actions, uploads), ends the session, finds the support_view events in the audit log, then changes a platform limit, sees it on /pricing and changes it back.
// Inputs: new accounts (a paying client and freelancer with a job, a proposal and a message; the super admin), the bootstrapped super admin's saved session (staff.setup.ts), forge_e2e (records the UI cannot show: ids, versions) and the Razorpay simulator.
// Outputs: Playwright results tagged @journey-admin and @journey-super-admin.
import { E2E_APP_URL } from "../support/constants";
import { textFile } from "../support/files";
import { expect, test } from "../support/fixtures";
import {
  adminUi,
  createStaffAccount,
  endSupportView,
  filterAuditLog,
  openAdminArea,
  saveSettings,
  searchList,
  startSupportView,
} from "../support/flows/admin";
import { createMemberPair, messageApplicant, postAndApply } from "../support/flows/activity";
import { dataRow, definitionFor, mainHeading } from "../support/flows/ui";
import { closeParties, openParty, type Party } from "../support/parties";
import { expectActionRefused } from "../support/server-actions";
import { toObjectId } from "../support/db";

/** Every area of the console: [navigation link, page heading]. */
const ADMIN_AREAS: readonly (readonly [string, string])[] = [
  ["Overview", "Overview"],
  ["Analytics", "Analytics"],
  ["Users", "Users"],
  ["Jobs", "Jobs"],
  ["Applications", "Applications"],
  ["Contracts", "Contracts"],
  ["Categories", "Categories and skills"],
  ["Disputes", "Disputes"],
  ["Reports", "Reports"],
  ["Payments", "Payments"],
  ["Subscriptions", "Subscriptions"],
  ["Announcements", "Announcements"],
  ["Demo data", "Demo data"],
  ["Audit log", "Audit log"],
  ["Settings", "Platform settings"],
];

const OPEN_JOBS_FIELD = "Open jobs at once (clients)";

function openJobsText(limit: number): string {
  return `Keep up to ${limit} open job${limit === 1 ? "" : "s"} at a time`;
}

test.describe("super admin journey", { tag: ["@journey-admin", "@journey-super-admin"] }, () => {
  test("a super admin opens every area, inspects a client through a read-only support view and changes a platform limit", async ({
    page,
    browser,
    db,
    newAccount,
    pageHealthMonitor,
  }, testInfo) => {
    test.setTimeout(600_000);
    const superAdminAccount = newAccount("SUPER_ADMIN");
    const clientAccount = newAccount("CLIENT");
    const freelancerAccount = newAccount("FREELANCER");
    const token = `sa${Date.now().toString(36)}w${testInfo.workerIndex}`;
    const jobTitle = `Packaging design for a coffee roaster ${token}`;
    const clientMessage = `Could you share two earlier packaging projects? ${token}`;
    const supportReason = `The client reports the job page does not update after edits ${token}`;

    let clientParty: Party | null = null;
    let freelancerParty: Party | null = null;
    try {
      clientParty = await openParty(browser, testInfo, pageHealthMonitor);
      freelancerParty = await openParty(browser, testInfo, pageHealthMonitor);
      const pages = { client: clientParty.page, freelancer: freelancerParty.page };

      const members = await test.step("members: a paying client and freelancer, a job, a proposal and a message", async () => {
        const pair = await createMemberPair(pages, db, { client: clientAccount, freelancer: freelancerAccount });
        const job = await postAndApply(pages, db, jobTitle);
        await messageApplicant(pages.client, job.jobId, freelancerAccount.fullName, clientMessage);
        return { ...pair, job };
      });

      const superAdmin = await test.step("a super admin makes a new account a SUPER_ADMIN; it signs in to the console", () =>
        createStaffAccount(page, db, superAdminAccount, "SUPER_ADMIN", { browser, testInfo, monitor: pageHealthMonitor }),
      );

      await test.step("full platform access: every area of the console opens from the navigation", async () => {
        for (const [link, heading] of ADMIN_AREAS) await openAdminArea(page, link, heading);
        // Settings are editable for a super admin (an admin sees them read-only).
        await expect(page.getByRole("button", { name: "Save settings" })).toBeEnabled();
        await expect(page.getByRole("spinbutton", { name: OPEN_JOBS_FIELD })).toBeEditable();
      });

      await test.step("inspects the client: account, activity, membership and the super-admin controls", async () => {
        await openAdminArea(page, "Users");
        await searchList(page, "Search users", clientAccount.email);
        await dataRow(page, "Users", clientAccount.email).getByRole("link", { name: clientAccount.fullName }).click();
        await page.waitForURL(`**/admin/users/${members.client.userId}`);
        await expect(definitionFor(adminUi.section(page, "Account"), "Onboarding")).toHaveText("Complete");
        await expect(definitionFor(adminUi.section(page, "Activity"), "Jobs posted")).toContainText("1");
        await expect(definitionFor(adminUi.section(page, "Membership"), "Status")).toHaveText("Active");
        await expect(adminUi.section(page, "Role").getByRole("button", { name: "Change role" })).toBeVisible();
        await expect(adminUi.section(page, "Membership").getByRole("button", { name: "Grant complimentary months" })).toBeVisible();
      });

      const conversation = await (await db.collection("conversations")).findOne({ participants: toObjectId(members.client.userId) });
      const conversationId = String(conversation?._id ?? "");
      expect(conversationId, "the client's conversation").toMatch(/^[a-f0-9]{24}$/);

      await test.step("starts a read-only support view with a reason and browses the client's pages under the banner", async () => {
        const banner = await startSupportView(page, clientAccount.fullName, supportReason);
        await expect(banner).toContainText(`Opened by ${superAdminAccount.fullName} (Super admin)`);
        await expect(page).toHaveURL(/\/client\/dashboard$/);

        await page.goto(`/client/jobs/${members.job.jobId}`);
        await expect(mainHeading(page)).toHaveText(jobTitle);
        await expect(adminUi.supportBanner(page)).toBeVisible();
        await expect(page.getByRole("main").getByRole("button", { name: "Pause", exact: true })).toBeDisabled();

        // A super admin may read message content during a support view (each conversation opened is audited).
        await page.goto(`/client/messages?c=${conversationId}`);
        await expect(adminUi.supportBanner(page)).toBeVisible();
        await expect(page.getByRole("log", { name: `Messages with ${freelancerAccount.fullName}` }).getByText(clientMessage)).toBeVisible();
        await expect(page.getByRole("form", { name: `Message ${freelancerAccount.fullName}` })).toHaveCount(0);

        await page.goto("/client/payments");
        await expect(adminUi.supportBanner(page)).toBeVisible();
      });

      await test.step("every mutation is refused by the server while the support view runs", async () => {
        const messagesBefore = await db.countDocuments("messages", { conversation: toObjectId(conversationId) });
        const transactionsBefore = (await db.transactionsFor(members.client.userId)).length;
        const attempts = [
          { file: "src/server/actions/jobs.ts", name: "pauseJobAction", path: `/client/jobs/${members.job.jobId}`, input: { jobId: members.job.jobId } },
          { file: "src/server/actions/messages.ts", name: "sendMessageAction", path: "/client/messages", input: { conversationId, body: `Sent from a support view ${token}` } },
          { file: "src/server/actions/notifications.ts", name: "markAllNotificationsReadAction", path: "/client/notifications", input: {} },
          { file: "src/server/actions/billing.ts", name: "createMembershipOrderAction", path: "/client/payments", input: { plan: "ANNUAL" } },
          // Not even the admin's own powers work while the support view runs.
          {
            file: "src/server/actions/admin/users.ts",
            name: "changeUserStatusAction",
            path: "/client/dashboard",
            input: { userId: members.freelancer.userId, action: "SUSPEND", reason: `Suspending from inside a support view ${token}` },
          },
        ] as const;
        for (const attempt of attempts) {
          const error = await expectActionRefused(page, attempt);
          expect.soft(error.code, `${attempt.name} during a support view`).toBe("READ_ONLY");
        }
        const upload = await page.request.post("/api/uploads", {
          headers: { Origin: E2E_APP_URL },
          multipart: { purpose: "MESSAGE_ATTACHMENT", file: textFile("support-view.txt", "Uploaded from a support view\n") },
        });
        expect.soft(upload.status(), "POST /api/uploads during a support view").toBe(403);
        expect.soft(((await upload.json()) as { error?: { code?: string } }).error?.code).toBe("READ_ONLY");

        // Nothing changed.
        const job = await (await db.collection("jobs")).findOne({ _id: toObjectId(members.job.jobId) });
        expect(job?.status, "the job is still open").toBe("OPEN");
        expect(await db.countDocuments("messages", { conversation: toObjectId(conversationId) }), "no message was sent").toBe(messagesBefore);
        expect((await db.transactionsFor(members.client.userId)).length, "no checkout was started").toBe(transactionsBefore);
        expect((await db.userById(members.freelancer.userId))?.status, "the freelancer is still active").toBe("ACTIVE");
      });

      await test.step("ends the support view and is back on the client's admin page", async () => {
        await endSupportView(page, members.client.userId);
        await expect(mainHeading(page)).toContainText(clientAccount.fullName);
        const [session] = await db.supportSessionsFor(superAdmin.userId);
        expect(session?.endedAt, "the support session is closed").toBeTruthy();
        expect(session?.endReason).toBe("ENDED");
      });

      await test.step("audit log: the support view's start, the conversation it opened and its end", async () => {
        await filterAuditLog(page, { actor: superAdminAccount.email, action: "support_view." });
        for (const action of ["support_view.started", "support_view.conversation_viewed", "support_view.ended"]) {
          await expect(adminUi.auditEntry(page, action), action).toHaveCount(1);
        }
        const started = adminUi.auditEntry(page, "support_view.started");
        await expect(started).toContainText("During support view");
        await expect(started).toContainText(clientAccount.fullName);
        await started.getByText(/^Details/).click();
        await expect(started).toContainText(supportReason);
      });

      await test.step("platform configuration: raises the clients' open-job limit, sees it on /pricing, then restores it", async () => {
        // Settings are one shared document: one spec at a time changes them.
        await db.withLock("platform-settings", "exclusive", async () => {
          const settings = await db.platformSettings();
          const original = Number((settings?.plans as { member?: { clientOpenJobs?: unknown } } | undefined)?.member?.clientOpenJobs);
          expect(Number.isInteger(original), "the current open-job limit").toBe(true);
          const raised = original + 1;
          let restored = false;
          const setLimit = async (value: number) => {
            await page.goto("/admin/settings");
            await expect(mainHeading(page)).toHaveText("Platform settings");
            const field = page.getByRole("spinbutton", { name: OPEN_JOBS_FIELD });
            await field.fill(String(value));
            await saveSettings(page, db);
            await expect(field).toHaveValue(String(value));
          };
          try {
            await expect(async () => {
              await page.goto("/pricing");
              await expect(page.getByRole("main")).toContainText(openJobsText(original), { timeout: 1_000 });
            }).toPass();
            await setLimit(raised);
            await page.goto("/pricing");
            await expect(page.getByRole("main")).toContainText(openJobsText(raised));
            await setLimit(original);
            restored = true;
            await page.goto("/pricing");
            await expect(page.getByRole("main")).toContainText(openJobsText(original));
          } finally {
            if (!restored && Number((await db.platformSettings())?.plans?.member?.clientOpenJobs) !== original) await setLimit(original);
          }
          const updates = await db.auditLogs({ action: "settings.updated", actor: superAdmin.userId });
          expect(updates, "both changes are audited").toHaveLength(2);
        });
      });
    } finally {
      await closeParties([clientParty, freelancerParty]);
    }
  });
});
