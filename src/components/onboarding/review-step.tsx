import Link from "next/link";
import type { Route } from "next";
import type * as React from "react";
import { PencilIcon } from "lucide-react";
import { toRoute } from "@/components/layout/nav";
import { ConfirmStepButton, StepFooter } from "@/components/onboarding/step-controls";
import { KeyValueList } from "@/components/shared/key-value-list";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  AVAILABILITY_LABELS,
  COMPANY_SIZE_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  LANGUAGE_PROFICIENCY_LABELS,
} from "@/lib/domain/enums";
import { formatMoney } from "@/lib/money";
import { onboardingStepPath, type OnboardingRole } from "@/lib/validation/onboarding";
import type { ClientProfileDTO, FreelancerProfileDTO, ProfileUserDTO } from "@/server/services/profile/types";

const NOT_ADDED = "Not added";

function ReviewSection({ title, step, children }: { title: string; step: number; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 rounded-lg border p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="type-label text-foreground">{title}</h2>
        <Button asChild variant="ghost" size="sm">
          <Link href={toRoute(onboardingStepPath(step))}>
            <PencilIcon data-icon="inline-start" aria-hidden />
            Edit
            <span className="sr-only"> {title.toLowerCase()}</span>
          </Link>
        </Button>
      </div>
      {children}
    </section>
  );
}

function location(value: { country: string; city: string | null }): string {
  return [value.city, value.country].filter(Boolean).join(", ");
}

/** Step 8: everything entered so far, read-only, with "Edit" links back to each step. */
export function ReviewStep({
  role,
  user,
  freelancer,
  client,
  portfolioCount,
  percent,
  backHref,
}: {
  role: OnboardingRole;
  user: ProfileUserDTO;
  freelancer: FreelancerProfileDTO | null;
  client: ClientProfileDTO | null;
  portfolioCount: number;
  percent: number;
  backHref: Route | null;
}) {
  const place = freelancer ? location(freelancer.location) : client ? location(client.location) : "";
  return (
    <div className="space-y-5">
      <div className="space-y-2 rounded-lg bg-muted/60 p-4">
        <div className="flex items-baseline justify-between gap-3">
          <p className="type-label">Profile completion</p>
          <p className="type-figure text-lg font-semibold">{percent}%</p>
        </div>
        <Progress value={percent} aria-label={`Profile completion: ${percent}%`} />
        <p className="type-caption text-muted-foreground">
          {percent >= 100
            ? "Your profile is complete."
            : "You can finish the rest later from your profile and settings. Members see what you add right away."}
        </p>
      </div>

      <ReviewSection title="Basic information" step={3}>
        <div className="flex items-center gap-3">
          <UserAvatar name={user.fullName} seed={user.id} src={user.avatarUrl} size="lg" />
          <div className="min-w-0">
            <p className="font-medium break-words">{user.fullName}</p>
            <p className="type-caption text-muted-foreground">{user.username ? `@${user.username}` : "No username yet"}</p>
          </div>
        </div>
        <KeyValueList
          items={[
            { label: "Location", value: place || NOT_ADDED },
            ...(freelancer
              ? [
                  {
                    label: "Languages",
                    value:
                      freelancer.languages.length > 0
                        ? freelancer.languages.map((language) => `${language.name} (${LANGUAGE_PROFICIENCY_LABELS[language.proficiency]})`).join(", ")
                        : NOT_ADDED,
                  },
                ]
              : []),
          ]}
        />
      </ReviewSection>

      {role === "FREELANCER" && freelancer ? (
        <>
          <ReviewSection title="Your work" step={4}>
            <KeyValueList
              items={[
                { label: "Headline", value: freelancer.headline || NOT_ADDED },
                { label: "Main category", value: freelancer.primaryCategory?.name ?? NOT_ADDED },
                { label: "Skills", value: freelancer.skills.length > 0 ? freelancer.skills.map((skill) => skill.name).join(", ") : NOT_ADDED },
                {
                  label: "Experience",
                  value: freelancer.experienceLevel
                    ? `${EXPERIENCE_LEVEL_LABELS[freelancer.experienceLevel]}, ${freelancer.yearsExperience} ${freelancer.yearsExperience === 1 ? "year" : "years"}`
                    : NOT_ADDED,
                },
                { label: "Hourly rate", value: freelancer.hourlyRate > 0 ? `${formatMoney(freelancer.hourlyRate)}/hr` : NOT_ADDED },
                { label: "Availability", value: AVAILABILITY_LABELS[freelancer.availability] },
              ]}
            />
            {freelancer.bio ? <p className="text-sm whitespace-pre-line text-muted-foreground line-clamp-6">{freelancer.bio}</p> : null}
          </ReviewSection>
          <ReviewSection title="Profile photo" step={6}>
            <p className="text-sm text-muted-foreground">{user.avatarUrl ? "Added." : "No photo yet. Profiles with a photo get more attention."}</p>
          </ReviewSection>
          <ReviewSection title="Portfolio" step={7}>
            <p className="text-sm text-muted-foreground">
              {portfolioCount > 0 ? `${portfolioCount} ${portfolioCount === 1 ? "project" : "projects"} added.` : "No projects yet."}
            </p>
          </ReviewSection>
        </>
      ) : null}

      {role === "CLIENT" && client ? (
        <>
          <ReviewSection title="Your company" step={5}>
            <div className="flex items-center gap-3">
              <UserAvatar name={client.companyName || user.fullName} seed={`${user.id}-logo`} src={client.logoUrl} size="lg" shape="square" />
              <div className="min-w-0">
                <p className="font-medium break-words">{client.companyName || NOT_ADDED}</p>
                <p className="type-caption text-muted-foreground">{COMPANY_SIZE_LABELS[client.companySize]}</p>
              </div>
            </div>
            <KeyValueList
              items={[
                { label: "Industry", value: client.industry ?? NOT_ADDED },
                { label: "Website", value: client.website ?? NOT_ADDED },
              ]}
            />
            {client.description ? <p className="text-sm whitespace-pre-line text-muted-foreground line-clamp-6">{client.description}</p> : null}
          </ReviewSection>
          <ReviewSection title="Logo and photo" step={6}>
            <p className="text-sm text-muted-foreground">
              {client.logoUrl ? "Logo added." : "No logo yet."} {user.avatarUrl ? "Photo added." : "No photo yet."}
            </p>
          </ReviewSection>
          <ReviewSection title="Hiring preferences" step={7}>
            <KeyValueList
              items={[
                {
                  label: "Categories",
                  value:
                    client.hiringPreferences.categories.length > 0
                      ? client.hiringPreferences.categories.map((category) => category.name).join(", ")
                      : NOT_ADDED,
                },
                {
                  label: "Typical budget",
                  value: client.hiringPreferences.typicalBudget
                    ? `${formatMoney(client.hiringPreferences.typicalBudget.minMinor)} to ${formatMoney(client.hiringPreferences.typicalBudget.maxMinor)}`
                    : NOT_ADDED,
                },
                {
                  label: "Experience",
                  value: client.hiringPreferences.preferredExperience
                    ? EXPERIENCE_LEVEL_LABELS[client.hiringPreferences.preferredExperience]
                    : "No preference",
                },
              ]}
            />
          </ReviewSection>
        </>
      ) : null}

      <StepFooter backHref={backHref}>
        <ConfirmStepButton step="review" />
      </StepFooter>
    </div>
  );
}
