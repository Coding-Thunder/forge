import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PATHS, dashboardHrefFor, dashboardLabelFor, toRoute } from "@/components/layout/nav";
import { isPaymentsConfigured } from "@/lib/env";
import { StatusPage } from "@/components/layout/status-page";
import { getViewer } from "@/server/auth/viewer";
import { logger } from "@/server/logger";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: false },
};

async function viewerDashboard() {
  try {
    const viewer = await getViewer();
    return viewer ? { href: dashboardHrefFor(viewer), label: dashboardLabelFor(viewer, { checkoutOpen: isPaymentsConfigured() }) } : null;
  } catch (error) {
    unstable_rethrow(error);
    logger.warn("not_found.viewer_unavailable", { error });
    return null;
  }
}

export default async function NotFound() {
  const dashboard = await viewerDashboard();
  return (
    <StatusPage
      code="404"
      title="We could not find that page"
      description="The link may be out of date, or the page may have been moved or removed. Check the address, or continue from one of these pages."
      actions={
        <>
          {dashboard ? (
            <Button asChild>
              <Link href={dashboard.href}>{dashboard.label}</Link>
            </Button>
          ) : (
            <Button asChild>
              <Link href={toRoute(PATHS.home)}>Go to the home page</Link>
            </Button>
          )}
          <Button asChild variant="outline">
            <Link href={toRoute(PATHS.jobs)}>Browse jobs</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={toRoute(PATHS.freelancers)}>Find freelancers</Link>
          </Button>
        </>
      }
    />
  );
}
