import { describe, expect, it } from "vitest";
import { PLATFORM_SETTINGS_DEFAULTS } from "@/lib/domain/platform-settings";
import { assertCanOpenJob, assertCanSubmitProposal, getEntitlements } from "@/server/billing/entitlements";
import { ForbiddenError, MembershipRequiredError, PlanLimitError } from "@/server/errors";
import { PlatformSettingsModel } from "@/server/models/platform-settings";
import { getPlatformSettings } from "@/server/services/settings";
import {
  actorFromUser,
  createActor,
  createJob,
  createPlatformSettings,
  createProposal,
  type MembershipFixture,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";

/**
 * Member limits (docs/ARCHITECTURE.md §18): `plans.member` from the settings,
 * read safely from databases that still hold the retired free/premium limits,
 * and the entitlement checks' order (membership first, then the limit).
 */

setupTestDatabase();

const WITHOUT_ACCESS = ["none", "pending", "failed", "expired", "refunded", "revoked"] as const satisfies readonly MembershipFixture[];

describe("member limits from the settings", () => {
  it("reads a settings document from before memberships as the member defaults, ignoring the retired plans", async () => {
    await PlatformSettingsModel.collection.insertOne({
      key: "global",
      pricing: { ...PLATFORM_SETTINGS_DEFAULTS.pricing },
      plans: {
        free: { freelancerProposalsPerMonth: 10, clientOpenJobs: 1 },
        premium: { freelancerProposalsPerMonth: 1000, clientOpenJobs: 500 },
      },
      version: 3,
    });
    expect((await getPlatformSettings()).plans).toEqual({ member: { freelancerProposalsPerMonth: 60, clientOpenJobs: 20 } });
    const { actor } = await createActor({ role: "FREELANCER" });
    expect(await getEntitlements(actor.id)).toMatchObject({ status: "ACTIVE", proposalsPerMonth: 60, openJobsLimit: 20 });
  });

  it("fills in a partly stored member limit from the defaults", async () => {
    await createPlatformSettings({ plans: { member: { clientOpenJobs: 3 } } });
    expect((await getPlatformSettings()).plans.member).toEqual({ freelancerProposalsPerMonth: 60, clientOpenJobs: 3 });
  });
});

describe("entitlement checks", () => {
  it.each(WITHOUT_ACCESS)("%s: membership is required before any limit is looked at", async (fixture) => {
    const { actor: freelancer } = await createActor({ role: "FREELANCER", membership: fixture });
    const { actor: client } = await createActor({ role: "CLIENT", membership: fixture });
    expect(await catchError(assertCanSubmitProposal(freelancer))).toBeInstanceOf(MembershipRequiredError);
    expect(await catchError(assertCanOpenJob(client))).toBeInstanceOf(MembershipRequiredError);
  });

  it("reads the membership from the database, never from the actor it is given", async () => {
    const { user, actor } = await createActor({ role: "CLIENT", membership: "none" });
    const forged = { ...actor, membership: { ...actor.membership, status: "ACTIVE" as const, hasAccess: true } };
    expect(await catchError(assertCanOpenJob(forged))).toBeInstanceOf(MembershipRequiredError);
    expect(await catchError(assertCanOpenJob(actorFromUser(user)))).toBeInstanceOf(MembershipRequiredError);
  });

  it("checks the role first, then membership, then the limit", async () => {
    await createPlatformSettings({ plans: { member: { freelancerProposalsPerMonth: 1, clientOpenJobs: 1 } } });
    const { actor: unpaidClient } = await createActor({ role: "CLIENT", membership: "none" });
    expect(await catchError(assertCanSubmitProposal(unpaidClient))).toBeInstanceOf(ForbiddenError);

    const { user: freelancer, actor: member } = await createActor({ role: "FREELANCER", membership: "complimentary" });
    await expect(assertCanSubmitProposal(member)).resolves.toBeUndefined();
    await createProposal({ freelancer: freelancer._id });
    expect(await catchError(assertCanSubmitProposal(member))).toBeInstanceOf(PlanLimitError);

    const { user: client, actor: clientMember } = await createActor({ role: "CLIENT" });
    await createJob({ client: client._id });
    expect(await catchError(assertCanOpenJob(clientMember))).toBeInstanceOf(PlanLimitError);
  });
});
