import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { DemoEnvironmentNotice } from "@/components/layout/demo-environment-notice";
import { DEMO_NOTICE_COOKIE } from "@/components/layout/demo-notice-cookie";
import { logger } from "@/server/logger";
import { showDemoDisclosures } from "@/server/services/settings/demo";

/**
 * DemoEnvironmentBanner (§17): while `features.demoMode` is on and the
 * database holds demo data (`showDemoDisclosures`), every page
 * starts with one compact line saying the marketplace is simulated, linking to
 * /about#demo-data. Visitors can hide it for the rest of their browser
 * session (a session cookie); it returns on the next visit. Disclosure
 * happens here, at the environment level, instead of badges on every card.
 */

/** The bar itself; exported for the style guide (`preview` keeps the dismiss button inert). */
export function DemoEnvironmentBar({ preview = false }: { preview?: boolean }) {
  return <DemoEnvironmentNotice preview={preview} />;
}

/** Renders nothing if the setting cannot be read. */
async function isDemoMode(): Promise<boolean> {
  try {
    return await showDemoDisclosures();
  } catch (error) {
    unstable_rethrow(error);
    logger.warn("layout.demo_banner_unavailable", { error });
    return false;
  }
}

export async function DemoEnvironmentBanner() {
  if (!(await isDemoMode())) return null;
  if ((await cookies()).get(DEMO_NOTICE_COOKIE)?.value === "hidden") return null;
  return <DemoEnvironmentBar />;
}
