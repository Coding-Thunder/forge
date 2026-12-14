// What: the "app-server" setup step that signs the bootstrapped super admin in once and saves its session for the specs that need it to promote their own staff accounts (tests/e2e/support/flows/admin.ts).
// Inputs: the running app on 127.0.0.1:3200 and the fixture super admin created by the global setup (E2E_SUPER_ADMIN).
// Outputs: .auth/super-admin.json (git-ignored storage state); a failure here skips the desktop and mobile projects.
import { E2E_SUPER_ADMIN } from "./support/constants";
import { expect, test } from "./support/fixtures";
import { signIn } from "./support/flows/auth";
import { SUPER_ADMIN_STATE } from "./support/flows/admin";
import { mainHeading } from "./support/flows/ui";

// The app allows 8 sign-ins per email per 15 minutes, so the specs reuse this one session instead of signing in again.
test("the bootstrapped super admin signs in once for the run", { tag: "@smoke" }, async ({ page }) => {
  await signIn(page, E2E_SUPER_ADMIN);
  await page.waitForURL(/\/admin(\?|$)/);
  await expect(mainHeading(page)).toHaveText("Overview");
  await page.context().storageState({ path: SUPER_ADMIN_STATE });
});
