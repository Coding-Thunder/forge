"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LinkIcon } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { PasswordStrengthMeter } from "@/components/auth/password-strength-meter";
import { handleActionResult } from "@/components/forms/action-feedback";
import { TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { toRoute } from "@/components/layout/nav";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PASSWORD_MAX_LENGTH, resetPasswordSchema, type ResetPasswordInput } from "@/lib/validation/auth";
import { resetPasswordAction } from "@/server/actions/auth";

type ResetPasswordValues = z.output<typeof resetPasswordSchema>;

/** Shown for a missing, used or expired reset link. */
export function InvalidResetLink() {
  return (
    <div className="space-y-4">
      <Alert variant="warning">
        <LinkIcon aria-hidden />
        <AlertTitle>This reset link is invalid or has expired</AlertTitle>
        <AlertDescription>Reset links work once and expire after 1 hour. Request a new link to choose a password.</AlertDescription>
      </Alert>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button asChild className="sm:flex-1">
          <Link href={toRoute("/forgot-password")}>Request a new link</Link>
        </Button>
        <Button asChild variant="outline" className="sm:flex-1">
          <Link href={toRoute("/login")}>Back to sign in</Link>
        </Button>
      </div>
    </div>
  );
}

/** A new password for the account behind `token` (A2's `resetPasswordAction`); success goes to /login. */
export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [invalid, setInvalid] = useState(false);
  const form = useForm<ResetPasswordInput, unknown, ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { token, password: "", confirmPassword: "" },
  });
  const password = useWatch({ control: form.control, name: "password" });

  const onValid = (values: ResetPasswordValues) =>
    startTransition(async () => {
      const result = await resetPasswordAction(values);
      if (!result.ok && result.error.fieldErrors?.token) {
        setInvalid(true);
        return;
      }
      if (handleActionResult(result, { form })) {
        router.replace(result.data.redirectTo);
      }
    });

  if (invalid) return <InvalidResetLink />;

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
      <div className="space-y-2">
        <TextField
          control={form.control}
          name="password"
          type="password"
          label="New password"
          autoComplete="new-password"
          maxLength={PASSWORD_MAX_LENGTH}
          autoFocus
        />
        <PasswordStrengthMeter password={password ?? ""} />
      </div>
      <TextField
        control={form.control}
        name="confirmPassword"
        type="password"
        label="Confirm new password"
        autoComplete="new-password"
        maxLength={PASSWORD_MAX_LENGTH}
      />
      <FormRootError control={form.control} />
      <SubmitButton pending={isPending} pendingLabel="Saving password" className="w-full">
        Save new password
      </SubmitButton>
    </form>
  );
}
