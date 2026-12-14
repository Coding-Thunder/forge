import { describe, expect, it } from "vitest";
import type { FreelancerSearchQuery } from "@/lib/validation/marketplace";
import type { FreelancerProfileAttrs } from "@/server/models/freelancer-profile";
import { SubscriptionModel } from "@/server/models/subscription";
import type { UserDocument } from "@/server/models/user";
import { searchInviteCandidates } from "@/server/services/jobs/read";
import { listFeaturedFreelancers, listFreelancerCountries, searchFreelancers } from "@/server/services/marketplace/freelancers";
import { getPublicFreelancerProfile } from "@/server/services/profile/public";
import {
  createClientUser,
  createFreelancerProfile,
  createFreelancerUser,
  createJob,
  type MembershipFixture,
  type UserOverrides,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { setDemoMode, viewerOf } from "./helpers";

/**
 * The freelancer listing rule (§18, `listedMemberStages`): real freelancers
 * appear in the directory, its search and filters, featured freelancers and a
 * client's invite search only while their membership gives access; demo
 * freelancers have DEMO access and follow demo mode; a lapsed member's
 * profile still opens by direct link.
 */

setupTestDatabase();

const WITH_ACCESS = ["active", "complimentary"] as const satisfies readonly MembershipFixture[];
const WITHOUT_ACCESS = ["none", "pending", "failed", "expired", "refunded", "revoked"] as const satisfies readonly MembershipFixture[];

function query(overrides: Partial<FreelancerSearchQuery> = {}): FreelancerSearchQuery {
  return { skills: [], experience: [], availability: [], sort: "best_match", page: 1, pageSize: 50, ...overrides };
}

async function freelancer(headline: string, user: UserOverrides = {}, profile: Partial<FreelancerProfileAttrs> = {}): Promise<UserDocument> {
  const isDemo = user.isDemo ?? false;
  const account = await createFreelancerUser({ ...user, isDemo });
  await createFreelancerProfile({ user: account._id, isDemo, headline, ...profile });
  return account;
}

async function listedHeadlines(): Promise<{ directory: string[]; featured: string[] }> {
  const [directory, featured] = await Promise.all([searchFreelancers(null, query()), listFeaturedFreelancers(50)]);
  return {
    directory: directory.items.map((card) => card.headline).sort(),
    featured: featured.map((card) => card.headline).sort(),
  };
}

describe("freelancer listing rule", () => {
  it.each(WITH_ACCESS)("lists a real freelancer with a %s membership", async (membership) => {
    await freelancer("Member freelancer", { membership });
    expect(await listedHeadlines()).toEqual({ directory: ["Member freelancer"], featured: ["Member freelancer"] });
  });

  it.each(WITHOUT_ACCESS)("does not list a real freelancer whose membership is %s, but the profile still opens", async (membership) => {
    await freelancer("Member freelancer");
    const lapsed = await freelancer("Lapsed freelancer", { membership }, { location: { city: "Lisbon", country: "Portugal" } });
    expect(await listedHeadlines()).toEqual({ directory: ["Member freelancer"], featured: ["Member freelancer"] });
    expect((await searchFreelancers(null, query({ q: "Lapsed" }))).total).toBe(0);
    expect(await listFreelancerCountries()).toEqual(["India"]);

    const profile = await getPublicFreelancerProfile(lapsed.username ?? "", null);
    expect(profile?.profile.headline).toBe("Lapsed freelancer");
  });

  it("lists demo freelancers by demo mode, without any subscription", async () => {
    await freelancer("Sample freelancer", { isDemo: true });
    await setDemoMode(true);
    expect((await listedHeadlines()).directory).toEqual(["Sample freelancer"]);
    await setDemoMode(false);
    expect((await listedHeadlines()).directory).toEqual([]);
  });

  it("lists a freelancer again as soon as the membership is active again", async () => {
    const account = await freelancer("Returning freelancer", { membership: "expired" });
    expect((await listedHeadlines()).directory).toEqual([]);
    await SubscriptionModel.updateOne(
      { user: account._id },
      { $set: { status: "ACTIVE", currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) } },
    );
    expect((await listedHeadlines()).directory).toEqual(["Returning freelancer"]);
  });

  it("offers clients only members to invite", async () => {
    const client = await createClientUser();
    const job = await createJob({ client: client._id });
    await freelancer("Member to invite", {}, { skills: job.skills });
    await freelancer("Lapsed, not offered", { membership: "expired" }, { skills: job.skills });
    const result = await searchInviteCandidates(viewerOf(client), job._id.toHexString(), { params: { page: 1, pageSize: 20 } });
    expect(result?.candidates.items.map((item) => item.headline)).toEqual(["Member to invite"]);
  });
});
