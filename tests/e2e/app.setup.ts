// What: the "app-server" setup project: its web server (the standalone server via scripts/start.mjs, see playwright.config.ts) starts after the global setup; this preflight checks the app, the database and the simulator before any spec runs.
// Inputs: the running app on 127.0.0.1:3200, forge_e2e prepared by the global setup, the Razorpay simulator.
// Outputs: a passing setup test, or a failure that skips the desktop and mobile projects with a message saying what is missing.
import { E2E_SUPER_ADMIN, SIM_URL } from "./support/constants";
import { expect, test } from "./support/fixtures";

test("the app, forge_e2e and the Razorpay simulator are ready", { tag: "@smoke" }, async ({ request, db, sim }) => {
  await test.step("app health", async () => {
    const response = await request.get("/api/health");
    expect(response.status(), "GET /api/health (503 means the app cannot reach forge_e2e)").toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok", database: "up" });
  });

  await test.step("forge_e2e is initialised", async () => {
    const admin = await db.findUserByEmail(E2E_SUPER_ADMIN.email);
    expect(admin, `the fixture super admin ${E2E_SUPER_ADMIN.email} (run once without E2E_SKIP_RESET=1)`).not.toBeNull();
    expect(admin?.role).toBe("SUPER_ADMIN");
    expect(await db.platformSettings(), "the platform settings document written by db:init").not.toBeNull();
  });

  await test.step("Razorpay simulator", async () => {
    expect(await sim.health(), `${SIM_URL}/health`).toBe(true);
  });
});
