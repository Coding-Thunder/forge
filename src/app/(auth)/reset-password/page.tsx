import type { Metadata } from "next";
import { InvalidResetLink, ResetPasswordForm } from "@/components/auth/reset-password-form";
import { PageHeader } from "@/components/shared/page-header";
import { firstSearchParam } from "@/lib/validation/common";

export const metadata: Metadata = {
  title: "Choose a new password",
  robots: { index: false, follow: false },
};

/**
 * Password reset (§24 `/reset-password`), opened from the emailed link with
 * `?token=…`. Better Auth sends `?error=INVALID_TOKEN` for used or expired
 * links. Works signed in or out: the link proves ownership of the email.
 */
export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const params = await searchParams;
  const token = firstSearchParam(params.token)?.trim() ?? "";
  const invalid = !token || Boolean(firstSearchParam(params.error));

  return (
    <div className="space-y-6">
      <PageHeader
        title={invalid ? "Reset link not valid" : "Choose a new password"}
        description={invalid ? undefined : "Use at least 10 characters. After saving, sign in with the new password."}
        className="pb-0"
      />
      {invalid ? <InvalidResetLink /> : <ResetPasswordForm token={token} />}
    </div>
  );
}
