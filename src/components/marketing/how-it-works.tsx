import { BriefcaseBusinessIcon, UserRoundIcon, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface Step {
  title: string;
  body: string;
}

interface Journey {
  id: string;
  title: string;
  icon: LucideIcon;
  steps: readonly Step[];
}

const JOURNEYS: readonly Journey[] = [
  {
    id: "clients",
    title: "For clients",
    icon: BriefcaseBusinessIcon,
    steps: [
      {
        title: "Post a job",
        body: "Describe the work, the skills it needs and your budget, fixed price or hourly. Invite freelancers whose profiles fit.",
      },
      {
        title: "Compare proposals",
        body: "Freelancers reply with a cover letter, a price and a timeline. Shortlist, ask questions in messages and hire.",
      },
      {
        title: "Work in milestones",
        body: "Agree a contract split into milestones. Review each submission, ask for changes or approve it.",
      },
    ],
  },
  {
    id: "freelancers",
    title: "For freelancers",
    icon: UserRoundIcon,
    steps: [
      {
        title: "Build your profile",
        body: "Show your skills, rates, experience and portfolio so clients can see what you do.",
      },
      {
        title: "Send proposals",
        body: "Search open jobs or answer invitations with your price, timeline and a cover letter written for the job.",
      },
      {
        title: "Deliver and get reviewed",
        body: "Submit work milestone by milestone, keep messages and files with the contract, and collect reviews when it ends.",
      },
    ],
  },
];

/** Three steps for clients and three for freelancers. */
export function HowItWorks({ className }: { className?: string }) {
  return (
    <div className={cn("grid gap-6 lg:grid-cols-2", className)}>
      {JOURNEYS.map((journey) => {
        const Icon = journey.icon;
        return (
          <section key={journey.id} aria-labelledby={`how-${journey.id}`} className="rounded-xl border bg-card p-5 shadow-2xs sm:p-6">
            <h3 id={`how-${journey.id}`} className="flex items-center gap-2 type-title-3 text-foreground">
              <Icon className="size-5 text-primary-strong" aria-hidden />
              {journey.title}
            </h3>
            <ol className="mt-5 space-y-5">
              {journey.steps.map((step, index) => (
                <li key={step.title} className="flex gap-4">
                  <span
                    aria-hidden
                    className="type-figure flex size-7 shrink-0 items-center justify-center rounded-full border bg-muted text-xs text-foreground"
                  >
                    {index + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-medium text-foreground">{step.title}</span>
                    <span className="mt-0.5 block text-muted-foreground">{step.body}</span>
                  </span>
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
