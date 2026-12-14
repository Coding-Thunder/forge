"use client";

import { useState, useTransition } from "react";
import { MailCheckIcon } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { handleActionResult } from "@/components/forms/action-feedback";
import { TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { emailSchema } from "@/lib/validation/common";
import { resendVerificationAction } from "@/server/actions/auth";

const resendFormSchema = z.object({ email: emailSchema });
type ResendFormInput = z.input<typeof resendFormSchema>;
type ResendFormValues = z.output<typeof resendFormSchema>;

/** Signed-out resend of the verification email. The answer never reveals whether the address has an account. */
export function ResendVerificationForm() {
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const form = useForm<ResendFormInput, unknown, ResendFormValues>({
    resolver: zodResolver(resendFormSchema),
    defaultValues: { email: "" },
  });

  const onValid = (values: ResendFormValues) =>
    startTransition(async () => {
      const result = await resendVerificationAction(values);
      if (handleActionResult(result, { form, success: false })) {
        setMessage(result.message ?? "If that account still needs verifying, we have sent a new verification link.");
      }
    });

  if (message) {
    return (
      <Alert variant="success">
        <MailCheckIcon aria-hidden />
        <AlertTitle>Check your inbox</AlertTitle>
        <AlertDescription>{message}</AlertDescription>
      </Alert>
    );
  }

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-3">
      <TextField
        control={form.control}
        name="email"
        type="email"
        label="Email"
        autoComplete="email"
        inputMode="email"
        description="The address you signed up with."
      />
      <FormRootError control={form.control} />
      <SubmitButton pending={isPending} pendingLabel="Sending" variant="outline" className="w-full">
        Send a new link
      </SubmitButton>
    </form>
  );
}
