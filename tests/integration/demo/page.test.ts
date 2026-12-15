import { createElement, type ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import mongoose from "mongoose";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminDemoDataPage from "@/app/admin/demo-data/page";
import { toClientViewer } from "@/components/layout/client-viewer";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { requirePermission } from "@/server/auth/viewer";
import { DemoMetadataModel } from "@/server/models/demo-metadata";
import { prepareDemoSeed, seedDemoData } from "@/server/seed";
import { createDemoMetadata, createPlatformSettings } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { setRequestHeaders } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";
import { insertTaxonomy, SMALL_SEED, TEST_ANCHOR } from "./helpers";

// The shared next/navigation mock plus the client hooks that client components call.
vi.mock("next/navigation", async () => {
  const { nextNavigationModule } = await import("../../setup/next-mocks");
  const router = {
    back: () => undefined,
    forward: () => undefined,
    refresh: () => undefined,
    push: () => undefined,
    replace: () => undefined,
    prefetch: () => undefined,
  };
  return {
    ...nextNavigationModule,
    useRouter: () => router,
    usePathname: () => "/admin/demo-data",
    useSearchParams: () => new URLSearchParams(),
    useParams: () => ({}),
  };
});

setupTestDatabase();

// For next/link, which reads the app router from context.
const ROUTER: AppRouterInstance = {
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  push: () => undefined,
  replace: () => undefined,
  prefetch: () => undefined,
  bfcacheId: "test",
};

function textOf(markup: string): string {
  return markup
    // A line-break opportunity (an email wraps after its "@"), not a space.
    .replace(/<wbr\s*\/?>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

/** The admin demo-data page as HTML text, rendered the way the admin shell hosts it. */
async function renderPage(): Promise<string> {
  setRequestHeaders({ "x-forge-pathname": "/admin/demo-data", "x-forge-search": "" });
  const viewer = await requirePermission("admin.demo.manage");
  const element = await AdminDemoDataPage();
  const html = renderToString(
    createElement(
      AppRouterContext.Provider,
      { value: ROUTER },
      createElement(
        TooltipProvider,
        null,
        createElement(ViewerProvider, { viewer: toClientViewer(viewer) } as ComponentProps<typeof ViewerProvider>, element),
      ),
    ),
  );
  return textOf(html);
}

beforeEach(async () => {
  await insertTaxonomy();
  await createPlatformSettings();
  const admin = await createPasswordUser({ role: "ADMIN" });
  await signIn(admin.email);
});

describe("admin demo-data page", () => {
  it("names the next step when there is no demo data", async () => {
    const text = await renderPage();
    expect(text).toContain("Demo data");
    expect(text).toContain("0 demo records");
    expect(text).toContain("No demo data yet");
    expect(text).toContain("Use Seed demo data above");
    expect(text).toContain("No batches yet");
    expect(text).toContain("Seed demo data");
    expect(text).toContain("Generate batch");
    expect(text).toContain("Run checks");
    expect(text).toContain("There is no demo data to reset.");
    expect(text).toContain("Change Show demo data and Showcase sign-ins in platform settings");
    expect(text).not.toContain("Demo data tools are disabled");
  });

  it("shows counts and batches once seeded, and offers generate instead of a second seed", async () => {
    const report = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    const text = await renderPage();
    expect(text).toContain(`${report.total.toLocaleString("en-IN")} demo records`);
    expect(text).toContain("The initial seed exists.");
    expect(text).toContain("Initial seed");
    expect(text).toContain(report.batchId);
    expect(text).toContain("Complete");
    expect(text).toContain("Reset demo data");
    expect(text).not.toContain("No demo data yet");
  });

  it("explains the sample password and offers the sample account tools to a super admin only", async () => {
    await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    const asAdmin = await renderPage();
    expect(asAdmin).toContain("Sample account password Derived on the server");
    expect(asAdmin).toContain("Never shown or stored in plain text.");
    expect(asAdmin).toContain("showcase.freelancer@demo.forge.invalid");
    expect(asAdmin).not.toContain("Repair sample accounts");
    expect(asAdmin).not.toContain("Sign out all sample accounts");

    const owner = await createPasswordUser({ role: "SUPER_ADMIN" });
    await signIn(owner.email);
    const asOwner = await renderPage();
    expect(asOwner).toContain("Repair sample accounts");
    expect(asOwner).toContain("Sign out all sample accounts");
    expect(asOwner).toContain("Turning it off signs both sample accounts out at once.");
  });

  it("shows the progress of a running batch", async () => {
    const prepared = await prepareDemoSeed({ ...SMALL_SEED });
    await DemoMetadataModel.updateOne(
      { batchId: prepared.batchId },
      { $set: { progress: { stage: "Writing proposals", completed: 400, total: 800 } } },
    );
    const text = await renderPage();
    expect(text).toContain("Running now");
    expect(text).toContain("Initial seed: Writing proposals");
    expect(text).toContain("400 of 800 records (50%)");
    expect(text).toContain("Wait for the running batch to finish.");
  });

  it("replaces the tools with an explanation on a database that is not a development database", async () => {
    const db = mongoose.connection.db;
    if (!db) throw new Error("not connected");
    await db
      .collection<{ _id: string; environment: string; setAt: Date; setBy: string }>("forgeMeta")
      .updateOne({ _id: "environment" }, { $set: { environment: "production", setAt: new Date(), setBy: "test" } }, { upsert: true });

    const text = await renderPage();
    expect(text).toContain("Demo data tools are disabled on this database: the database is marked as production");
    expect(text).not.toContain("Seed demo data");
    expect(text).not.toContain("Generate batch");
    expect(text).not.toContain("Reset demo data");
    expect(text).toContain("Run checks");
  });

  it("shows the production sample batch read-only on a production database, without sample sign-in tools", async () => {
    const db = mongoose.connection.db;
    if (!db) throw new Error("not connected");
    await db
      .collection<{ _id: string; environment: string; setAt: Date; setBy: string }>("forgeMeta")
      .updateOne({ _id: "environment" }, { $set: { environment: "production", setAt: new Date(), setBy: "test" } }, { upsert: true });
    const owner = await createPasswordUser({ role: "SUPER_ADMIN" });
    await signIn(owner.email);

    const empty = await renderPage();
    expect(empty).toContain("Sample marketplace");
    expect(empty).toContain("Not seeded yet. The operator adds the sample marketplace with pnpm marketplace:seed-production");
    expect(empty).toContain("Not created on production");
    expect(empty).not.toContain("Repair sample accounts");
    expect(empty).not.toContain("Sample account password");
    expect(empty).not.toContain("--confirm-database");
    expect(empty).toContain("Turning Show demo data off hides all of them at once.");

    // A run is writing the batch: running the command again would only report it busy.
    const batch = await createDemoMetadata({
      batchId: "prod-seed-20261215T101500Z-abc123",
      profile: "PRODUCTION",
      status: "SEEDING",
      finishedAt: null,
      heartbeatAt: new Date(),
      attempts: 1,
      counts: {},
    });
    const writing = await renderPage();
    expect(writing).toContain("A run of pnpm marketplace:seed-production is writing this batch now.");
    expect(writing).not.toContain("again to finish this batch");

    // It failed: the operator runs the command again, which resumes it.
    await batch.updateOne({ $set: { status: "FAILED", finishedAt: new Date(), error: "Interrupted." } });
    const failed = await renderPage();
    expect(failed).toContain("The operator runs pnpm marketplace:seed-production again to finish this batch");
    expect(failed).toContain("Interrupted.");

    await batch.updateOne({ $set: { status: "COMPLETE", attempts: 2, error: null, counts: { users: 1000, jobs: 1000, proposals: 4000 } } });
    const seeded = await renderPage();
    expect(seeded).toContain("prod-seed-20261215T101500Z-abc123");
    expect(seeded).toContain("Complete");
    expect(seeded).toContain(`Sample records ${(6000).toLocaleString("en-IN")}`);
    expect(seeded).toContain("Seeded with pnpm marketplace:seed-production. Running it again changes nothing.");
    expect(seeded).toContain("Sample data");
    expect(seeded).not.toContain("Seed demo data");
    expect(seeded).not.toContain("Reset demo data");
  });
});
