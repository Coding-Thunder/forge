import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEMO_NOTICE_COOKIE } from "@/components/layout/demo-notice-cookie";
import { DemoEnvironmentBanner } from "@/components/layout/demo-environment-banner";
import { invalidateDemoDependentCaches } from "@/server/seed/context";
import { getPricingOverview, getSiteFacts } from "@/server/services/public";
import { hasDemoData, showDemoDisclosures } from "@/server/services/settings/demo";
import { DemoMetadataModel } from "@/server/models/demo-metadata";
import { createDemoMetadata, createJob, createPlatformSettings } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { setCookies } from "../../helpers/next";

/**
 * Demo disclosures (docs/ARCHITECTURE.md §17): the banner and every
 * sample-data note render only while demo mode is on AND the database holds
 * demo data (a completed demo batch). A production database with "Show demo
 * data" left on but no demo data shows none of them. The banner also needs a
 * listed sample job or profile: once every sample is retired it goes away.
 */

setupTestDatabase();

async function bannerText(): Promise<string> {
  const element = await DemoEnvironmentBanner();
  return element ? renderToString(element) : "";
}

async function disclosures() {
  const [show, pricing, facts] = await Promise.all([showDemoDisclosures(), getPricingOverview(), getSiteFacts()]);
  return { show, pricing: pricing.demoMode, facts: facts.demoMode };
}

const NONE = { show: false, pricing: false, facts: false };
const ALL = { show: true, pricing: true, facts: true };

describe("demo disclosures", () => {
  it("stay hidden while demo mode is on but the database holds no demo data", async () => {
    await createPlatformSettings({ features: { demoMode: true } });
    expect(await hasDemoData()).toBe(false);
    expect(await disclosures()).toEqual(NONE);
    expect(await bannerText()).toBe("");
  });

  it("show while demo mode is on and a demo batch is complete", async () => {
    await createPlatformSettings({ features: { demoMode: true } });
    await createDemoMetadata({ status: "COMPLETE" });
    await createJob({ isDemo: true });
    await createJob();
    await createJob();
    expect(await disclosures()).toEqual(ALL);
    // Genuine jobs outnumber the one sample job: "Some".
    expect(await bannerText()).toContain("Some profiles and jobs on FORGE are samples");
  });

  it("leave out the banner once no sample job or profile is listed", async () => {
    await createPlatformSettings({ features: { demoMode: true } });
    await createDemoMetadata({ status: "COMPLETE" });
    await createJob();
    expect(await disclosures()).toEqual(ALL);
    expect(await bannerText()).toBe("");
  });

  it("stay hidden when demo mode is off, even with demo data", async () => {
    await createPlatformSettings({ features: { demoMode: false } });
    await createDemoMetadata({ status: "COMPLETE" });
    expect(await disclosures()).toEqual(NONE);
    expect(await bannerText()).toBe("");
  });

  it("ignore batches that were reset, failed or are still seeding", async () => {
    await createPlatformSettings({ features: { demoMode: true } });
    await createDemoMetadata({ status: "RESET" });
    await createDemoMetadata({ status: "FAILED" });
    await createDemoMetadata({ status: "SEEDING", finishedAt: null });
    expect(await showDemoDisclosures()).toBe(false);
  });

  it("cache the presence check until a seed, generate or reset clears it", async () => {
    await createPlatformSettings({ features: { demoMode: true } });
    expect(await hasDemoData()).toBe(false);
    const batch = await createDemoMetadata({ status: "COMPLETE" });
    expect(await hasDemoData()).toBe(false);
    invalidateDemoDependentCaches();
    expect(await hasDemoData()).toBe(true);
    await DemoMetadataModel.updateOne({ _id: batch._id }, { $set: { status: "RESET" } });
    invalidateDemoDependentCaches();
    expect(await showDemoDisclosures()).toBe(false);
  });

  it("let a visitor hide the banner for the browser session", async () => {
    await createPlatformSettings({ features: { demoMode: true } });
    await createDemoMetadata({ status: "COMPLETE" });
    setCookies({ [DEMO_NOTICE_COOKIE]: "hidden" });
    expect(await bannerText()).toBe("");
  });
});
