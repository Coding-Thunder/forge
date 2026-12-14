"use client";

import { useTransition } from "react";
import type * as React from "react";
import { useRouter } from "next/navigation";
import { LockIcon } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { handleActionResult } from "@/components/forms/action-feedback";
import { RadioGroupField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { StepFooter } from "@/components/onboarding/step-controls";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { chooseRoleSchema, type ChooseRoleInput, type OnboardingRole } from "@/lib/validation/onboarding";
import { chooseRoleAction } from "@/server/actions/onboarding";

type ChooseRoleValues = z.output<typeof chooseRoleSchema>;

const ROLE_OPTIONS = [
  {
    value: "FREELANCER",
    label: "Freelancer",
    description: "I want to find work: build a profile and portfolio, send proposals and deliver projects.",
  },
  {
    value: "CLIENT",
    label: "Client",
    description: "I want to hire: post jobs, compare proposals and work with independent professionals.",
  },
];

const ROLE_NAMES: Record<OnboardingRole, string> = { FREELANCER: "freelancer", CLIENT: "client" };

/**
 * Step 2: freelancer or client. `preselected` comes from `/register?role=`;
 * only `chooseRoleAction` sets the role, once.
 */
export function RoleStep({ currentRole, preselected }: { currentRole: OnboardingRole | null; preselected: OnboardingRole | null }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const initial = currentRole ?? preselected;
  const form = useForm<ChooseRoleInput, unknown, ChooseRoleValues>({
    resolver: zodResolver(chooseRoleSchema),
    defaultValues: initial ? { role: initial } : {},
  });

  const submitRole = (role: OnboardingRole) =>
    startTransition(async () => {
      const result = await chooseRoleAction({ role });
      if (handleActionResult(result, { form, success: false })) {
        router.push(result.data.redirectTo);
        router.refresh();
      }
    });

  // A role that is already set is locked: Continue just moves on (the action is idempotent for the same role).
  const onSubmit = currentRole
    ? (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        submitRole(currentRole);
      }
    : form.handleSubmit((values: ChooseRoleValues) => submitRole(values.role));

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <RadioGroupField
        control={form.control}
        name="role"
        label="How will you use FORGE?"
        options={ROLE_OPTIONS}
        variant="cards"
        orientation="horizontal"
        disabled={currentRole !== null}
      />
      {currentRole ? (
        <Alert variant="info">
          <LockIcon aria-hidden />
          <AlertDescription>
            Your account is set up as a {ROLE_NAMES[currentRole]} account. The account type can&apos;t be changed; contact support if it is wrong.
          </AlertDescription>
        </Alert>
      ) : (
        <p className="type-caption text-muted-foreground">You choose once: the account type can&apos;t be changed later.</p>
      )}
      <FormRootError control={form.control} />
      <StepFooter backHref={null}>
        <SubmitButton pending={isPending} pendingLabel="Saving">
          Continue
        </SubmitButton>
      </StepFooter>
    </form>
  );
}
