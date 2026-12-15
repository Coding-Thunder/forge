import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLinkIcon, EyeOffIcon, ImagesIcon, InfoIcon, MapPinIcon, PencilIcon } from "lucide-react";
import { InviteToJobButton } from "@/components/jobs/invite-to-job-button";
import { toRoute } from "@/components/layout/nav";
import { jobsCompletedLabel, lastActiveLabel, locationLabel } from "@/components/marketplace/labels";
import { PortfolioGrid } from "@/components/marketplace/portfolio-grid";
import { RatingSummary } from "@/components/marketplace/rating-summary";
import { ReviewList } from "@/components/marketplace/review-list";
import {
  SAMPLE_ACCOUNT_PROFILE_NOTE,
  SAMPLE_PROFILE,
  SAMPLE_PROFILE_NO_REVIEWS,
  SAMPLE_PROFILE_NOTE,
} from "@/components/marketplace/sample-copy";
import { SkillList } from "@/components/marketplace/skill-list";
import { MessageButton } from "@/components/messages/message-button";
import { ReportButton } from "@/components/reports/report-button";
import { Container } from "@/components/shared/container";
import { CopyButton } from "@/components/shared/copy-button";
import { EmptyState } from "@/components/shared/empty-state";
import { KeyValueList } from "@/components/shared/key-value-list";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { RichTextDisplay } from "@/components/shared/rich-text-display";
import { SampleBadge } from "@/components/shared/sample-badge";
import { Section } from "@/components/shared/section";
import { StatusBadge } from "@/components/shared/status-badge";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EXPERIENCE_LEVEL_LABELS, LANGUAGE_PROFICIENCY_LABELS } from "@/lib/domain/enums";
import { absoluteUrl } from "@/lib/env";
import { formatMonthYear, pluralize } from "@/lib/format";
import { searchParamInt } from "@/lib/validation/common";
import { can } from "@/server/auth/rbac";
import { getViewer, requireViewer } from "@/server/auth/viewer";
import {
  getPublicFreelancerProfile,
  getPublicFreelancerSummary,
  type PublicFreelancerProfileDTO,
} from "@/server/services/profile/public";

const NO_INDEX = { index: false, follow: false } as const;
const REVIEWS_PARAM = "reviews";

/** Member-only page: titles come from the profile for members' tabs, never indexed (§24). */
export async function generateMetadata({ params }: PageProps<"/freelancers/[username]">): Promise<Metadata> {
  const { username } = await params;
  const viewer = await getViewer();
  if (!viewer?.membership.hasAccess) return { title: "Freelancer", robots: NO_INDEX };
  const summary = await getPublicFreelancerSummary(username, viewer);
  if (!summary) return { title: "Profile not found", robots: NO_INDEX };
  return { title: summary.fullName, description: summary.headline || `${summary.fullName} on FORGE`, robots: NO_INDEX };
}

const RESTRICTION_NOTICES: Record<NonNullable<PublicFreelancerProfileDTO["restriction"]>, { title: string; owner: string; admin: string }> = {
  PRIVATE: {
    title: "Private profile",
    owner: "Your profile is private, so other members can't see it or find you in the directory. Change this in your profile settings.",
    admin: "This profile is private. Members can't see it; you see it as an admin.",
  },
  INACTIVE: {
    title: "Account not active",
    owner: "Your account is not active, so other members can't see your profile.",
    admin: "This account is suspended, banned, deactivated or deleted. Members can't see the profile; you see it as an admin.",
  },
  DEMO_HIDDEN: {
    title: "Sample profile hidden",
    owner: "Sample profiles are hidden from members at the moment.",
    admin: "Sample profiles are hidden from members while “Show demo data” is off in the settings; you see it as an admin.",
  },
};

/**
 * Public freelancer profile (§24 `/freelancers/[username]`): about, skills,
 * portfolio, reviews and contact actions. A sample profile is labelled
 * "Sample profile" in the header and leaves out what the seed invented about
 * a person who does not exist: when they joined, when they were last active
 * (null from the service) and their education and certifications (§17).
 */
