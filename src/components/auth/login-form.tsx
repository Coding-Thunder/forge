"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { handleActionResult } from "@/components/forms/action-feedback";
import { TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { toRoute } from "@/components/layout/nav";
import { signInSchema, type SignInInput } from "@/lib/validation/auth";
import { signInAction } from "@/server/actions/auth";

type SignInValues = z.output<typeof signInSchema>;

/** Email and password sign-in (A2's `signInAction`). Keeps `next` so people land where they were going. */
export function LoginForm({ next }: { next: string | null }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const form = useForm<SignInInput, unknown, SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: "", password: "", next },
  });

  const onValid = () =>
    startTransition(async () => {
      const result = await signInAction(form.getValues());
      if (handleActionResult(result, { form, success: false })) {
        router.replace(result.data.redirectTo);
        router.refresh();
      }
    });

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
      <TextField control={form.control} name="email" type="email" label="Email" autoComplete="email" inputMode="email" autoFocus />
      <div className="space-y-1.5">
        <TextField control={form.control} name="password" type="password" label="Password" autoComplete="current-password" />
        <p className="text-right type-caption">
          <Link href={toRoute("/forgot-password")} className="font-medium text-primary underline-offset-4 hover:underline">
            Forgot password?
          </Link>
        </p>
      </div>
      <FormRootError control={form.control} />
      <SubmitButton pending={isPending} pendingLabel="Signing in" className="w-full">
        Sign in
      </SubmitButton>
    </form>
  );
}
