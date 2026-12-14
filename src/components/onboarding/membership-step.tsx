import type { Route } from "next";
import { CircleCheckIcon, InfoIcon, MailWarningIcon } from "lucide-react";
import { RefreshStatusButton } from "@/components/auth/refresh-status-button";
import { MembershipCheckout } from "@/components/billing/membership-checkout";
import { toRoute } from "@/components/layout/nav";
import { ResendVerificationButton } from "@/components/layout/resend-verification-button";
import { ConfirmStepButton, StepFooter } from "@/components/onboarding/step-controls";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { formatDate, pluralize } from "@/lib/format";
import { membershipStepState, onboardingStepPath, type OnboardingRole } from "@/lib/validation/onboarding";
import type { MembershipStepData } from "@/server/services/onboarding/state";

const ROLE_UNLOCKS: Record<OnboardingRole, (data: MembershipStepData) => string> = {
  FREELANCER: (data) =>
    `As a member you appear in freelancer search, can send up to ${pluralize(data.freelancerProposalsPerMonth, "proposal")} a month, answer invitations, message clients and take on contracts.`,
  CLIENT: (data) =>
    `As a member you can keep up to ${pluralize(data.clientOpenJobs, "open job")} at a time, invite freelancers, compare proposals, message and hire.`,
};

function VerifyEmailPanel({ email, readOnly }: { email: string; readOnly: boolean }) {
  return (
    <Alert variant="warning">
      <MailWarningIcon aria-hidden />
      <AlertTitle>Verify your email to continue</AlertTitle>
      <AlertDescription className="flex flex-col gap-3">
        <span>
          We sent a verification link to <span className="font-medium text-foreground">{email}</span>. Receipts and invoices go to this
          address, so checkout opens once it is verified. You can look at the plans in the meantime.
        </span>
        <span className="flex flex-col gap-2 sm:flex-row">
          <ResendVerificationButton disabled={readOnly} />
          <RefreshStatusButton variant="ghost">I have verified it</RefreshStatusButton>
        </span>
      </AlertDescription>
    </Alert>
  );
}

/** What membership unlocks for the role, a look at the real marketplace and, in demo mode, what sample listings are. */
function MembershipValue({ role, data }: { role: OnboardingRole; data: MembershipStepData }) {
  return (
    <section aria-labelledby="membership-value" className="space-y-4 rounded-lg border bg-muted/40 p-4">
      <div className="space-y-1">
        <h2 id="membership-value" className="type-title-4">
          What your membership unlocks
        </h2>
        <p className="text-sm text-muted-foreground">{ROLE_UNLOCKS[role](data)}</p>
      </div>
      {data.categories.length > 0 ? (
        <div className="space-y-2">
          <h3 className="type-label">Categories on FORGE</h3>
          <ul className="flex flex-wrap gap-1.5">
            {data.categories.map((category) => (
              <li key={category.id}>
                <Badge variant="outline">{category.name}</Badge>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {data.demoMode ? (
        <p className="flex gap-2 type-caption text-muted-foreground">
          <InfoIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>
            FORGE also shows sample jobs and profiles so you can see how the marketplace works. You can browse them, but they can&apos;t be
            applied to, hired or paid.
          </span>
        </p>
      ) : null}
    </section>
  );
}

/**
 * Step 9: the membership (F7's `MembershipCheckout`). Checkout needs a
 * verified email; the step completes only once the server sees access.
 */
export function MembershipStep({
  role,
  email,
  emailVerified,
  membership,
  data,
  readOnly,
  backHref,
}: {
  role: OnboardingRole;
  email: string;
  emailVerified: boolean;
  membership: { hasAccess: boolean; status: string; periodEnd: string | null };
  data: MembershipStepData;
  readOnly: boolean;
  backHref: Route | null;
}) {
  const state = membershipStepState({ emailVerified, membership });

  if (state === "ACTIVE") {
    return (
      <div className="space-y-5">
        <Alert variant="success">
          <CircleCheckIcon aria-hidden />
          <AlertTitle>{membership.periodEnd ? `Your membership is active until ${formatDate(membership.periodEnd)}` : "Your membership is active"}</AlertTitle>
          <AlertDescription>Continue to finish setting up your account.</AlertDescription>
        </Alert>
        <StepFooter backHref={backHref}>
          <ConfirmStepButton step="membership" />
        </StepFooter>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {state === "VERIFY_EMAIL" ? <VerifyEmailPanel email={email} readOnly={readOnly} /> : null}
      <MembershipValue role={role} data={data} />
      <MembershipCheckout next={toRoute(onboardingStepPath(10))} context="onboarding" hideEmailNotice={state === "VERIFY_EMAIL"} />
      <StepFooter backHref={backHref}>
        <span className="type-caption text-muted-foreground sm:text-right">The next step opens once your payment is confirmed.</span>
      </StepFooter>
    </div>
  );
}
