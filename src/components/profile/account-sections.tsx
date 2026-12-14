import type * as React from "react";
import { AccountForm, DeactivateAccount, NotificationPrefsForm, PasswordForm } from "@/components/profile/account-settings";
import { EmailCard } from "@/components/profile/email-card";
import { PictureUploader } from "@/components/profile/picture-uploader";
import { Section } from "@/components/shared/section";
import { UserAvatar } from "@/components/shared/user-avatar";
import { cn } from "@/lib/utils";
import type { NotificationPrefsDTO, ProfileUserDTO } from "@/server/services/profile/types";

/** A settings block with an anchor (`/…/settings#email` and the checklist links point at these ids). */
export function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <Section id={id} title={title} description={description} variant="card" className="scroll-mt-20">
      {children}
    </Section>
  );
}

export interface SettingsNavItem {
  id: string;
  title: string;
}

const ACCOUNT_SETTINGS_NAV: SettingsNavItem[] = [
  { id: "account", title: "Account" },
  { id: "email", title: "Email" },
  { id: "password", title: "Password" },
  { id: "notifications", title: "Email preferences" },
  { id: "deactivate", title: "Deactivate" },
];

/** The blocks `AccountSettingsSections` renders: sample accounts get only the read-only ones. */
export function accountSettingsNav(editable: boolean): SettingsNavItem[] {
  return editable ? ACCOUNT_SETTINGS_NAV : ACCOUNT_SETTINGS_NAV.filter((item) => item.id === "account" || item.id === "email");
}

/** Same-page links to the settings blocks: a scrolling row on small screens, a list beside the content on large ones. */
export function SettingsNav({ items, className }: { items: SettingsNavItem[]; className?: string }) {
  return (
    <nav aria-label="Settings sections" className={cn("min-w-0", className)}>
      <p className="type-label mb-2 hidden text-foreground xl:block">On this page</p>
      <ul className="flex gap-1 overflow-x-auto pb-1 xl:flex-col xl:overflow-visible xl:pb-0">
        {items.map((item) => (
          <li key={item.id} className="shrink-0">
            <a
              href={`#${item.id}`}
              className="block rounded-md px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {item.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * The account blocks shared by /dashboard/settings and /client/settings:
 * name, username and photo; the sign-in email; password; email preferences;
 * deactivation. Sample (demo) accounts see their details read-only, because
 * the server refuses changes to them. Support view keeps the forms visible but
 * every control is disabled by the viewer's read-only flag.
 */
export function AccountSettingsSections({
  user,
  prefs,
  role,
  editable,
  readOnly,
}: {
  user: ProfileUserDTO;
  prefs: NotificationPrefsDTO;
  role: "FREELANCER" | "CLIENT";
  /** False for sample accounts. */
  editable: boolean;
  /** True in support view. */
  readOnly: boolean;
}) {
  const photoInputId = "account-photo-upload";
  return (
    <>
      <SettingsSection id="account" title="Account" description="Your name and username appear on your profile, proposals, jobs and messages.">
        {editable ? (
          <div className="space-y-6">
            <AccountForm fullName={user.fullName} username={user.username} />
            <div className="space-y-3 border-t pt-4">
              <div className="space-y-0.5">
                <label htmlFor={photoInputId} className="type-label block text-foreground">
                  Profile photo
                </label>
                <p className="type-caption text-muted-foreground">A clear photo of you. A new upload replaces the current one right away.</p>
              </div>
              <PictureUploader kind="avatar" name={user.fullName} seed={user.id} currentUrl={user.avatarUrl} id={photoInputId} />
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <UserAvatar name={user.fullName} seed={user.id} src={user.avatarUrl} size="xl" />
            <dl className="min-w-0 space-y-1 text-sm">
              <div>
                <dt className="sr-only">Full name</dt>
                <dd className="font-medium break-words text-foreground">{user.fullName}</dd>
              </div>
              {user.username ? (
                <div>
                  <dt className="sr-only">Username</dt>
                  <dd className="text-muted-foreground">@{user.username}</dd>
                </div>
              ) : null}
            </dl>
          </div>
        )}
      </SettingsSection>

      <SettingsSection id="email" title="Email" description="Where we send verification links, receipts, reminders and notifications.">
        <EmailCard email={user.email} verified={user.emailVerified} readOnly={readOnly || !editable} />
      </SettingsSection>

      {editable ? (
        <>
          <SettingsSection id="password" title="Password" description="Use at least 10 characters. A longer passphrase is easier to remember and harder to guess.">
            <PasswordForm />
          </SettingsSection>

          <SettingsSection id="notifications" title="Email preferences" description="Choose which activity emails you receive. Your notifications inside FORGE are not affected.">
            <NotificationPrefsForm prefs={prefs} />
          </SettingsSection>

          <SettingsSection id="deactivate" title="Deactivate account" description="Close your listings and stop using FORGE.">
            <DeactivateAccount username={user.username} role={role} />
          </SettingsSection>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Sample accounts can&apos;t change their password, email preferences or account status. Sign out and create your own account to
          use these settings.
        </p>
      )}
    </>
  );
}
