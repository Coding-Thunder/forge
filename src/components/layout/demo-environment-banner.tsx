import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { FlaskConicalIcon } from "lucide-react";
import { PATHS, toRoute } from "@/components/layout/nav";
import { logger } from "@/server/logger";
import { getDemoVisibility } from "@/server/services/settings/demo";

/** The bar itself; exported for the style guide. */
export function DemoEnvironmentBar() {
  return (
    <div role="region" aria-label="Demo environment" className="border-b border-info/20 bg-info-soft text-info" data-print-hidden>
      <p className="mx-auto flex max-w-7xl items-center justify-center gap-2 px-4 py-1.5 text-center type-caption sm:px-6 lg:px-8">
        <FlaskConicalIcon className="hidden size-3.5 shrink-0 sm:block" aria-hidden />
        <span>
          <span className="font-semibold">Demo environment:</span> listings, profiles and activity marked Demo are sample data.{" "}
          <Link href={toRoute(`${PATHS.about}#demo-data`)} className="font-medium underline underline-offset-2 hover:text-foreground">
            Learn more
          </Link>
        </span>
      </p>
    </div>
  );
}

/** Shown on every page while demo mode is on (§17). Renders nothing if the setting cannot be read. */
async function isDemoMode(): Promise<boolean> {
  try {
    return (await getDemoVisibility()).demoMode;
  } catch (error) {
    unstable_rethrow(error);
    logger.warn("layout.demo_banner_unavailable", { error });
    return false;
  }
}

export async function DemoEnvironmentBanner() {
  return (await isDemoMode()) ? <DemoEnvironmentBar /> : null;
}
