"use client";

import { useId, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useController, useForm, useWatch, type Control } from "react-hook-form";
import type { z } from "zod";
import { PasswordStrengthMeter } from "@/components/auth/password-strength-meter";
import { handleActionResult } from "@/components/forms/action-feedback";
import { TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { toRoute } from "@/components/layout/nav";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldError, FieldLabel } from "@/components/ui/field";
import { PASSWORD_MAX_LENGTH, signUpSchema, type SignUpInput } from "@/lib/validation/auth";
import { signUpAction } from "@/server/actions/auth";

type SignUpValues = z.output<typeof signUpSchema>;

/** The role preselected on onboarding step 2 (`/register?role=freelancer|client`). */
export type RegisterRoleHint = "freelancer" | "client";

function TermsField({ control }: { control: Control<SignUpInput, unknown, SignUpValues> }) {
  const id = useId();
  const { field, fieldState } = useController({ control, name: "acceptTerms" });
  const { ref, name, value, onChange, onBlur } = field;
  return (
    <Field orientation="horizontal" data-invalid={fieldState.invalid} className="items-start gap-2.5">
      <Checkbox
        id={id}
        ref={ref}
        name={name}
        checked={value === true}
        onCheckedChange={(checked) => onChange(checked === true)}
        onBlur={onBlur}
        aria-invalid={fieldState.invalid || undefined}
        aria-describedby={fieldState.error ? `${id}-error` : undefined}
        className="mt-0.5"
      />
      <FieldContent>
        <FieldLabel htmlFor={id} className="block font-normal leading-snug">
          I agree to the{" "}
          <Link href={toRoute("/terms")} target="_blank" className="font-medium text-primary underline underline-offset-2">
            Terms of Service
          </Link>{" "}
          and the{" "}
          <Link href={toRoute("/privacy")} target="_blank" className="font-medium text-primary underline underline-offset-2">
            Privacy Policy
          </Link>
        </FieldLabel>
        <FieldError id={`${id}-error`} errors={fieldState.error ? [fieldState.error] : undefined} className="type-caption" />
      </FieldContent>
    </Field>
  );
}

/** Sign-up (A2's `signUpAction`). The account type is chosen next, in onboarding step 2. */
export function RegisterForm({ role }: { role: RegisterRoleHint | null }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const form = useForm<SignUpInput, unknown, SignUpValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { fullName: "", email: "", password: "", confirmPassword: "", acceptTerms: false },
  });
  const [password, fullName, email] = useWatch({ control: form.control, name: ["password", "fullName", "email"] });

  const onValid = () =>
    startTransition(async () => {
      const result = await signUpAction(form.getValues());
      if (handleActionResult(result, { form, success: "Your account is ready. Let's set up your profile." })) {
        router.replace(role ? toRoute(`/onboarding?role=${role}`) : result.data.redirectTo);
        router.refresh();
      }
    });

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
      <TextField control={form.control} name="fullName" label="Full name" autoComplete="name" maxLength={120} autoFocus />
      <TextField control={form.control} name="email" type="email" label="Email" autoComplete="email" inputMode="email" />
      <div className="space-y-2">
        <TextField
          control={form.control}
          name="password"
          type="password"
          label="Password"
          autoComplete="new-password"
          maxLength={PASSWORD_MAX_LENGTH}
        />
        <PasswordStrengthMeter password={password ?? ""} context={[fullName ?? "", email ?? ""]} />
      </div>
      <TextField
        control={form.control}
        name="confirmPassword"
        type="password"
        label="Confirm password"
        autoComplete="new-password"
        maxLength={PASSWORD_MAX_LENGTH}
      />
      <TermsField control={form.control} />
      <FormRootError control={form.control} />
      <SubmitButton pending={isPending} pendingLabel="Creating your account" className="w-full">
        Create account
      </SubmitButton>
    </form>
  );
}
