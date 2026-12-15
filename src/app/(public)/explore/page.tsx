import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRightIcon, BriefcaseBusinessIcon, LayersIcon, TrendingUpIcon, UsersRoundIcon } from "lucide-react";
import { CategoryGrid } from "@/components/marketing/category-tile";
import { SectionUnavailable } from "@/components/marketing/section-unavailable";
import { FreelancerCard } from "@/components/marketplace/freelancer-card";
import { JobCard } from "@/components/marketplace/job-card";
import { Container } from "@/components/shared/container";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Section } from "@/components/shared/section";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import { buildMetadata } from "@/lib/seo";
import { requireViewer, type Viewer } from "@/server/auth/viewer";
import { listFeaturedFreelancers } from "@/server/services/marketplace/freelancers";
import { listLatestJobs } from "@/server/services/marketplace/jobs";
import { getSampleDisclosure, listExploreCategories, listExploreTrendingSkills, loadSafely } from "@/server/services/public";

export const metadata: Metadata = buildMetadata({
  title: "Explore",
  description: "Categories, trending skills, featured freelancers and the latest jobs on FORGE.",
  path: "/explore",
  noindex: true,
});

const TRENDING_SKILLS = 16;
const FEATURED_FREELANCERS = 6;
const LATEST_JOBS = 6;

type DescribedSection = "categories" | "skills" | "freelancers" | "jobs";

/**
 * Section descriptions, and their forms while samples are on show (§17): the
 * counts include samples then, and genuine jobs and the skills they ask for
 * rank before samples, so the order is no longer by count or date alone.
 */
const DESCRIPTIONS: Record<DescribedSection, string> = {
  categories: "Open jobs in each category right now.",
  skills: "Skills asked for most in open jobs published in the last 30 days.",
  freelancers: "A selection of freelancers from the directory.",
  jobs: "The most recently published open jobs.",
};
const SAMPLE_DESCRIPTIONS: Record<DescribedSection, string> = {
  categories: "Open listings in each category right now, samples included.",
  skills: "Skills asked for in listings published in the last 30 days, samples included. Skills real jobs ask for come first.",
  freelancers: "A selection of freelancers from the directory. Samples are marked “Sample”.",
  jobs: "The newest open jobs, real jobs first. Samples are marked “Sample”.",
};

function headerAction(viewer: Viewer) {
  if (viewer.role === "CLIENT") {
    return (
      <Button asChild>
        <Link href="/client/jobs/create">Post a job</Link>
      </Button>
    );
  }
  if (viewer.role === "FREELANCER") {
    return (
      <Button asChild>
        <Link href="/dashboard/jobs">Find work</Link>
      </Button>
    );
  }
  return null;
}

/** A section's "see all" link, its text lined up with the content edge: under the title on phones, at the right from sm up. */
function SeeAll({ href, label }: { href: "/jobs" | "/freelancers" | "/categories"; label: string }) {
  return (
    <Button asChild variant="ghost" size="sm" className="-ml-2.5 sm:ml-0 sm:-mr-1.5">
      <Link href={href}>
        {label}
        <ArrowRightIcon data-icon="inline-end" aria-hidden />
      </Link>
    </Button>
  );
}

/** The latest-jobs empty state, with a next step for the viewer's role. */
function NoJobsYet({ viewer }: { viewer: Viewer }) {
  if (viewer.role === "CLIENT") {
    return (
      <EmptyState
        icon={BriefcaseBusinessIcon}
        title="No open jobs yet"
        description="Post the first job and invite freelancers to apply."
        action={
          <Button asChild>
            <Link href="/client/jobs/create">Post a job</Link>
          </Button>
        }
      />
    );
  }
  if (viewer.role === "FREELANCER") {
    return (
      <EmptyState
        icon={BriefcaseBusinessIcon}
        title="No open jobs yet"
        description="New jobs appear here as soon as clients publish them. Meanwhile, complete your profile so clients can find and invite you."
        action={
          <Button asChild variant="outline">
            <Link href="/dashboard/profile">Edit your profile</Link>
          </Button>
        }
      />
    );
  }
  return (
    <EmptyState
      icon={BriefcaseBusinessIcon}
      title="No open jobs yet"
      description="New jobs appear here as soon as clients publish them."
      action={
        <Button asChild variant="outline">
          <Link href="/freelancers">Browse freelancers</Link>
        </Button>
      }
    />
  );
}

