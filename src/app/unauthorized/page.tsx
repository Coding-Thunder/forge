import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { EyeIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PATHS, dashboardHrefFor, dashboardLabelFor, toRoute } from "@/components/layout/nav";
import { EndSupportViewButton } from "@/components/layout/session-actions";
import { StatusPage } from "@/components/layout/status-page";
import { ROLE_LABELS } from "@/lib/domain/enums";
import { isPaymentsConfigured } from "@/lib/env";
import { getViewer, type Viewer } from "@/server/auth/viewer";
import { logger } from "@/server/logger";

export const metadata: Metadata = {
  title: "Access denied",
  robots: { index: false, follow: false },
};

async function loadViewer(): Promise<Viewer | null> {
  try {
    return await getViewer();
  } catch (error) {
    unstable_rethrow(error);
    logger.warn("unauthorized.viewer_unavailable", { error });
    return null;
  }
}

export default async function UnauthorizedPage() {
  const viewer = await loadViewer();

  if (viewer?.supportView) {
    return (
      <StatusPage
        code="403"
        title="Not available in support view"
        description={
          <>
            You are viewing FORGE as <span className="font-medium text-foreground">{viewer.fullName}</span>
            {viewer.role ? ` (${ROLE_LABELS[viewer.role]})` : ""}, so you can only open pages that account can open. End the support
            view to return to the admin console.
          </>
        }
        actions={
          <>
            <EndSupportViewButton variant="default" size="default" />
            <Button asChild variant="outline">
              <Link href={dashboardHrefFor(viewer)}>Back to their dashboard</Link>
            </Button>
          </>
        }
      >
        <p className="flex items-start gap-2 type-caption text-muted-foreground">
          <EyeIcon className="mt-px size-3.5 shrink-0" aria-hidden />
          Support views are read-only and every one is recorded in the audit log.
        </p>
      </StatusPage>
    );
  }

  if (viewer) {
    return (
      <StatusPage
        code="403"
        title="You do not have access to this page"
        description={
          <>
            You are signed in as <span className="font-medium text-foreground">{viewer.email}</span>
            {viewer.role ? ` with a ${ROLE_LABELS[viewer.role].toLowerCase()} account` : ""}. This page belongs to a different kind of
            account. If you think you should have access, contact support.
          </>
        }
        actions={
          <>
            <Button asChild>
              <Link href={dashboardHrefFor(viewer)}>{dashboardLabelFor(viewer, { checkoutOpen: isPaymentsConfigured() })}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={toRoute(PATHS.home)}>Go to the home page</Link>
            </Button>
            <Button asChild variant="ghost">
              <Link href={toRoute(PATHS.contact)}>Contact support</Link>
            </Button>
          </>
        }
      />
    );
  }

  return (
    <StatusPage
      code="403"
      title="Sign in to continue"
      description="This page is only available to signed-in members with the right kind of account. Sign in, or create an account to get started."
      actions={
        <>
          <Button asChild>
            <Link href={toRoute(PATHS.login)}>Sign in</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={toRoute(PATHS.register)}>Create an account</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href={toRoute(PATHS.home)}>Go to the home page</Link>
          </Button>
        </>
      }
    />
  );
}
