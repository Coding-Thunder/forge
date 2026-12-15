import Link from "next/link";
import { CompassIcon } from "lucide-react";
import { toRoute } from "@/components/layout/nav";
import { JobCard } from "@/components/marketplace/job-card";
import { SAMPLE_NO_MATCHES } from "@/components/marketplace/sample-copy";
import { EmptyState } from "@/components/shared/empty-state";
import { Section } from "@/components/shared/section";
import { Button } from "@/components/ui/button";
import type { DashboardSection } from "@/server/services/dashboards/types";
import type { JobCardDTO } from "@/server/services/marketplace/types";
import { SectionError } from "./section-error";

export interface RecommendedJobsProps {
  section: DashboardSection<JobCardDTO[]>;
  /**
   * Samples are listed (`getSampleDisclosure()` is not null) and the viewer is a
   * real account. Recommendations come from the viewer's own realm only (§17),
   * so an empty list then says no real job matches yet and leads to Most recent.
   */
  samplesListed?: boolean;
}

/** Up to five open jobs that match the freelancer's skills and category (F2's recommendations). */
export function RecommendedJobs({ section, samplesListed = false }: RecommendedJobsProps) {
  return (
    <Section
      title="Recommended jobs"
      description="Open jobs that match your skills and category, best matches first."
      actions={
        // Lined up with the content edge: under the title on phones, at the right from sm up.
        <Button asChild variant="ghost" size="sm" className="-ml-2.5 sm:ml-0 sm:-mr-2.5">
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
          title={samplesListed ? SAMPLE_NO_MATCHES.title : "No matching jobs right now"}
          description={
            samplesListed
              ? SAMPLE_NO_MATCHES.body
              : "Add your skills and a primary category to your profile to see jobs that match them, or browse every open job."
          }
          action={
            <>
              <Button asChild size="sm">
                <Link href={samplesListed ? toRoute("/dashboard/jobs?tab=recent") : "/dashboard/jobs"}>Find work</Link>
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