/**
 * Explore (members only, §18): categories with the open jobs members find in
 * them, skills trending in recent jobs, featured freelancers and the latest
 * jobs, each linking into the marketplace.
 */
export default async function ExplorePage() {
  const viewer = await requireViewer();
  const [categories, skills, freelancers, jobs, sampleDisclosure] = await Promise.all([
    loadSafely("explore.categories", listExploreCategories),
    loadSafely("explore.trending_skills", () => listExploreTrendingSkills(TRENDING_SKILLS)),
    loadSafely("explore.featured_freelancers", () => listFeaturedFreelancers(FEATURED_FREELANCERS)),
    loadSafely("explore.latest_jobs", () => listLatestJobs(viewer, LATEST_JOBS)),
    loadSafely("explore.sample_disclosure", getSampleDisclosure),
  ]);
  const descriptions = sampleDisclosure.ok && sampleDisclosure.data !== null ? SAMPLE_DESCRIPTIONS : DESCRIPTIONS;

  return (
    <Container className="py-6 md:py-8">
      <PageHeader
        title="Explore"
        description="Find your way into the marketplace: browse categories, follow the skills clients ask for, and see who and what is new."
        actions={headerAction(viewer)}
      />
      <div className="space-y-10">
        <Section
          title="Categories"
          description={descriptions.categories}
          actions={<SeeAll href="/categories" label="Skills by category" />}
        >
          {!categories.ok ? (
            <SectionUnavailable retryHref="/explore" />
          ) : categories.data.length === 0 ? (
            <EmptyState
              icon={LayersIcon}
              title="No categories yet"
              description="Categories appear here once the marketplace team adds them. You can still search every open job."
              action={
                <Button asChild variant="outline">
                  <Link href="/jobs">Browse jobs</Link>
                </Button>
              }
            />
          ) : (
            // Phones show the first 8, so the other sections are not 20 tiles away; "Skills by category" lists them all.
            <CategoryGrid categories={categories.data} className="max-sm:[&>li:nth-child(n+9)]:hidden" />
          )}
        </Section>

        <Section
          title="Trending skills"
          description={descriptions.skills}
          actions={<SeeAll href="/jobs" label="Browse jobs" />}
        >
          {!skills.ok ? (
            <SectionUnavailable retryHref="/explore" />
          ) : skills.data.length === 0 ? (
            <EmptyState
              icon={TrendingUpIcon}
              size="compact"
              title="No trending skills yet"
              description="Skills show up here once jobs have been published in the last 30 days."
              action={
                <Button asChild variant="outline">
                  <Link href="/jobs">Browse jobs</Link>
                </Button>
              }
            />
          ) : (
            <ul className="flex flex-wrap gap-2">
              {skills.data.map((skill) => (
                <li key={skill.id}>
                  <Link
                    href={{ pathname: "/jobs", query: { skills: skill.slug } }}
                    className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-sm transition-colors outline-none hover:border-foreground/25 hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <span className="font-medium text-foreground">{skill.name}</span>
                    <span className="type-figure text-xs text-muted-foreground">
                      {formatNumber(skill.jobCount)}
                      <span className="sr-only"> {skill.jobCount === 1 ? "open job" : "open jobs"}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          title="Featured freelancers"
          description={descriptions.freelancers}
          actions={<SeeAll href="/freelancers" label="Browse freelancers" />}
        >
          {!freelancers.ok ? (
            <SectionUnavailable retryHref="/explore" />
          ) : freelancers.data.length === 0 ? (
            <EmptyState
              icon={UsersRoundIcon}
              title="No freelancer profiles to show yet"
              description="Profiles appear here once freelancers finish setting up. Search the directory to see everyone listed."
              action={
                <Button asChild variant="outline">
                  <Link href="/freelancers">Browse freelancers</Link>
                </Button>
              }
            />
          ) : (
            <ul className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {freelancers.data.map((freelancer) => (
                <li key={freelancer.id}>
                  <FreelancerCard freelancer={freelancer} className="h-full" />
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Latest jobs" description={descriptions.jobs} actions={<SeeAll href="/jobs" label="Browse all jobs" />}>
          {!jobs.ok ? (
            <SectionUnavailable retryHref="/explore" />
          ) : jobs.data.length === 0 ? (
            <NoJobsYet viewer={viewer} />
          ) : (
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {jobs.data.map((job) => (
                <li key={job.id}>
                  <JobCard job={job} className="h-full" />
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </Container>
  );
}
