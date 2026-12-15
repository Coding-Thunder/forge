import Link from "next/link";
import type { Route } from "next";
import { ArrowRightIcon, CircleCheckIcon, CircleIcon } from "lucide-react";
import { Section } from "@/components/shared/section";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { ProfileChecklist } from "@/server/services/profile/completion";

export interface ProfileCompletionCardProps {
  checklist: ProfileChecklist;
  /** The whole profile page, for the "Edit profile" link. */
  profileHref: Route;
  /** Support view: links stay (they only navigate), the edit button is hidden. */
  readOnly?: boolean;
}

/** How complete the profile is, with a link to each missing item (shown until the profile is complete). */
export function ProfileCompletionCard({ checklist, profileHref, readOnly = false }: ProfileCompletionCardProps) {
  const missing = checklist.items.filter((item) => !item.done);
  const done = checklist.items.filter((item) => item.done);
  return (
    <Section
      variant="card"
      title="Complete your profile"
      description="A complete profile shows clients what you do and how you work. Each missing item links to where you can add it."
      actions={
        readOnly ? null : (
          <Button asChild variant="outline" size="sm">
            <Link href={profileHref}>
              Edit profile
              <ArrowRightIcon data-icon="inline-end" aria-hidden />
            </Link>
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <Progress value={checklist.percent} aria-label="Profile completion" className="h-2 flex-1" />
          <span className="shrink-0 font-medium text-foreground">
            <span className="type-figure">{checklist.percent}%</span> complete
          </span>
        </div>
        <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {missing.map((item) => (
            <li key={item.key} className="min-w-0">
              <Link
                href={item.href}
                className="group/item flex items-start gap-2 rounded-sm text-foreground hover:underline focus-visible:underline"
              >
                <CircleIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 break-words">{item.label}</span>
                <span className="sr-only">(not done yet)</span>
              </Link>
            </li>
          ))}
          {done.map((item) => (
            <li key={item.key} className="flex min-w-0 items-start gap-2 text-muted-foreground">
              <CircleCheckIcon className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              <span className="min-w-0 break-words">{item.label}</span>
              <span className="sr-only">(done)</span>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}
