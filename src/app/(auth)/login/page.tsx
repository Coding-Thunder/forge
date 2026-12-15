import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CircleCheckIcon } from "lucide-react";
import { LoginForm } from "@/components/auth/login-form";
import { ShowcaseLoginPanel } from "@/components/demo/showcase-login-panel";
import { toRoute } from "@/components/layout/nav";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { firstSearchParam } from "@/lib/validation/common";
import { isMembershipExemptPath, routeAccessFor } from "@/server/access/policy";
import { postAuthRedirect, safeNextPath } from "@/server/auth/redirects";
import { getViewer } from "@/server/auth/viewer";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to FORGE to find work, hire freelancers and manage your contracts.",
  alternates: { canonical: "/login" },
};

/**
 * Whether `next` is a members-only page (the Payment Shield, §18), such as
 * the marketplace a signed-out visitor was sent here from. Staff pages and
 * paths FORGE does not serve are not.
 */
function isMembersOnlyPage(next: string | null): boolean {
  if (!next || isMembershipExemptPath(next)) return false;
  const audience = routeAccessFor(next)?.audience;
  return audience !== undefined && audience !== "admin";
}

/** Sign-in (§24 `/login`). Signed-in visitors go straight to where they belong. */
export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const next = safeNextPath(firstSearchParam(params.next));
  const viewer = await getViewer();
  if (viewer) redirect(postAuthRedirect(viewer, next));
  const passwordReset = firstSearchParam(params.reset) === "success";
  // Visitors sent here from a members-only page learn why, and that they can create an account.
  const description = isMembersOnlyPage(next)
    ? "Jobs and freelancer profiles are open to members. Sign in, or create an account to get started."
    : "Welcome back. Sign in with your email and password.";

  return (
    <div className="space-y-6">
      <PageHeader title="Sign in" description={description} className="pb-0" />
      {passwordReset ? (
        <Alert variant="success">
          <CircleCheckIcon aria-hidden />
          <AlertDescription>Your password has been changed. Sign in with your new password.</AlertDescription>
        </Alert>
      ) : null}
      <LoginForm next={next} />
      <p className="text-center text-sm text-muted-foreground">
        New to FORGE?{" "}
        <Link href={toRoute("/register")} className="font-medium text-primary underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
      <ShowcaseLoginPanel />
    </div>
  );
}
