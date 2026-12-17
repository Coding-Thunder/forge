"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { BanIcon, EyeIcon, GiftIcon, KeyRoundIcon, LogOutIcon, PauseCircleIcon, PlayCircleIcon, ShieldIcon, XCircleIcon } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { handleActionResult } from "@/components/forms/action-feedback";
import { SelectField, TextField, TextareaField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { ReasonDialog } from "@/components/admin/reason-dialog";
import { CopyButton } from "@/components/shared/copy-button";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ROLE_LABELS, ROLES, type AccountStatus, type Role } from "@/lib/domain/enums";
import { formatDateTime } from "@/lib/format";
import {
  ADMIN_REASON_MAX,
  ADMIN_REASON_MIN,
  adminReasonSchema,
  changeUserRoleSchema,
  userStatusActionSchema,
  type UserStatusAction,
} from "@/lib/validation/admin";
import { SUPPORT_REASON_MAX_LENGTH, SUPPORT_REASON_MIN_LENGTH, startSupportViewSchema } from "@/lib/validation/auth";
import {
  COMPLIMENTARY_MONTHS_MAX,
  COMPLIMENTARY_MONTHS_MIN,
  grantComplimentarySchema,
  revokeMembershipSchema,
} from "@/lib/validation/billing";
import { objectIdSchema } from "@/lib/validation/common";
import {
  changeUserRoleAction,
  changeUserStatusAction,
  createPasswordResetLinkAction,
  grantMembershipAction,
  revokeMembershipAction,
  signOutUserAction,
} from "@/server/actions/admin/users";
import { startSupportViewAction } from "@/server/actions/support-view";

/**
 * Account controls on /admin/users/[id] (F8). The server re-checks every
 * permission; these components only hide what the viewer cannot do.
 */

export interface AdminUserSubject {
  id: string;
  fullName: string;
  role: Role | null;
  status: AccountStatus;
  /** A seeded sample account (§17): only its status can change. */
  isDemo: boolean;
}

const signOutSchema = z.object({ userId: objectIdSchema, reason: adminReasonSchema });
const resetLinkSchema = z.object({ userId: objectIdSchema, reason: adminReasonSchema });

/** What each status change does to a real member, and to a sample account (hidden or shown, never emailed or signed out). */
const STATUS_CHANGE_COPY: Record<"real" | "sample", Record<UserStatusAction, string>> = {
  real: {
    REACTIVATE: "They can sign in again. Jobs paused or closed earlier stay that way until they reopen them.",
    SUSPEND: "They are signed out everywhere and cannot sign in. Their open jobs are paused. They get a notification with the reason.",
    BAN: "They are signed out everywhere and cannot sign in. Their jobs close, open proposals are withdrawn and invitations end. They get a notification with the reason.",
  },
  sample: {
    REACTIVATE: "The sample account appears in the marketplace again. Jobs paused or closed earlier stay that way.",
    SUSPEND: "The sample account disappears from the marketplace and its open jobs are paused.",
    BAN: "The sample account disappears from the marketplace. Its jobs close, open proposals are withdrawn and invitations end.",
  },
};

