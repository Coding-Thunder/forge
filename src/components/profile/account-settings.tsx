"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { PasswordStrengthMeter } from "@/components/auth/password-strength-meter";
import { handleActionResult } from "@/components/forms/action-feedback";
import { SwitchField, TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { useViewer } from "@/components/layout/viewer-provider";
import { UsernameField } from "@/components/profile/username-field";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { LIMITS } from "@/lib/domain/limits";
import { notificationPrefsSchema, updateAccountSchema, type NotificationPrefsInput, type UpdateAccountInput } from "@/lib/validation/account";
import { changePasswordSchema, PASSWORD_MAX_LENGTH, type ChangePasswordInput } from "@/lib/validation/auth";
import { deactivateAccountAction, updateAccountAction, updateNotificationPrefsAction } from "@/server/actions/account";
import { changePasswordAction } from "@/server/actions/auth";
import type { NotificationPrefsDTO } from "@/server/services/profile/types";

/** Account settings forms shared by /dashboard/settings and /client/settings. */

export function AccountForm({ fullName, username }: { fullName: string; username: string | null }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const form = useForm<UpdateAccountInput, unknown, z.output<typeof updateAccountSchema>>({
    resolver: zodResolver(updateAccountSchema),
    defaultValues: { fullName, username: username ?? "" },
  });
  const onValid = (values: z.output<typeof updateAccountSchema>) =>
    startTransition(async () => {
      const result = await updateAccountAction(values);
      if (handleActionResult(result, { form })) {
        form.reset(result.data);
        router.refresh();
      }
    });
  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField control={form.control} name="fullName" label="Full name" autoComplete="name" maxLength={LIMITS.personName.max} />
        <UsernameField control={form.control} name="username" />
      </div>
      <FormRootError control={form.control} />
      <div className="flex justify-end">
        <SubmitButton pending={isPending} pendingLabel="Saving" disabled={!form.formState.isDirty}>
          Save account details
        </SubmitButton>
      </div>
    </form>
  );
}

export function PasswordForm() {
  const [isPending, startTransition] = useTransition();
  const form = useForm<ChangePasswordInput, unknown, z.output<typeof changePasswordSchema>>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });
  const newPassword = useWatch({ control: form.control, name: "newPassword" });
  const onValid = (values: z.output<typeof changePasswordSchema>) =>
    startTransition(async () => {
      const result = await changePasswordAction(values);
      if (handleActionResult(result, { form })) form.reset();
    });
  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
      <TextField
        control={form.control}
        name="currentPassword"
        type="password"
        label="Current password"
        autoComplete="current-password"
        maxLength={PASSWORD_MAX_LENGTH}
        className="sm:max-w-sm"
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <TextField
            control={form.control}
            name="newPassword"
            type="password"
            label="New password"
            autoComplete="new-password"
            maxLength={PASSWORD_MAX_LENGTH}
          />
          <PasswordStrengthMeter password={newPassword ?? ""} />
        </div>
        <TextField
          control={form.control}
          name="confirmPassword"
          type="password"
          label="Confirm new password"
          autoComplete="new-password"
          maxLength={PASSWORD_MAX_LENGTH}
        />
      </div>
      <p className="type-caption text-muted-foreground">Changing your password signs you out on every other device.</p>
      <FormRootError control={form.control} />
      <div className="flex justify-end">
        <SubmitButton pending={isPending} pendingLabel="Changing password">
          Change password
        </SubmitButton>
      </div>
    </form>
  );
}

const PREFERENCES: { name: keyof NotificationPrefsDTO; label: string; description: string }[] = [
  { name: "emailMessages", label: "New messages", description: "An email when someone sends you a message." },
  { name: "emailProposals", label: "Proposals and invitations", description: "Emails about proposals, invitations and their replies." },
  { name: "emailContracts", label: "Contracts and milestones", description: "Emails about contract offers, milestones and reviews." },
  { name: "emailMarketing", label: "Product news", description: "Occasional emails about new FORGE features." },
];

export function NotificationPrefsForm({ prefs }: { prefs: NotificationPrefsDTO }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const form = useForm<NotificationPrefsInput, unknown, z.output<typeof notificationPrefsSchema>>({
    resolver: zodResolver(notificationPrefsSchema),
    defaultValues: prefs,
  });
  const onValid = (values: z.output<typeof notificationPrefsSchema>) =>
    startTransition(async () => {
      const result = await updateNotificationPrefsAction(values);
      if (handleActionResult(result, { form })) {
        form.reset(result.data);
        router.refresh();
      }
    });
  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-3">
      {PREFERENCES.map((preference) => (
        <SwitchField key={preference.name} control={form.control} name={preference.name} label={preference.label} description={preference.description} />
      ))}
      <p className="type-caption text-muted-foreground">
        Account, security and billing emails (verification, password changes, receipts and membership reminders) are always sent.
      </p>
      <FormRootError control={form.control} />
      <div className="flex justify-end">
        <SubmitButton pending={isPending} pendingLabel="Saving" disabled={!form.formState.isDirty}>
          Save email preferences
        </SubmitButton>
      </div>
    </form>
  );
}

/** Deactivation: typed username to confirm; refused by the server while contracts are open. */
export function DeactivateAccount({ username, role }: { username: string | null; role: "FREELANCER" | "CLIENT" }) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [error, setError] = useState<string | null>(null);
  const confirmText = username ?? "";
  return (
    <div className="space-y-3">
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        {role === "CLIENT" ? (
          <li>Your open, paused and draft jobs are closed, and pending invitations expire.</li>
        ) : (
          <li>Your open proposals are withdrawn and pending invitations are declined.</li>
        )}
        <li>You are signed out everywhere and can&apos;t sign in again until support reactivates the account.</li>
        <li>You can&apos;t deactivate while a contract is pending, active or in dispute.</li>
      </ul>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <ConfirmDialog
        trigger={
          <Button type="button" variant="destructive" disabled={readOnly || !username}>
            Deactivate account
          </Button>
        }
        title="Deactivate your account?"
        description="This closes your listings and signs you out on every device. To use FORGE again you will need to contact support."
        confirmLabel="Deactivate account"
        destructive
        confirmText={confirmText}
        onConfirm={async () => {
          setError(null);
          const result = await deactivateAccountAction({ confirmUsername: confirmText });
          if (!handleActionResult(result)) {
            if (!result.ok) setError(result.error.message);
            return false;
          }
          router.replace(result.data.redirectTo);
          router.refresh();
          return true;
        }}
      />
    </div>
  );
}
