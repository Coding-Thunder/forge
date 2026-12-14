import type * as React from "react";
import { EyeOffIcon, GlobeIcon, MapPinIcon } from "lucide-react";
import { PortfolioProjectCard } from "@/components/profile/portfolio-project-card";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  AVAILABILITY_LABELS,
  COMPANY_SIZE_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  LANGUAGE_PROFICIENCY_LABELS,
} from "@/lib/domain/enums";
import { formatMoney } from "@/lib/money";
import type { PortfolioProjectDTO } from "@/server/services/portfolio/types";
import type { ClientProfileDTO, FreelancerProfileDTO, ProfileUserDTO } from "@/server/services/profile/types";

/**
 * In-page previews of how members see a freelancer profile or a company
 * profile. Display only: built from the same DTOs the editors use, so the
 * preview always matches what is saved.
 */

function place(location: { country: string; city: string | null }): string {
  return [location.city, location.country].filter(Boolean).join(", ");
}

function PreviewBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="type-label text-foreground">{title}</h3>
      {children}
    </section>
  );
}

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-primary underline-offset-4 hover:underline">
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

export function FreelancerProfilePreview({
  user,
  profile,
  projects,
}: {
  user: ProfileUserDTO;
  profile: FreelancerProfileDTO;
  projects: PortfolioProjectDTO[];
}) {
  const links = [
    ["Website", profile.links.website],
    ["Portfolio", profile.links.portfolio],
    ["GitHub", profile.links.github],
    ["LinkedIn", profile.links.linkedin],
  ].filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].length > 0);

  return (
    <article aria-label="Profile preview" className="space-y-6 rounded-lg border bg-card p-4 shadow-2xs sm:p-6">
      {profile.visibility === "PRIVATE" ? (
        <Alert variant="info">
          <EyeOffIcon aria-hidden />
          <AlertDescription>Your profile is private: it is hidden from search and other members can&apos;t open it.</AlertDescription>
        </Alert>
      ) : null}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <UserAvatar name={user.fullName} seed={user.id} src={user.avatarUrl} size="2xl" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <h2 className="type-title-3 break-words">{user.fullName}</h2>
          <p className="text-muted-foreground">{profile.headline || "Your headline appears here."}</p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 type-caption text-muted-foreground">
            {place(profile.location) ? (
              <span className="inline-flex items-center gap-1">
                <MapPinIcon aria-hidden className="size-3.5" />
                {place(profile.location)}
              </span>
            ) : null}
            {user.username ? <span>@{user.username}</span> : null}
          </p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {profile.hourlyRate > 0 ? <Badge variant="secondary">{formatMoney(profile.hourlyRate)}/hr</Badge> : null}
            <Badge variant={profile.availability === "AVAILABLE" ? "success" : "muted"}>{AVAILABILITY_LABELS[profile.availability]}</Badge>
            {profile.experienceLevel ? (
              <Badge variant="outline">
                {EXPERIENCE_LEVEL_LABELS[profile.experienceLevel]} · {profile.yearsExperience} {profile.yearsExperience === 1 ? "year" : "years"}
              </Badge>
            ) : null}
          </div>
        </div>
      </header>

      <PreviewBlock title="About">
        <p className="text-sm whitespace-pre-line text-muted-foreground">{profile.bio || "Your bio appears here."}</p>
      </PreviewBlock>

      <PreviewBlock title="Skills">
        {profile.skills.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {profile.primaryCategory ? (
              <li>
                <Badge variant="ember">{profile.primaryCategory.name}</Badge>
              </li>
            ) : null}
            {profile.skills.map((skill) => (
              <li key={skill.id}>
                <Badge variant="muted">{skill.name}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No skills yet.</p>
        )}
      </PreviewBlock>

      {profile.languages.length > 0 ? (
        <PreviewBlock title="Languages">
          <p className="text-sm text-muted-foreground">
            {profile.languages.map((language) => `${language.name} (${LANGUAGE_PROFICIENCY_LABELS[language.proficiency]})`).join(", ")}
          </p>
        </PreviewBlock>
      ) : null}

      {projects.length > 0 ? (
        <PreviewBlock title="Portfolio">
          <ul className="grid gap-3 sm:grid-cols-2">
            {projects.slice(0, 4).map((project) => (
              <li key={project.id} className="min-w-0">
                <PortfolioProjectCard project={project} className="h-full" />
              </li>
            ))}
          </ul>
        </PreviewBlock>
      ) : null}

      {profile.education.length > 0 ? (
        <PreviewBlock title="Education">
          <ul className="space-y-1 text-sm text-muted-foreground">
            {profile.education.map((entry, index) => (
              <li key={`${entry.school}-${index}`}>
                <span className="text-foreground">{entry.school}</span>
                {entry.degree ? `, ${entry.degree}` : ""}
                {entry.from || entry.to ? ` (${[entry.from, entry.to].filter(Boolean).join("–")})` : ""}
              </li>
            ))}
          </ul>
        </PreviewBlock>
      ) : null}

      {profile.certifications.length > 0 ? (
        <PreviewBlock title="Certifications">
          <ul className="space-y-1 text-sm text-muted-foreground">
            {profile.certifications.map((entry, index) => (
              <li key={`${entry.name}-${index}`}>
                <span className="text-foreground">{entry.name}</span>
                {entry.issuer ? `, ${entry.issuer}` : ""}
                {entry.year ? ` (${entry.year})` : ""}
              </li>
            ))}
          </ul>
        </PreviewBlock>
      ) : null}

      {links.length > 0 ? (
        <PreviewBlock title="Links">
          <ul className="space-y-1 text-sm">
            {links.map(([label, href]) => (
              <li key={label}>
                <span className="text-muted-foreground">{label}: </span>
                <ExternalLink href={href}>{href.replace(/^https?:\/\//, "")}</ExternalLink>
              </li>
            ))}
          </ul>
        </PreviewBlock>
      ) : null}
    </article>
  );
}

export function CompanyPreview({ user, profile }: { user: ProfileUserDTO; profile: ClientProfileDTO }) {
  const preferences = profile.hiringPreferences;
  return (
    <article aria-label="Company preview" className="space-y-4 rounded-lg border bg-card p-4 shadow-2xs">
      <header className="flex items-start gap-3">
        <UserAvatar name={profile.companyName || user.fullName} seed={`${user.id}-logo`} src={profile.logoUrl} size="xl" shape="square" />
        <div className="min-w-0 space-y-1">
          <h3 className="type-title-4 break-words">{profile.companyName || "Your company name"}</h3>
          <p className="type-caption text-muted-foreground">
            {[COMPANY_SIZE_LABELS[profile.companySize], profile.industry].filter(Boolean).join(" · ")}
          </p>
          {place(profile.location) ? (
            <p className="inline-flex items-center gap-1 type-caption text-muted-foreground">
              <MapPinIcon aria-hidden className="size-3.5" />
              {place(profile.location)}
            </p>
          ) : null}
        </div>
      </header>
      <p className="text-sm whitespace-pre-line text-muted-foreground">{profile.description || "Your company description appears here."}</p>
      {profile.website ? (
        <p className="flex items-center gap-1.5 text-sm">
          <GlobeIcon aria-hidden className="size-3.5 text-muted-foreground" />
          <ExternalLink href={profile.website}>{profile.website.replace(/^https?:\/\//, "")}</ExternalLink>
        </p>
      ) : null}
      {preferences.categories.length > 0 || preferences.typicalBudget ? (
        <div className="space-y-1.5 border-t pt-3">
          <p className="type-label">Usually hires for</p>
          {preferences.categories.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5">
              {preferences.categories.map((category) => (
                <li key={category.id}>
                  <Badge variant="muted">{category.name}</Badge>
                </li>
              ))}
            </ul>
          ) : null}
          {preferences.typicalBudget ? (
            <p className="type-caption text-muted-foreground">
              Typical budget {formatMoney(preferences.typicalBudget.minMinor)} to {formatMoney(preferences.typicalBudget.maxMinor)}
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
