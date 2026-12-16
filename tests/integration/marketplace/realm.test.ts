import { describe, expect, it } from "vitest";
import type { FreelancerProfileAttrs } from "@/server/models/freelancer-profile";
import { countListedFreelancersByRealm, countListedJobsByRealm, toRealmSplit } from "@/server/services/marketplace/realm";
import { invalidatePublicStatsCache } from "@/server/services/public/job-stats";
import { getSampleDisclosure, getSampleShare, hasListedSampleJobs } from "@/server/services/public/sample-disclosure";
import {
  createDemoMetadata,
  createFreelancerProfile,
  createFreelancerUser,
  createJob,
  type UserOverrides,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { setDemoMode } from "./helpers";

/**
 * Marketplace inventory by realm (§17): genuine and sample listings counted
 * with the public listing rules, never summed, and the "most"/"some" variant
 * of the sample-content disclosure that follows them.
 */

setupTestDatabase();

async function freelancer(user: UserOverrides = {}, profile: Partial<FreelancerProfileAttrs> = {}): Promise<void> {
  const isDemo = user.isDemo ?? false;
  const account = await createFreelancerUser({ ...user, isDemo });
  await createFreelancerProfile({ user: account._id, isDemo, ...profile });
}

describe("toRealmSplit", () => {
  it("counts true as sample and false, null or missing as genuine", () => {
    expect(
      toRealmSplit([
        { _id: true, count: 3 },
        { _id: false, count: 2 },
        { _id: null, count: 1 },
      ]),
    ).toEqual({ genuine: 3, sample: 3 });
    expect(toRealmSplit([])).toEqual({ genuine: 0, sample: 0 });
  });
});

describe("countListedJobsByRealm", () => {
  it("counts open public jobs by realm, whatever demo mode is", async () => {
    await setDemoMode(false);
    await createJob();
    await createJob({ isDemo: true });
    await createJob({ isDemo: true });
    await createJob({ status: "DRAFT", publishedAt: null });
    await createJob({ visibility: "INVITE_ONLY" });
    await createJob({ isDemo: true, status: "CLOSED" });
    await createJob({ isDemo: true, deletedAt: new Date() });
    await createJob({ moderation: { status: "REMOVED", reason: "Spam", by: null, at: new Date() } });
    expect(await countListedJobsByRealm()).toEqual({ genuine: 1, sample: 2 });
  });
});

describe("countListedFreelancersByRealm", () => {
  it("counts listed profiles by realm with the directory and membership rules", async () => {
    await setDemoMode(false);
    await freelancer();
    await freelancer({ membership: "expired" });
    await freelancer({}, { visibility: "PRIVATE" });
    await freelancer({ status: "SUSPENDED" });
    await freelancer({ isDemo: true });
    await freelancer({ isDemo: true });
    await freelancer({ isDemo: true }, { headline: "" });
    expect(await countListedFreelancersByRealm()).toEqual({ genuine: 1, sample: 2 });
  });
});

describe("sample disclosure", () => {
  it("is null while demo mode is off or no sample batch is complete", async () => {
    await createJob({ isDemo: true });
    await setDemoMode(false);
    await createDemoMetadata({ status: "COMPLETE" });
    expect(await getSampleDisclosure()).toBeNull();
    expect(await hasListedSampleJobs()).toBe(false);
  });

  it("is null while demo mode is on but no sample batch is complete", async () => {
    await createJob({ isDemo: true });
    await setDemoMode(true);
    await createDemoMetadata({ status: "SEEDING" });
    expect(await getSampleDisclosure()).toBeNull();
  });

  it('says "most" while samples outnumber genuine jobs or profiles, and "some" once genuine listings lead in both', async () => {
    await setDemoMode(true);
    await createDemoMetadata({ status: "COMPLETE" });
    await createJob({ isDemo: true });
    await createJob({ isDemo: true });
    await createJob();
    expect(await getSampleDisclosure()).toBe("most");

    await createJob();
    await createJob();
    await freelancer({ isDemo: true });
    invalidatePublicStatsCache();
    // Genuine jobs lead now, but sample profiles still outnumber genuine ones.
    expect(await getSampleShare()).toBe("most");

    await freelancer();
    await freelancer();
    invalidatePublicStatsCache();
    expect(await getSampleDisclosure()).toBe("some");
  });

  it("tells whether a sample job is listed, not only a sample profile, and only while disclosures are on", async () => {
    await setDemoMode(true);
    await createDemoMetadata({ status: "COMPLETE" });
    await freelancer({ isDemo: true });
    await createJob({ isDemo: true, status: "CLOSED" });
    expect(await getSampleDisclosure()).toBe("most");
    expect(await hasListedSampleJobs()).toBe(false);

    await createJob({ isDemo: true });
    invalidatePublicStatsCache();
    expect(await hasListedSampleJobs()).toBe(true);
  });

  it("is null when no sample job or profile is listed, even with disclosures on", async () => {
    await setDemoMode(true);
    await createDemoMetadata({ status: "COMPLETE" });
    await createJob();
    await createJob({ isDemo: true, status: "CLOSED" });
    await freelancer({ isDemo: true }, { visibility: "PRIVATE" });
    expect(await getSampleShare()).toBeNull();
    expect(await getSampleDisclosure()).toBeNull();
  });

  it("is cached until the public aggregations are invalidated", async () => {
    await setDemoMode(true);
    await createDemoMetadata({ status: "COMPLETE" });
    await createJob({ isDemo: true });
    expect(await getSampleShare()).toBe("most");
    await createJob();
    await createJob();
    expect(await getSampleShare()).toBe("most");
    invalidatePublicStatsCache();
    expect(await getSampleShare()).toBe("some");
  });
});
