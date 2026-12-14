"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { MailCheckIcon } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { handleActionResult } from "@/components/forms/action-feedback";
import { TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { toRoute } from "@/components/layout/nav";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { forgotPasswordSchema, type ForgotPasswordInput } from "@/lib/validation/auth";
import { requestPasswordResetAction } from "@/server/actions/auth";

type ForgotPasswordValues = z.output<typeof forgotPasswordSchema>;

/** The confirmation is the same whether or not an account exists, so addresses cannot be probed. */
const CONFIRMATION = "If an account exists for that email, we have sent a link to reset the password. It expires in 1 hour.";

export function ForgotPasswordForm() {
  const [isPending, startTransition] = useTransition();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useForm<ForgotPasswordInput, unknown, ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  const onValid = (values: ForgotPasswordValues) =>
    startTransition(async () => {
      const result = await requestPasswordResetAction(values);
      if (handleActionResult(result, { form, success: false })) setSentTo(values.email);
    });

  if (sentTo) {
    return (
      <div className="space-y-4">
        <Alert variant="success">
          <MailCheckIcon aria-hidden />
          <AlertTitle>Check your inbox</AlertTitle>
          <AlertDescription>{CONFIRMATION}</AlertDescription>
        </Alert>
        <p className="type-caption text-muted-foreground">
          Nothing after a few minutes? Check your spam folder, or make sure you typed {sentTo} correctly.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button asChild className="sm:flex-1">
            <Link href={toRoute("/login")}>Back to sign in</Link>
          </Button>
          <Button
            type="button"
            variant="outline"
            className="sm:flex-1"
            onClick={() => {
              form.reset({ email: sentTo });
              setSentTo(null);
            }}
          >
            Use another email
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
      <TextField control={form.control} name="email" type="email" label="Email" autoComplete="email" inputMode="email" autoFocus />
      <FormRootError control={form.control} />
      <SubmitButton pending={isPending} pendingLabel="Sending link" className="w-full">
        Send reset link
      </SubmitButton>
    </form>
  );
}
