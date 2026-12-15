import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { DemoEnvironmentNotice } from "@/components/layout/demo-environment-notice";
import { DEMO_NOTICE_COOKIE } from "@/components/layout/demo-notice-cookie";
import { logger } from "@/server/logger";
import { getSampleDisclosure, type SampleShare } from "@/server/services/public/sample-disclosure";

/**
 * DemoEnvironmentBanner (§17): while the sample disclosures are on
 * (`getSampleDisclosure`: "Show demo data" on, a completed sample batch in
 * the database and at least one sample job or profile listed), every page
 * starts with one compact line saying that most,
 * or some, profiles and jobs on FORGE are samples, linking to
 * /about#sample-content. Visitors can hide it for the rest of their browser
 * session (a session cookie); it returns on the next visit. Every sample
 * also carries its own "Sample" label, so hiding the line hides nothing
 * a member needs to tell samples apart.
 */

/** The bar itself; exported for the style guide (`preview` keeps the dismiss button inert). */
export function DemoEnvironmentBar({ share = "most", preview = false }: { share?: SampleShare; preview?: boolean }) {
  return <DemoEnvironmentNotice share={share} preview={preview} />;
}

/** The share to disclose; null (nothing rendered) while the disclosures are off or cannot be read. */
async function disclosedShare(): Promise<SampleShare | null> {
  try {
    return await getSampleDisclosure();
  } catch (error) {
    unstable_rethrow(error);
    logger.warn("layout.demo_banner_unavailable", { error });
    return null;
  }
}

export async function DemoEnvironmentBanner() {
  const share = await disclosedShare();
  if (!share) return null;
  if ((await cookies()).get(DEMO_NOTICE_COOKIE)?.value === "hidden") return null;
  return <DemoEnvironmentBar share={share} />;
}