export default async function FreelancerProfilePage({ params, searchParams }: PageProps<"/freelancers/[username]">) {
  const viewer = await requireViewer();
  const [{ username }, query] = await Promise.all([params, searchParams]);
  const reviewsPage = searchParamInt(query[REVIEWS_PARAM], { min: 1, max: 10_000 }) ?? 1;
  const data = await getPublicFreelancerProfile(username, viewer, { reviewsPage });
  if (!data) notFound();

  const { user, profile, portfolio, reviews, stats } = data;
  const readOnly = Boolean(viewer.supportView);
  const sameRealm = data.isDemo === viewer.isDemo;
  const canContact = !data.isOwner && !readOnly && sameRealm && data.restriction === null;
  const canMessage = canContact && can(viewer.role, "message.use");
  const canReport = canContact && can(viewer.role, "report.create");
  const location = locationLabel(profile.location.city, profile.location.country);
  const lastActive = lastActiveLabel(stats.lastActive);
  const completed = jobsCompletedLabel(stats.jobsCompleted);
  const restriction = data.restriction ? RESTRICTION_NOTICES[data.restriction] : null;
  const links = [
    { label: "Website", url: profile.links.website },
    { label: "Portfolio", url: profile.links.portfolio },
    { label: "GitHub", url: profile.links.github },
    { label: "LinkedIn", url: profile.links.linkedin },
  ].filter((link): link is { label: string; url: string } => Boolean(link.url));

  return (
    <Container className="py-6 md:py-8">
      <div className="flex flex-col gap-4 pb-6 sm:flex-row sm:items-start">
        <UserAvatar name={user.fullName} src={user.avatarUrl} seed={user.id} size="2xl" className="shrink-0" />
        <PageHeader
          className="min-w-0 flex-1 pb-0"
          title={user.fullName}
          description={profile.headline || undefined}
          meta={
            <>
              {data.isDemo ? <SampleBadge label={SAMPLE_PROFILE} /> : null}
              {location ? (
                <span className="type-caption flex items-center gap-1 text-muted-foreground">
                  <MapPinIcon aria-hidden className="size-3.5" />
                  {location}
                </span>
              ) : null}
              <StatusBadge kind="availability" status={profile.availability} />
              <RatingSummary ratingAvg={stats.ratingAvg} ratingCount={stats.ratingCount} variant="full" className="type-caption" />
              {lastActive ? <span className="type-caption text-muted-foreground">{lastActive}</span> : null}
            </>
          }
          actions={
            data.isOwner ? (
              <Button asChild variant="outline">
                <Link href={toRoute("/dashboard/profile")}>
                  <PencilIcon data-icon="inline-start" aria-hidden />
                  Edit profile
                </Link>
              </Button>
            ) : (
              <>
                {canContact ? (
                  <InviteToJobButton freelancerId={user.id} freelancerName={user.fullName} isDemo={data.isDemo} />
                ) : null}
                {canMessage ? (
                  <MessageButton userId={user.id} context={{ type: "DIRECT" }} label="Message" variant="outline" />
                ) : null}
                <CopyButton value={absoluteUrl(`/freelancers/${user.username}`)} label="Copy link" showLabel variant="outline" />
                {canReport ? <ReportButton targetType="USER" targetId={user.id} variant="icon" /> : null}
              </>
            )
          }
        />
      </div>

      <div className="space-y-6">
        {restriction ? (
          <Alert variant="warning">
            <EyeOffIcon aria-hidden />
            <AlertTitle>{restriction.title}</AlertTitle>
            <AlertDescription>{data.isOwner ? restriction.owner : restriction.admin}</AlertDescription>
          </Alert>
        ) : null}
        {!data.isOwner && !sameRealm ? (
          <p className="flex gap-2 rounded-md bg-muted px-3 py-2.5 text-sm text-muted-foreground">
            <InfoIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>{data.isDemo ? SAMPLE_PROFILE_NOTE : SAMPLE_ACCOUNT_PROFILE_NOTE}</span>
          </p>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-8">
            <Section title="About">
              {profile.bio ? (
                <RichTextDisplay text={profile.bio} className="type-body-lg text-foreground" />
              ) : (
                <p className="text-muted-foreground">{user.fullName} hasn&apos;t written an introduction yet.</p>
              )}
            </Section>

            <Section title="Portfolio" description={portfolio.length > 0 ? pluralize(portfolio.length, "project") : undefined}>
              {portfolio.length > 0 ? (
                <PortfolioGrid items={portfolio} />
              ) : (
                <EmptyState
                  icon={ImagesIcon}
                  size="compact"
                  title="No portfolio projects yet"
                  description={
                    data.isOwner ? "Add projects to show clients your work." : "Projects appear here when this freelancer adds them."
                  }
                  action={
                    data.isOwner ? (
                      <Button asChild variant="outline" size="sm">
                        <Link href={toRoute("/dashboard/portfolio")}>Add a project</Link>
                      </Button>
                    ) : null
                  }
                />
              )}
            </Section>

            <Section
              title="Reviews"
              description={stats.ratingCount > 0 ? <RatingSummary ratingAvg={stats.ratingAvg} ratingCount={stats.ratingCount} variant="full" /> : undefined}
            >
              <div className="space-y-4">
                {/* A sample is never hired, so its empty list promises no reviews (§17). */}
                <ReviewList reviews={reviews.items} emptyDescription={data.isDemo ? SAMPLE_PROFILE_NO_REVIEWS : undefined} />
                {reviews.totalPages > 1 ? (
                  <Pagination
                    page={reviews.page}
                    totalPages={reviews.totalPages}
                    total={reviews.total}
                    pageSize={reviews.pageSize}
                    itemLabel="reviews"
                    param={REVIEWS_PARAM}
                  />
                ) : null}
              </div>
            </Section>

            {!data.isDemo && (profile.education.length > 0 || profile.certifications.length > 0) ? (
              <Section title="Education and certifications">
                <ul className="divide-y rounded-lg border bg-card">
                  {profile.education.map((entry, index) => (
                    <li key={`education-${index}`} className="space-y-0.5 px-4 py-3">
                      <p className="text-sm font-medium break-words text-foreground">{entry.school}</p>
                      <p className="text-sm text-muted-foreground">
                        {[entry.degree, entry.from || entry.to ? `${entry.from ?? "…"}–${entry.to ?? "present"}` : null]
                          .filter(Boolean)
                          .join(" · ") || "Education"}
                      </p>
                    </li>
                  ))}
                  {profile.certifications.map((entry, index) => (
                    <li key={`certification-${index}`} className="space-y-0.5 px-4 py-3">
                      <p className="text-sm font-medium break-words text-foreground">{entry.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {[entry.issuer, entry.year ? String(entry.year) : null].filter(Boolean).join(" · ") || "Certification"}
                      </p>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}
          </div>

          <aside aria-label="Profile details" className="space-y-6">
            <Section variant="card" title="Details">
              <KeyValueList
                items={[
                  { label: "Hourly rate", value: profile.hourlyRate > 0 ? <Money amount={profile.hourlyRate} per="hour" /> : null },
                  { label: "Experience", value: profile.experienceLevel ? EXPERIENCE_LEVEL_LABELS[profile.experienceLevel] : null },
                  {
                    label: "Years of experience",
                    value: profile.yearsExperience > 0 ? pluralize(profile.yearsExperience, "year") : null,
                  },
                  { label: "Category", value: profile.category?.name ?? null },
                  { label: "Completed work", value: completed ?? "None yet" },
                  ...(data.isDemo ? [] : [{ label: "Member since", value: formatMonthYear(stats.memberSince) }]),
                ]}
              />
            </Section>

            <Section title="Skills">
              {profile.skills.length > 0 ? (
                <SkillList skills={profile.skills} />
              ) : (
                <p className="text-sm text-muted-foreground">No skills listed yet.</p>
              )}
            </Section>

            {profile.languages.length > 0 ? (
              <Section title="Languages">
                <ul className="space-y-1.5 text-sm">
                  {profile.languages.map((language) => (
                    <li key={language.name} className="flex justify-between gap-3">
                      <span className="text-foreground">{language.name}</span>
                      <span className="text-muted-foreground">{LANGUAGE_PROFICIENCY_LABELS[language.proficiency]}</span>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            {links.length > 0 ? (
              <Section title="Links">
                <ul className="space-y-1.5 text-sm">
                  {links.map((link) => (
                    <li key={link.label}>
                      <a
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow ugc"
                        className="inline-flex items-center gap-1.5 text-primary underline-offset-4 hover:underline"
                      >
                        <ExternalLinkIcon aria-hidden className="size-3.5" />
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}
          </aside>
        </div>
      </div>
    </Container>
  );
}
