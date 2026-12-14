import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { toRoute } from "@/components/layout/nav";
import { PageHeader } from "@/components/shared/page-header";
import { postAuthRedirect } from "@/server/auth/redirects";
import { getViewer } from "@/server/auth/viewer";

export const metadata: Metadata = {
  title: "Reset your password",
  description: "Get a link to choose a new password for your FORGE account.",
  alternates: { canonical: "/forgot-password" },
};

/** Password reset request (§24 `/forgot-password`). Always shows the same confirmation. */
export default async function ForgotPasswordPage() {
  const viewer = await getViewer();
  if (viewer) redirect(postAuthRedirect(viewer));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reset your password"
        description="Enter the email you signed up with and we will send you a link to choose a new password."
        className="pb-0"
      />
      <ForgotPasswordForm />
      <p className="text-center text-sm text-muted-foreground">
        Remembered it?{" "}
        <Link href={toRoute("/login")} className="font-medium text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