export function UserStatusActions({ user }: { user: AdminUserSubject }) {
  const canSuspend = user.status === "ACTIVE";
  const canBan = user.status === "ACTIVE" || user.status === "SUSPENDED" || user.status === "DEACTIVATED";
  const canReactivate = user.status === "SUSPENDED" || user.status === "BANNED";
  const copy = STATUS_CHANGE_COPY[user.isDemo ? "sample" : "real"];
  return (
    <div className="flex flex-wrap gap-2">
      {canReactivate ? (
        <ReasonDialog
          trigger={
            <Button variant="outline" size="sm">
              <PlayCircleIcon data-icon="inline-start" aria-hidden />
              Reactivate
            </Button>
          }
          title={`Reactivate ${user.fullName}?`}
          description={copy.REACTIVATE}
          confirmLabel="Reactivate account"
          minLength={ADMIN_REASON_MIN}
          maxLength={ADMIN_REASON_MAX}
          schema={userStatusActionSchema}
          buildInput={(reason) => ({ userId: user.id, action: "REACTIVATE" as const, reason })}
          action={changeUserStatusAction}
        />
      ) : null}
      {canSuspend ? (
        <ReasonDialog
          trigger={
            <Button variant="outline" size="sm">
              <PauseCircleIcon data-icon="inline-start" aria-hidden />
              Suspend
            </Button>
          }
          title={`Suspend ${user.fullName}?`}
          description={copy.SUSPEND}
          confirmLabel="Suspend account"
          destructive
          minLength={ADMIN_REASON_MIN}
          maxLength={ADMIN_REASON_MAX}
          schema={userStatusActionSchema}
          buildInput={(reason) => ({ userId: user.id, action: "SUSPEND" as const, reason })}
          action={changeUserStatusAction}
        />
      ) : null}
      {canBan ? (
        <ReasonDialog
          trigger={
            <Button variant="outline" size="sm" className="text-destructive">
              <BanIcon data-icon="inline-start" aria-hidden />
              Ban
            </Button>
          }
          title={`Ban ${user.fullName}?`}
          description={copy.BAN}
          confirmLabel="Ban account"
          destructive
          minLength={ADMIN_REASON_MIN}
          maxLength={ADMIN_REASON_MAX}
          schema={userStatusActionSchema}
          buildInput={(reason) => ({ userId: user.id, action: "BAN" as const, reason })}
          action={changeUserStatusAction}
        />
      ) : null}
      {user.isDemo ? null : (
        <ReasonDialog
          trigger={
            <Button variant="ghost" size="sm">
              <LogOutIcon data-icon="inline-start" aria-hidden />
              Sign out everywhere
            </Button>
          }
          title={`Sign ${user.fullName} out everywhere?`}
          description="Every session on every device ends. The account stays active and they can sign in again."
          confirmLabel="Sign out everywhere"
          minLength={ADMIN_REASON_MIN}
          maxLength={ADMIN_REASON_MAX}
          schema={signOutSchema}
          buildInput={(reason) => ({ userId: user.id, reason })}
          action={signOutUserAction}
        />
      )}
      {user.isDemo || user.status !== "ACTIVE" ? null : <PasswordResetLinkAction user={user} />}
    </div>
  );
}

/**
 * A one-time password reset link for the account's owner (§19): how
 * passwords are reset when FORGE sends no email. The link is shown once.
 */
