import type { Metadata } from "next";
import Link from "next/link";
import { InfoIcon } from "lucide-react";
import { toRoute } from "@/components/layout/nav";
import { accountSettingsNav, AccountSettingsSections, SettingsNav } from "@/components/profile/account-sections";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/server/auth/viewer";
import { getNotificationPrefs, getProfileUser } from "@/server/services/profile/read";
import { listMyReports } from "@/server/services/reports/service";

export const metadata: Metadata = {
  title: "Settings",
  robots: { index: false, follow: false },
};

/** The most recent reports listed under "Your reports". */
const MY_REPORTS_SHOWN = 20;

/**
 * Freelancer account settings (§24 `/dashboard/settings`, F3): name,
 * username and photo, email status, password, email preferences, the
 * member's own reports and deactivation. Membership-exempt (§18). The profile itself is edited on
 * /dashboard/profile.
 */
export default async function FreelancerSettingsPage() {
  const viewer = await requireRole("FREELANCER", { membership: "exempt" });
  const [user, prefs, reports] = await Promise.all([
    getProfileUser(viewer),
    getNotificationPrefs(viewer),
    listMyReports(viewer, { page: 1, pageSize: MY_REPORTS_SHOWN }),
  ]);
  const editable = !viewer.isDemo;

  return (
    <>
      <PageHeader
        title="Settings"
        description="Your account details, sign-in and the emails you receive."
        actions={
          <Button asChild variant="outline">
            <Link href={toRoute("/dashboard/profile")}>Edit profile</Link>
          </Button>
        }
      />
      {viewer.isDemo ? (
        <Alert variant="info" className="mb-6">
          <InfoIcon aria-hidden />
          <AlertDescription>This is a sample account, so its settings can&apos;t be changed.</AlertDescription>
        </Alert>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-[12rem_minmax(0,1fr)]">
        <SettingsNav items={accountSettingsNav(editable)} className="xl:sticky xl:top-20 xl:self-start" />
        <div className="min-w-0 space-y-6">
          <AccountSettingsSections
            user={user}
            prefs={prefs}
            reports={reports}
            role="FREELANCER"
            editable={editable}
            readOnly={Boolean(viewer.supportView)}
            emailEnabled={viewer.emailVerificationAvailable}
          />
        </div>
      </div>
    </>
  );
}
