import type { Metadata } from "next";
import { InfoIcon } from "lucide-react";
import {
  accountSettingsNav,
  AccountSettingsSections,
  SettingsNav,
  SettingsSection,
  type SettingsNavItem,
} from "@/components/profile/account-sections";
import { CompanyProfileForm } from "@/components/profile/company-profile-form";
import { CompletionChecklist } from "@/components/profile/completion-checklist";
import { HiringPreferencesForm } from "@/components/profile/hiring-preferences-form";
import { PictureUploader } from "@/components/profile/picture-uploader";
import { CompanyPreview } from "@/components/profile/profile-previews";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { requireRole } from "@/server/auth/viewer";
import { getProfileChecklist } from "@/server/services/profile/completion";
import { getClientProfile, getNotificationPrefs, getProfileUser, getTaxonomyOptions } from "@/server/services/profile/read";
import { listMyReports } from "@/server/services/reports/service";

export const metadata: Metadata = {
  title: "Company profile and settings",
  robots: { index: false, follow: false },
};

const COMPANY_NAV: SettingsNavItem[] = [
  { id: "company", title: "Company" },
  { id: "logo", title: "Logo" },
  { id: "hiring-preferences", title: "Hiring preferences" },
  { id: "preview", title: "Preview" },
];

/** The most recent reports listed under "Your reports". */
const MY_REPORTS_SHOWN = 20;

/**
 * Client company profile and account settings (§24 `/client/settings`, F3):
 * every company field, the logo, hiring preferences and a preview of the
 * company profile, then the account blocks shared with the freelancer area.
 * Membership-exempt (§18).
 */
export default async function ClientSettingsPage() {
  const viewer = await requireRole("CLIENT", { membership: "exempt" });
  const [user, prefs, profile, checklist, reports] = await Promise.all([
    getProfileUser(viewer),
    getNotificationPrefs(viewer),
    getClientProfile(viewer.id),
    getProfileChecklist(viewer.id),
    listMyReports(viewer, { page: 1, pageSize: MY_REPORTS_SHOWN }),
  ]);
  const editable = !viewer.isDemo;
  const taxonomy = editable ? await getTaxonomyOptions({ categories: profile.hiringPreferences.categories }) : null;
  const nav = [...(editable ? COMPANY_NAV : COMPANY_NAV.filter((item) => item.id === "preview")), ...accountSettingsNav(editable)];
  const logoInputId = "company-logo-upload";
  const companyName = profile.companyName || user.fullName;

  return (
    <>
      <PageHeader
        title="Company profile and settings"
        description="Your company details, logo and hiring preferences, and your account settings."
      />
      {viewer.isDemo ? (
        <Alert variant="info" className="mb-6">
          <InfoIcon aria-hidden />
          <AlertDescription>
            This is a sample account, so its company profile and settings can&apos;t be changed.
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <aside className="min-w-0 space-y-4 xl:sticky xl:top-20 xl:order-last xl:self-start">
          {editable ? (
            <CompletionChecklist
              percent={checklist.percent}
              items={checklist.items}
              description="A complete company profile helps freelancers decide whether to send a proposal."
            />
          ) : null}
          <SettingsNav items={nav} />
        </aside>
        <div className="min-w-0 space-y-6">
          {editable && taxonomy ? (
            <>
              <SettingsSection id="company" title="Company" description="Your company name, size, industry, website, description and location.">
                <CompanyProfileForm profile={profile} mode="settings" />
              </SettingsSection>

              <SettingsSection id="logo" title="Logo" description="Shown beside your company name on your job posts.">
                <div className="space-y-3">
                  <label htmlFor={logoInputId} className="type-label block text-foreground">
                    Company logo
                  </label>
                  <PictureUploader kind="logo" name={companyName} seed={`${user.id}-logo`} currentUrl={profile.logoUrl} id={logoInputId} />
                </div>
              </SettingsSection>

              <SettingsSection
                id="hiring-preferences"
                title="Hiring preferences"
                description="The categories, budget and experience you usually hire for."
              >
                <HiringPreferencesForm profile={profile} categories={taxonomy.categories} mode="settings" />
              </SettingsSection>
            </>
          ) : null}

          <SettingsSection id="preview" title="Preview" description="A summary of the company details you have added.">
            <CompanyPreview user={user} profile={profile} />
          </SettingsSection>

          <AccountSettingsSections
            user={user}
            prefs={prefs}
            reports={reports}
            role="CLIENT"
            editable={editable}
            readOnly={Boolean(viewer.supportView)}
            emailEnabled={viewer.emailVerificationAvailable}
          />
        </div>
      </div>
    </>
  );
}
