import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { toRoute } from "@/components/layout/nav";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { isEmailDeliveryEnabled } from "@/lib/env";
import { postAuthRedirect } from "@/server/auth/redirects";
import { getViewer } from "@/server/auth/viewer";

export const metadata: Metadata = {
  title: "Reset your password",
  description: "Get a link to choose a new password for your FORGE account.",
  alternates: { canonical: "/forgot-password" },
};

function SignInLink() {
  return (
    <p className="text-center text-sm text-muted-foreground">
      Remembered it?{" "}
      <Link href={toRoute("/login")} className="font-medium text-primary underline-offset-4 hover:underline">
        Sign in
      </Link>
    </p>
  );
}

/**
 * Without email (EMAIL_TRANSPORT=none, §19) the FORGE team resets passwords:
 * the person writes through the contact form (stored for admins), and an
 * admin gives the account owner a one-time link from /admin/users/[id].
 */
function TeamAssistedReset() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Reset your password"
        description="FORGE doesn't send email yet, so the FORGE team resets passwords for you."
        className="pb-0"
      />
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>
          Send us a message from the contact page. Choose &ldquo;Account or technical support&rdquo; and give the email address on your
          account.
        </li>
        <li>We check that the request comes from the account&apos;s owner.</li>
        <li>We give you a one-time link to choose a new password. It works once and expires after an hour.</li>
      </ol>
      <Button asChild className="w-full">
        <Link href="/contact?topic=support">Contact the FORGE team</Link>
      </Button>
      <SignInLink />
    </div>
  );
}

/** Password reset request (§24 `/forgot-password`). Always shows the same confirmation. */
export default async function ForgotPasswordPage() {
  const viewer = await getViewer();
  if (viewer) redirect(postAuthRedirect(viewer));
  if (!isEmailDeliveryEnabled()) return <TeamAssistedReset />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reset your password"
        description="Enter the email you signed up with and we will send you a link to choose a new password."
        className="pb-0"
      />
      <ForgotPasswordForm />
      <SignInLink />
    </div>
  );
}
