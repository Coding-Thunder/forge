import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PauseCircleIcon } from "lucide-react";
import { RegisterForm, type RegisterRoleHint } from "@/components/auth/register-form";
import { toRoute } from "@/components/layout/nav";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { firstSearchParam } from "@/lib/validation/common";
import { postAuthRedirect } from "@/server/auth/redirects";
import { getViewer } from "@/server/auth/viewer";
import { getPlatformSettings } from "@/server/services/settings";

export const metadata: Metadata = {
  title: "Create your account",
  description: "Create a FORGE account to find freelance work or hire independent professionals.",
  alternates: { canonical: "/register" },
};

function roleHint(value: string | undefined): RegisterRoleHint | null {
  const role = value?.trim().toLowerCase();
  return role === "freelancer" || role === "client" ? role : null;
}

const ROLE_COPY: Record<RegisterRoleHint, string> = {
  freelancer: "Create your account, then set up your freelancer profile.",
  client: "Create your account, then tell freelancers about your company.",
};

/** Sign-up (§24 `/register`). `?role=freelancer|client` preselects the account type on the next step. */
export default async function RegisterPage({ searchParams }: PageProps<"/register">) {
  const params = await searchParams;
  const viewer = await getViewer();
  if (viewer) redirect(postAuthRedirect(viewer));
  const role = roleHint(firstSearchParam(params.role));
  const settings = await getPlatformSettings();

  if (!settings.features.registrationsOpen) {
    return (
      <div className="space-y-6">
        <PageHeader title="Registrations are paused" className="pb-0" />
        <Alert variant="info">
          <PauseCircleIcon aria-hidden />
          <AlertTitle>New accounts can&apos;t be created right now</AlertTitle>
          <AlertDescription>Please try again later. If you already have an account, you can sign in as usual.</AlertDescription>
        </Alert>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button asChild className="sm:flex-1">
            <Link href={toRoute("/login")}>Sign in</Link>
          </Button>
          <Button asChild variant="outline" className="sm:flex-1">
            <Link href={toRoute("/contact")}>Contact us</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Create your account"
        description={role ? ROLE_COPY[role] : "Find work or hire freelancers. You choose your account type on the next step."}
        className="pb-0"
      />
      <RegisterForm role={role} />
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href={toRoute("/login")} className="font-medium text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
