import Link from "next/link";
import { CompassIcon } from "lucide-react";
import { JobCard } from "@/components/marketplace/job-card";
import { EmptyState } from "@/components/shared/empty-state";
import { Section } from "@/components/shared/section";
import { Button } from "@/components/ui/button";
import type { DashboardSection } from "@/server/services/dashboards/types";
import type { JobCardDTO } from "@/server/services/marketplace/types";
import { SectionError } from "./section-error";

/** Up to five open jobs that match the freelancer's skills and category (F2's recommendations). */
export function RecommendedJobs({ section }: { section: DashboardSection<JobCardDTO[]> }) {
  return (
    <Section
      title="Recommended jobs"
      description="Open jobs that match your skills and category, best matches first."
      actions={
        <Button asChild variant="ghost" size="sm">
          <Link href="/dashboard/jobs">See all matches</Link>
        </Button>
      }
    >
      {!section.ok ? (
        <SectionError what="recommended jobs" />
      ) : section.data.length === 0 ? (
        <EmptyState
          size="compact"
          icon={CompassIcon}
          title="No matching jobs right now"
          description="Add your skills and a primary category to your profile to see jobs that match them, or browse every open job."
          action={
            <>
              <Button asChild size="sm">
                <Link href="/dashboard/jobs">Find work</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/dashboard/profile">Update your profile</Link>
              </Button>
            </>
          }
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {section.data.map((job) => (
            <li key={job.id}>
              <JobCard job={job} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
