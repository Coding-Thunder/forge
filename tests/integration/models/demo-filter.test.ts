import { describe, expect, it } from "vitest";
import { JobModel } from "@/server/models/job";
import { demoFilter, getDemoVisibility } from "@/server/services/settings/demo";
import { createJob, createPlatformSettings } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";

setupTestDatabase();

describe("demoFilter", () => {
  it("adds nothing while demo mode is on and excludes demo data when it is off", () => {
    expect(demoFilter(true)).toEqual({});
    expect(demoFilter(false)).toEqual({ isDemo: false });
  });
});

describe("getDemoVisibility", () => {
  it("follows features.demoMode (on by default)", async () => {
    expect(await getDemoVisibility()).toEqual({ demoMode: true });
    await createPlatformSettings({ features: { demoMode: false } });
    expect(await getDemoVisibility()).toEqual({ demoMode: false });
  });

  it("filters a public listing query", async () => {
    await createJob({ title: "Real job: build a billing page" });
    await createJob({ title: "Demo job: design a landing page", isDemo: true });

    const listing = async () => {
      const { demoMode } = await getDemoVisibility();
      return JobModel.countDocuments({ status: "OPEN", ...demoFilter(demoMode) });
    };

    expect(await listing()).toBe(2);
    await createPlatformSettings({ features: { demoMode: false } });
    expect(await listing()).toBe(1);
  });
});