function PasswordResetLinkAction({ user }: { user: AdminUserSubject }) {
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  return (
    <>
      <ReasonDialog
        trigger={
          <Button variant="ghost" size="sm">
            <KeyRoundIcon data-icon="inline-start" aria-hidden />
            Password reset link
          </Button>
        }
        title={`Create a password reset link for ${user.fullName}?`}
        description="Give the link only to the account's owner, after checking that the request came from the email address on the account. It works once and expires after an hour. Setting a new password signs them out everywhere."
        confirmLabel="Create link"
        reasonHint="For example: asked through the contact form, confirmed by phone."
        minLength={ADMIN_REASON_MIN}
        maxLength={ADMIN_REASON_MAX}
        schema={resetLinkSchema}
        buildInput={(reason) => ({ userId: user.id, reason })}
        action={createPasswordResetLinkAction}
        onSuccess={(data) => setLink(data)}
      />
      <Dialog open={link !== null} onOpenChange={(open) => (open ? undefined : setLink(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Password reset link for {user.fullName}</DialogTitle>
            <DialogDescription>
              Copy it now: it is not shown again. It works once and expires at {link ? formatDateTime(link.expiresAt) : ""}. FORGE does not
              send it; give it to the account&apos;s owner yourself.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
            <Input readOnly value={link?.url ?? ""} aria-label="Password reset link" onFocus={(event) => event.currentTarget.select()} />
            {link ? <CopyButton value={link.url} label="Copy link" showLabel variant="outline" /> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLink(null)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

type RoleFormInput = z.input<typeof changeUserRoleSchema>;
type RoleFormValues = z.output<typeof changeUserRoleSchema>;

export function ChangeRoleDialog({
  user,
  isLastSuperAdmin,
  hasMarketplaceActivity,
}: {
  user: AdminUserSubject;
  isLastSuperAdmin: boolean;
  hasMarketplaceActivity: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const form = useForm<RoleFormInput, unknown, RoleFormValues>({
    resolver: zodResolver(changeUserRoleSchema),
    defaultValues: { userId: user.id, role: user.role ?? "CLIENT", reason: "" },
  });
  const memberRole = user.role === "CLIENT" || user.role === "FREELANCER";
  const options = ROLES.map((role) => {
    const blockedByActivity = memberRole && hasMarketplaceActivity && role !== user.role;
    const blockedLastAdmin = isLastSuperAdmin && role !== "SUPER_ADMIN";
    return {
      value: role,
      label: ROLE_LABELS[role],
      disabled: blockedByActivity || blockedLastAdmin,
    };
  });

  const onValid = (values: RoleFormValues) =>
    startTransition(async () => {
      const result = await changeUserRoleAction(values);
      if (handleActionResult(result, { form })) {
        setOpen(false);
        form.reset({ userId: user.id, role: values.role, reason: "" });
      }
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <ShieldIcon data-icon="inline-start" aria-hidden />
          Change role
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change role</DialogTitle>
          <DialogDescription>
            {isLastSuperAdmin
              ? "This is the only active super admin. Make someone else a super admin before changing this role."
              : memberRole && hasMarketplaceActivity
                ? "This account has jobs, proposals or contracts, so it cannot switch between client and freelancer."
                : "The person gets a notification. Removing staff access signs them out everywhere."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
          <SelectField control={form.control} name="role" label="Role" options={options} />
          <TextareaField control={form.control} name="reason" label="Reason" rows={3} maxLength={ADMIN_REASON_MAX} />
          <FormRootError control={form.control} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isPending}>
              Cancel
            </Button>
            <SubmitButton pending={isPending} pendingLabel="Changing role">
              Change role
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type GrantFormInput = z.input<typeof grantComplimentarySchema>;
type GrantFormValues = z.output<typeof grantComplimentarySchema>;

export function GrantMembershipDialog({ user, hasRunningMembership }: { user: AdminUserSubject; hasRunningMembership: boolean }) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const form = useForm<GrantFormInput, unknown, GrantFormValues>({
    resolver: zodResolver(grantComplimentarySchema),
    defaultValues: { userId: user.id, months: "1", reason: "" },
  });
  const onValid = (values: GrantFormValues) =>
    startTransition(async () => {
      const result = await grantMembershipAction(values);
      if (handleActionResult(result, { form })) {
        setOpen(false);
        form.reset({ userId: user.id, months: "1", reason: "" });
      }
    });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <GiftIcon data-icon="inline-start" aria-hidden />
          Grant complimentary months
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Grant a complimentary membership</DialogTitle>
          <DialogDescription>
            {hasRunningMembership
              ? "The months are added after the current period ends. No payment is taken and it never counts as revenue."
              : "The membership starts now. No payment is taken and it never counts as revenue."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
          <TextField
            control={form.control}
            name="months"
            type="number"
            inputMode="numeric"
            label="Months"
            description={`From ${COMPLIMENTARY_MONTHS_MIN} to ${COMPLIMENTARY_MONTHS_MAX}.`}
          />
          <TextareaField control={form.control} name="reason" label="Reason" rows={3} maxLength={ADMIN_REASON_MAX} />
          <FormRootError control={form.control} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isPending}>
              Cancel
            </Button>
            <SubmitButton pending={isPending} pendingLabel="Granting">
              Grant membership
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RevokeMembershipDialog({ user }: { user: AdminUserSubject }) {
  return (
    <ReasonDialog
      trigger={
        <Button variant="outline" size="sm" className="text-destructive">
          <XCircleIcon data-icon="inline-start" aria-hidden />
          Revoke membership
        </Button>
      }
      title={`Revoke ${user.fullName}'s membership?`}
      description="Access ends now. Paid periods are not refunded by revoking; refund the payment separately on the payments page if needed."
      confirmLabel="Revoke membership"
      destructive
      minLength={ADMIN_REASON_MIN}
      maxLength={ADMIN_REASON_MAX}
      schema={revokeMembershipSchema}
      buildInput={(reason) => ({ userId: user.id, reason })}
      action={revokeMembershipAction}
    />
  );
}

export function StartSupportViewDialog({ user, canViewMessages }: { user: AdminUserSubject; canViewMessages: boolean }) {
  const router = useRouter();
  return (
    <ReasonDialog
      trigger={
        <Button variant="outline" size="sm">
          <EyeIcon data-icon="inline-start" aria-hidden />
          Start support view
        </Button>
      }
      title={`See FORGE as ${user.fullName}`}
      description={
        <span className="space-y-2">
          <span className="block">
            You see their pages read-only for up to 30 minutes. You cannot change anything while it runs, and the session is
            recorded in the audit log.
          </span>
          <span className="block">
            {canViewMessages
              ? "As a super admin you can also read their message content."
              : "Message content stays hidden: only super admins can read messages in a support view."}
          </span>
        </span>
      }
      confirmLabel="Start support view"
      reasonLabel="Why do you need to see their account?"
      placeholder="For example: they report the proposal form does not load."
      minLength={SUPPORT_REASON_MIN_LENGTH}
      maxLength={SUPPORT_REASON_MAX_LENGTH}
      schema={startSupportViewSchema}
      buildInput={(reason) => ({ userId: user.id, reason })}
      action={startSupportViewAction}
      onSuccess={(data) => router.push(data.redirectTo)}
    />
  );
}
