// What: a worker-scoped sample of real marketplace records for Payment Shield specs: a paying client who posted an open job with a private attachment, and a paying freelancer who applied to it. Unpaid accounts then try to open those records.
// Inputs: the harness `test` (db, browser); every account is created through the UI flows, in its own browser context with its own client IP. Read-only for the specs that use it.
// Outputs: `test` with a `marketplace` worker fixture: { jobId, slug, title, secret, attachmentUrl, freelancerUsername, proposalId }.
import { newAccount, clientIpFor } from "./accounts";
import { E2E_APP_URL } from "./constants";
import { test as base } from "./fixtures";
import { textFile } from "./files";
import { createMember } from "./flows/member";
import { applyToJob, postJob } from "./flows/jobs";
import { toObjectId } from "./db";

export interface MarketplaceSample {
  jobId: string;
  slug: string;
  title: string;
  /** A token that appears only in the job's description and its private attachment (never in a URL): it must never reach an unpaid viewer. */
  secret: string;
  /** /api/files/<key> of the job's PRIVATE attachment. */
  attachmentUrl: string;
  freelancerUsername: string;
  proposalId: string;
}

export const test = base.extend<Record<never, never>, { marketplace: MarketplaceSample }>({
  marketplace: [
    async ({ browser, db }, provide, workerInfo) => {
      const identity = { workerIndex: workerInfo.workerIndex, testId: `marketplace-sample-w${workerInfo.workerIndex}` };
      const open = async () => {
        const { locale, timezoneId } = workerInfo.project.use;
        const context = await browser.newContext({ baseURL: E2E_APP_URL, locale, timezoneId, extraHTTPHeaders: { "X-Forwarded-For": clientIpFor(identity) } });
        return { context, page: await context.newPage() };
      };
      const run = `${workerInfo.workerIndex}${Date.now().toString(36)}`;
      const secret = `brief-${run}-${Math.random().toString(36).slice(2, 8)}`;
      const title = `Members-only checkout build ${run}`;

      const clientSession = await open();
      await createMember(clientSession.page, db, newAccount("CLIENT", identity));
      const job = await postJob(clientSession.page, {
        title,
        description: `Private brief ${secret}: build the checkout and order emails for our spice shop, with typed code and tests for every step.`,
        attachment: textFile("private-brief.txt", `Private brief ${secret}\n`),
      });
      await clientSession.context.close();

      const record = await (await db.collection("jobs")).findOne({ _id: toObjectId(job.jobId) });
      const slug: unknown = record?.slug;
      const attachments: unknown = record?.attachments;
      const attachmentUrl = Array.isArray(attachments) ? (attachments[0] as { url?: unknown } | undefined)?.url : undefined;
      if (typeof slug !== "string" || typeof attachmentUrl !== "string") throw new Error("marketplace sample: the job has no slug or attachment");

      const freelancerSession = await open();
      const freelancerAccount = newAccount("FREELANCER", identity);
      await createMember(freelancerSession.page, db, freelancerAccount);
      await freelancerSession.page.goto(`/jobs/${slug}`);
      const proposalId = await applyToJob(freelancerSession.page, { bid: "12000", deliveryDays: "14" });
      await freelancerSession.context.close();
      const freelancer = await db.findUserByEmail(freelancerAccount.email);
      if (!freelancer?.username) throw new Error("marketplace sample: the freelancer has no username");

      await provide({ jobId: job.jobId, slug, title, secret, attachmentUrl, freelancerUsername: freelancer.username, proposalId });
    },
    { scope: "worker", timeout: 180_000 },
  ],
});

export { expect } from "./fixtures";
