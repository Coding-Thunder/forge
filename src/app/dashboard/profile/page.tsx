import type { Metadata } from "next";
import Link from "next/link";
import type * as React from "react";
import { ExternalLinkIcon, InfoIcon } from "lucide-react";
import { membershipHref, toRoute } from "@/components/layout/nav";
import { CompletionChecklist } from "@/components/profile/completion-checklist";
import {
  AboutSectionForm,
  CertificationsSectionForm,
  EducationSectionForm,
  ExperienceSectionForm,
  LanguagesSectionForm,
  LinksSectionForm,
  SkillsSectionForm,
  VisibilitySectionForm,
} from "@/components/profile/freelancer-profile-sections";
import { PictureUploader } from "@/components/profile/picture-uploader";
import { FreelancerProfilePreview } from "@/components/profile/profile-previews";
import { PageHeader } from "@/components/shared/page-header";
import { Section } from "@/components/shared/section";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requireRole } from "@/server/auth/viewer";
import { listOwnPortfolio } from "@/server/services/portfolio/service";
import { getProfileChecklist } from "@/server/services/profile/completion";
import { getFreelancerProfile, getProfileUser, getTaxonomyOptions } from "@/server/services/profile/read";
import { isPaymentsConfigured } from "@/lib/env";

export const metadata: Metadata = {
  title: "Your profile",
  robots: { index: false, follow: false },
};

function EditSection({ id, title, description, children }: { id: string; title: string; description: string; children: React.ReactNode }) {
  return (
    <Section id={id} title={title} description={description} variant="card" className="scroll-mt-20">
      {children}
    </Section>
  );
}

/**
 * The freelancer's own profile editor (§24 `/dashboard/profile`, F3): every
 * field in sections, the photo, a preview of what members see and the
 * completion checklist. Membership-exempt (§18).
 */
export default async function FreelancerProfilePage() {
  const viewer = await requireRole("FREELANCER", { membership: "exempt" });
  const [user, profile, portfolio, checklist] = await Promise.all([
    getProfileUser(viewer),
    getFreelancerProfile(viewer.id),
    listOwnPortfolio(viewer),
    getProfileChecklist(viewer.id),
  ]);
  const taxonomy = await getTaxonomyOptions({
    categories: profile.primaryCategory ? [profile.primaryCategory] : [],
    skills: profile.skills,
  });
  const editable = !viewer.isDemo;
  const publicLink =
    viewer.membership.hasAccess && user.username ? (
      <Button asChild variant="outline">
        <Link href={toRoute(`/freelancers/${user.username}`)}>
          View public profile
          <ExternalLinkIcon data-icon="inline-end" aria-hidden />
        </Link>
      </Button>
    ) : null;

  return (
    <>
      <PageHeader
        title="Your profile"
        description="What clients see when they find you in search, open your proposals or invite you to a job."
        actions={publicLink}
      />
      {viewer.isDemo ? (
        <Alert variant="info" className="mb-6">
          <InfoIcon aria-hidden />
          <AlertDescription>This is a sample account in FORGE&apos;s simulated marketplace, so its profile can&apos;t be changed.</AlertDescription>
        </Alert>
      ) : !viewer.membership.hasAccess ? (
        <Alert variant="info" className="mb-6">
          <InfoIcon aria-hidden />
          <AlertDescription>
            <p>
              Your profile isn&apos;t listed in the freelancer directory, search or featured freelancers while you don&apos;t have an
              active membership.{" "}
              {profile.visibility === "PRIVATE"
                ? "It is also set to private, so members can't open it, even with a direct link."
                : "Members with a direct link to it can still open it."}{" "}
              <Link href={membershipHref("/dashboard/profile")} className="font-medium underline underline-offset-2">
                {isPaymentsConfigured() ? "Become a member" : "About membership"}
              </Link>
            </p>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <Tabs defaultValue={editable ? "edit" : "preview"} className="min-w-0">
          <TabsList>
            {editable ? <TabsTrigger value="edit">Edit profile</TabsTrigger> : null}
            <TabsTrigger value="preview">Preview</TabsTrigger>
          </TabsList>
          {editable ? (
            <TabsContent value="edit" className="mt-4 space-y-6">
              <EditSection id="photo" title="Profile photo" description="A clear photo of you. It appears next to your name everywhere.">
                <PictureUploader kind="avatar" name={user.fullName} seed={user.id} currentUrl={user.avatarUrl} />
              </EditSection>
              <EditSection id="about" title="About" description="Your headline, bio and location.">
                <AboutSectionForm profile={profile} />
              </EditSection>
              <EditSection id="skills" title="Skills and rate" description="Your main category, skills, hourly rate and availability.">
                <SkillsSectionForm profile={profile} taxonomy={taxonomy} />
              </EditSection>
              <EditSection id="experience" title="Experience" description="Your level and years of experience.">
                <ExperienceSectionForm profile={profile} />
              </EditSection>
              <EditSection id="education" title="Education" description="Schools, universities and courses.">
                <EducationSectionForm profile={profile} />
              </EditSection>
              <EditSection id="certifications" title="Certifications" description="Certificates with the issuer and year.">
                <CertificationsSectionForm profile={profile} />
              </EditSection>
              <EditSection id="languages" title="Languages" description="The languages you work in.">
                <LanguagesSectionForm profile={profile} />
              </EditSection>
              <EditSection id="links" title="Links" description="Your website, portfolio, GitHub and LinkedIn.">
                <LinksSectionForm profile={profile} />
              </EditSection>
              <EditSection id="visibility" title="Visibility" description="Choose whether members can find and open your profile, and whether it can appear on the home page.">
                <VisibilitySectionForm profile={profile} />
              </EditSection>
            </TabsContent>
          ) : null}
          <TabsContent value="preview" className="mt-4 space-y-3">
            <p className="text-sm text-muted-foreground">
              This is how members see your profile. {portfolio.total > 0 ? "" : "Add portfolio projects to show your work here."}
            </p>
            <FreelancerProfilePreview user={user} profile={profile} projects={portfolio.items} />
          </TabsContent>
        </Tabs>
        <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          {/* A sample account's profile can't be changed (§17), so it gets no checklist of things to add. */}
          {editable ? <CompletionChecklist percent={checklist.percent} items={checklist.items} /> : null}
          <div className="rounded-lg border bg-card p-4 text-sm">
            <p className="type-label">Portfolio</p>
            <p className="mt-1 text-muted-foreground">
              {portfolio.total > 0 ? `${portfolio.total} of ${portfolio.limit} projects.` : "No projects yet."}
            </p>
            <Button asChild variant="link" className="mt-1 h-auto px-0">
              <Link href={toRoute("/dashboard/portfolio")}>Manage portfolio</Link>
            </Button>
          </div>
        </aside>
      </div>
    </>
  );
}
