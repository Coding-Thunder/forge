import type * as React from "react";
import { FlagIcon } from "lucide-react";
import { AccountForm, DeactivateAccount, NotificationPrefsForm, PasswordForm } from "@/components/profile/account-settings";
import { EmailCard } from "@/components/profile/email-card";
import { PictureUploader } from "@/components/profile/picture-uploader";
import { EmptyState } from "@/components/shared/empty-state";
import { Section } from "@/components/shared/section";
import { StatusBadge } from "@/components/shared/status-badge";
import { UserAvatar } from "@/components/shared/user-avatar";
import { REPORT_REASON_LABELS, REPORT_TARGET_TYPE_LABELS, type ReportStatus } from "@/lib/domain/enums";
import { formatDate, formatNumber } from "@/lib/format";
import type { Paginated } from "@/lib/pagination";
import { cn } from "@/lib/utils";
import type { NotificationPrefsDTO, ProfileUserDTO } from "@/server/services/profile/types";
import type { MyReportDTO } from "@/server/services/reports/types";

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
  { id: "reports", title: "Your reports" },
  { id: "deactivate", title: "Deactivate" },
];

const READ_ONLY_BLOCKS = new Set(["account", "email", "reports"]);

/** The blocks `AccountSettingsSections` renders: sample accounts get only the read-only ones. */
export function accountSettingsNav(editable: boolean): SettingsNavItem[] {
  return editable ? ACCOUNT_SETTINGS_NAV : ACCOUNT_SETTINGS_NAV.filter((item) => READ_ONLY_BLOCKS.has(item.id));
}

/** How a report's status reads to the member who sent it. */
const MY_REPORT_STATUS: Record<ReportStatus, string> = {
  OPEN: "Being reviewed",
  ACTIONED: "Action taken",
  DISMISSED: "No action taken",
};

/** The reports the member sent (`listMyReports`): what, why, status and dates. Nobody's identity is shown. */
export function MyReportsList({ reports }: { reports: Paginated<MyReportDTO> }) {
  if (reports.items.length === 0) {
    return (
      <EmptyState
        icon={FlagIcon}
        size="compact"
        title="You haven't reported anything"
        description="If a job, profile, proposal, message or review breaks the rules, use its Report option. You can follow what happens to your report here."
      />
    );
  }
  return (
    <div className="space-y-3">
      <ul className="divide-y rounded-lg border">
        {reports.items.map((report) => (
          <li key={report.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5 px-3 py-2.5">
            <div className="min-w-0 space-y-0.5">
              <p className="font-medium text-foreground">{`${REPORT_TARGET_TYPE_LABELS[report.targetType]}: ${REPORT_REASON_LABELS[report.reason]}`}</p>
              <p className="type-caption text-muted-foreground">
                Sent {formatDate(report.createdAt)}
                {report.handledAt ? ` · reviewed ${formatDate(report.handledAt)}` : ""}
              </p>
            </div>
            <StatusBadge kind="report" status={report.status} label={MY_REPORT_STATUS[report.status]} />
          </li>
        ))}
      </ul>
      {reports.total > reports.items.length ? (
        <p className="type-caption text-muted-foreground">
          Showing your {formatNumber(reports.items.length)} most recent of {formatNumber(reports.total)} reports.
        </p>
      ) : null}
    </div>
  );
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
  reports,
  role,
  editable,
  readOnly,
  emailEnabled,
}: {
  user: ProfileUserDTO;
  prefs: NotificationPrefsDTO;
  /** The member's own reports, newest first (`listMyReports`). */
  reports: Paginated<MyReportDTO>;
  role: "FREELANCER" | "CLIENT";
  /** False for sample accounts. */
  editable: boolean;
  /** True in support view. */
  readOnly: boolean;
  /** False when FORGE sends no email (EMAIL_TRANSPORT=none, §19): no verification and no email preferences. */
  emailEnabled: boolean;
}) {
  const photoInputId = "account-photo-upload";
  const reportsSection = (
    <SettingsSection
      id="reports"
      title="Your reports"
      description="What you reported to the FORGE team and where each report stands. The member you report is not notified."
    >
      <MyReportsList reports={reports} />
    </SettingsSection>
  );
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

      <SettingsSection
        id="email"
        title="Email"
        description={
          emailEnabled
            ? "Where we send verification links, receipts, reminders and notifications."
            : "The address you sign in with. FORGE doesn't send email yet."
        }
      >
        <EmailCard email={user.email} verified={user.emailVerified} verificationAvailable={emailEnabled} readOnly={readOnly || !editable} />
      </SettingsSection>

      {editable ? (
        <>
          <SettingsSection id="password" title="Password" description="Use at least 10 characters. A longer passphrase is easier to remember and harder to guess.">
            <PasswordForm />
          </SettingsSection>

          <SettingsSection
            id="notifications"
            title="Email preferences"
            description={
              emailEnabled
                ? "Choose which activity emails you receive. Your notifications inside FORGE are not affected."
                : "FORGE doesn't send email yet."
            }
          >
            {emailEnabled ? (
              <NotificationPrefsForm prefs={prefs} />
            ) : (
              <p className="text-sm text-muted-foreground">
                Every notification appears in FORGE under the bell icon. These settings come back when FORGE starts sending email.
              </p>
            )}
          </SettingsSection>

          {reportsSection}

          <SettingsSection id="deactivate" title="Deactivate account" description="Close your listings and stop using FORGE.">
            <DeactivateAccount username={user.username} role={role} />
          </SettingsSection>
        </>
      ) : (
        <>
          {reportsSection}
          <p className="text-sm text-muted-foreground">
            Sample accounts can&apos;t change their password, email preferences or account status. Sign out and create your own account
            to use these settings.
          </p>
        </>
      )}
    </>
  );
}
