import { describe, expect, it } from "vitest";
import { changeUserStatus } from "@/server/services/admin/users";
import { moderateJob } from "@/server/services/admin/jobs";
import { acceptOffer } from "@/server/services/contracts/service";
import { closeJob, createJob, deleteDraft, pauseJob, publishJob, reopenJob } from "@/server/services/jobs/service";
import { deactivateAccount } from "@/server/services/profile/account";
import { openJobCountsByCategory } from "@/server/services/public";
import { actorFromUser, createAdminUser, createUser } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { clientMember, offerSetup } from "../contracts/helpers";
import { createJobTaxonomy, jobValues } from "./helpers";

/**
 * The marketing pages' open-job counts (`public:*` caches, 60 s TTL) follow
 * every committed job change at once: published, paused, reopened, closed,
 * filled, removed, restored, deleted, and listings retired with an account.
 */

setupTestDatabase();

async function openCount(categoryId: string): Promise<number> {
  return (await openJobCountsByCategory(false)).get(categoryId) ?? 0;
}

describe("public open-job counts after job changes", () => {
  it("follow publishing, pausing, reopening, closing and deleting through the job service", async () => {
    const taxonomy = await createJobTaxonomy();
    const client = await clientMember();
    expect(await openCount(taxonomy.categoryId)).toBe(0);

    const live = await createJob(client.actor, jobValues(taxonomy), { publish: true });
    expect(await openCount(taxonomy.categoryId)).toBe(1);

    const draft = await createJob(client.actor, jobValues(taxonomy), { publish: false });
    expect(await openCount(taxonomy.categoryId)).toBe(1);
    await publishJob(client.actor, draft.jobId);
    expect(await openCount(taxonomy.categoryId)).toBe(2);

    await pauseJob(client.actor, live.jobId);
    expect(await openCount(taxonomy.categoryId)).toBe(1);
    await reopenJob(client.actor, live.jobId);
    expect(await openCount(taxonomy.categoryId)).toBe(2);
    await closeJob(client.actor, draft.jobId);
    expect(await openCount(taxonomy.categoryId)).toBe(1);

    const unwanted = await createJob(client.actor, jobValues(taxonomy), { publish: false });
    await deleteDraft(client.actor, unwanted.jobId);
    expect(await openCount(taxonomy.categoryId)).toBe(1);
  });

  it("follow a removal and a restore by the moderators", async () => {
    const taxonomy = await createJobTaxonomy();
    const client = await clientMember();
    const admin = actorFromUser(await createAdminUser());
    const { jobId } = await createJob(client.actor, jobValues(taxonomy), { publish: true });
    expect(await openCount(taxonomy.categoryId)).toBe(1);

    await moderateJob(admin, { jobId, action: "REMOVE", reason: "Asks for payment outside FORGE." });
    expect(await openCount(taxonomy.categoryId)).toBe(0);
    await moderateJob(admin, { jobId, action: "RESTORE", reason: "The client corrected the description." });
    expect(await openCount(taxonomy.categoryId)).toBe(1);
  });

  it("drop a job once the accepted offer fills it", async () => {
    const setup = await offerSetup();
    const categoryId = setup.job.category.toHexString();
    expect(await openCount(categoryId)).toBe(1);
    await acceptOffer(setup.freelancer.actor, setup.contractId);
    expect(await openCount(categoryId)).toBe(0);
  });

  it("drop the listings of a suspended or deactivated client", async () => {
    const taxonomy = await createJobTaxonomy();
    const suspended = await clientMember();
    const leaving = await clientMember();
    await createJob(suspended.actor, jobValues(taxonomy), { publish: true });
    await createJob(leaving.actor, jobValues(taxonomy), { publish: true });
    expect(await openCount(taxonomy.categoryId)).toBe(2);

    const admin = actorFromUser(await createUser({ role: "ADMIN", username: null }));
    await changeUserStatus(admin, { userId: suspended.id, action: "SUSPEND", reason: "Repeated spam reports." });
    expect(await openCount(taxonomy.categoryId)).toBe(1);

    await deactivateAccount(leaving.actor, { confirmUsername: leaving.user.username ?? "" });
    expect(await openCount(taxonomy.categoryId)).toBe(0);
  });
});
