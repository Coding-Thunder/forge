import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheckIcon, LinkIcon, MailIcon } from "lucide-react";
import { RefreshStatusButton } from "@/components/auth/refresh-status-button";
import { ResendVerificationForm } from "@/components/auth/resend-verification-form";
import { toRoute } from "@/components/layout/nav";
import { ResendVerificationButton } from "@/components/layout/resend-verification-button";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { isEmailDeliveryEnabled } from "@/lib/env";
import { firstSearchParam } from "@/lib/validation/common";
import { postAuthRedirect } from "@/server/auth/redirects";
import { getViewer, type Viewer } from "@/server/auth/viewer";

export const metadata: Metadata = {
  title: "Verify your email",
  robots: { index: false, follow: false },
};

type VerifyState = "verified" | "invalid" | "pending";

function verifyState(params: { status?: string; error?: string }, viewer: Viewer | null): VerifyState {
  if (viewer?.emailVerified || (params.status === "verified" && !params.error)) return "verified";
  if (params.error) return "invalid";
  return "pending";
}

/** How to get a new link: the signed-in button, or the email form for visitors. */
function ResendControls({ viewer }: { viewer: Viewer | null }) {
  if (!viewer) return <ResendVerificationForm />;
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <ResendVerificationButton disabled={Boolean(viewer.supportView)} />
      <RefreshStatusButton variant="ghost">I have verified it</RefreshStatusButton>
    </div>
  );
}

/**
 * Email verification (§24 `/verify-email`): "check your inbox" with resend,
 * "verified" with a way on (Better Auth redirects here with
 * `?status=verified`), or an invalid or expired link (`?error=…`) with resend.
 */
export default async function VerifyEmailPage({ searchParams }: PageProps<"/verify-email">) {
  const params = await searchParams;
  const viewer = await getViewer();

  // Without email (EMAIL_TRANSPORT=none, §19) there is no link to open and nothing is required.
  if (!isEmailDeliveryEnabled()) {
    return (
      <div className="space-y-6">
        <PageHeader title="Email verification" className="pb-0" />
        <Alert variant="info">
          <MailIcon aria-hidden />
          <AlertTitle>No verification needed for now</AlertTitle>
          <AlertDescription>FORGE doesn&apos;t send email yet, so addresses aren&apos;t verified. Your account works without it.</AlertDescription>
        </Alert>
        <Button asChild className="w-full">
          <Link href={viewer ? postAuthRedirect(viewer) : toRoute("/login")}>{viewer ? "Continue" : "Sign in"}</Link>
        </Button>
      </div>
    );
  }

  const state = verifyState({ status: firstSearchParam(params.status), error: firstSearchParam(params.error) }, viewer);

  if (state === "verified") {
    const next = viewer ? postAuthRedirect(viewer) : toRoute("/login");
    return (
      <div className="space-y-6">
        <PageHeader title="Your email is verified" className="pb-0" />
        <Alert variant="success">
          <CircleCheckIcon aria-hidden />
          <AlertTitle>Thanks for confirming your address</AlertTitle>
          <AlertDescription>
            {viewer ? `Receipts and account messages will go to ${viewer.email}.` : "Sign in to continue setting up your account."}
          </AlertDescription>
        </Alert>
        <Button asChild className="w-full">
          <Link href={next}>{viewer ? "Continue" : "Sign in"}</Link>
        </Button>
      </div>
    );
  }

  if (state === "invalid") {
    return (
      <div className="space-y-6">
        <PageHeader title="This link has expired" className="pb-0" />
        <Alert variant="warning">
          <LinkIcon aria-hidden />
          <AlertTitle>The verification link is invalid or has expired</AlertTitle>
          <AlertDescription>Verification links expire after a while and work once. Send yourself a new one.</AlertDescription>
        </Alert>
        <ResendControls viewer={viewer} />
        {viewer ? null : (
          <p className="text-center text-sm text-muted-foreground">
            Already verified?{" "}
            <Link href={toRoute("/login")} className="font-medium text-primary underline-offset-4 hover:underline">
              Sign in
            </Link>
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Check your inbox" className="pb-0" />
      <Alert variant="info">
        <MailIcon aria-hidden />
        <AlertTitle>We sent you a verification link</AlertTitle>
        <AlertDescription>
          {viewer
            ? `Open the link we emailed to ${viewer.email} to verify your address. It can take a minute to arrive; check your spam folder too.`
            : "Open the link we emailed you to verify your address. It can take a minute to arrive; check your spam folder too."}
        </AlertDescription>
      </Alert>
      <ResendControls viewer={viewer} />
      {viewer ? (
        <Button asChild variant="outline" className="w-full">
          <Link href={postAuthRedirect(viewer)}>Continue for now</Link>
        </Button>
      ) : null}
    </div>
  );
}
