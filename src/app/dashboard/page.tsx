import type { Metadata } from "next";
import Link from "next/link";
import { BookmarkIcon, CircleCheckIcon, FileTextIcon, FolderKanbanIcon, MailIcon, SearchIcon, UserRoundIcon } from "lucide-react";
import { ActivityFeed } from "@/components/dashboard/activity-feed";
import { dashboardHeading } from "@/components/dashboard/greeting";
import { MembershipCard } from "@/components/dashboard/membership-card";
import { FreelancerEarningsOverview } from "@/components/dashboard/money-overview";
import { NotificationsPreview } from "@/components/dashboard/notifications-preview";
import { ProfileCompletionCard } from "@/components/dashboard/profile-completion-card";
import { ProposalStatusList } from "@/components/dashboard/proposal-status-list";
import { QuickActions, type QuickAction } from "@/components/dashboard/quick-actions";
import { RecommendedJobs } from "@/components/dashboard/recommended-jobs";
import { SectionError } from "@/components/dashboard/section-error";
import { WeeklyChartCard } from "@/components/dashboard/weekly-chart-card";
import { toRoute } from "@/components/layout/nav";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard, StatGrid } from "@/components/shared/stat-card";
import { Button } from "@/components/ui/button";
import { isPaymentsConfigured } from "@/lib/env";
import { formatNumber, pluralize } from "@/lib/format";
import { requireRole } from "@/server/auth/viewer";
import { getFreelancerDashboard, type FreelancerDashboardDTO } from "@/server/services/dashboards";
import { getSampleDisclosure, loadSafely } from "@/server/services/public";

export const metadata: Metadata = { title: "Dashboard" };

function quickActions(data: FreelancerDashboardDTO, readOnly: boolean): QuickAction[] {
  const actions: QuickAction[] = [
    { label: "Find work", description: "Browse open jobs that match your skills", href: "/dashboard/jobs", icon: SearchIcon },
  ];
  if (data.invitations > 0) {
    actions.push({
      label: "Answer invitations",
      description: `${pluralize(data.invitations, "client")} invited you to apply`,
      href: "/dashboard/invitations",
      icon: MailIcon,
    });
  }
  // A sample account's profile can't be changed (§17), so it is never asked to complete it.
  if (data.profile.ok && data.profile.data.percent < 100 && !readOnly && !data.isDemo) {
    const next = data.profile.data.items.find((item) => !item.done);
    actions.push({
      label: "Complete your profile",
      description: `${data.profile.data.percent}% complete${next ? `. Next: ${next.label.toLowerCase()}` : ""}`,
      href: next?.href ?? "/dashboard/profile",
      icon: UserRoundIcon,
    });
  } else if (data.profile.ok) {
    actions.push({ label: "View your profile", description: "Check what clients see when you apply", href: "/dashboard/profile", icon: UserRoundIcon });
  }
  return actions;
}

/**
 * Freelancer home (§24, F9): member-only (`requireRole` requires membership
 * by default, §18). Every figure comes from `getFreelancerDashboard`; nothing
 * on this page changes data, so it is safe in a support view.
 */
export default async function FreelancerDashboardPage() {
  const viewer = await requireRole("FREELANCER");
  const [data, sampleDisclosure] = await Promise.all([
    getFreelancerDashboard(viewer),
    loadSafely("dashboard.sample_disclosure", getSampleDisclosure),
  ]);
  // Recommendations come from the viewer's own realm only (§17): while samples are listed, an empty list says so.
  const samplesListed = sampleDisclosure.ok && sampleDisclosure.data !== null && !viewer.isDemo;
  const readOnly = Boolean(viewer.supportView);
  const { proposals, projects } = data;
  const findWork = (
    <Button asChild size="sm">
      <Link href="/dashboard/jobs">Find work</Link>
    </Button>
  );

  return (
    <>
      <PageHeader
        title={dashboardHeading(viewer, new Date())}
        description="Your proposals, projects and earnings at a glance."
        actions={
          <Button asChild>
            <Link href="/dashboard/jobs">
              <SearchIcon data-icon="inline-start" aria-hidden />
              Find work
            </Link>
          </Button>
        }
      />
      <div className="flex flex-col gap-8">
        {!data.profile.ok ? (
          <SectionError what="profile checklist" />
        ) : data.profile.data.percent < 100 && !data.isDemo ? (
          <ProfileCompletionCard checklist={data.profile.data} profileHref="/dashboard/profile" readOnly={readOnly} />
        ) : null}

        <section aria-label="Your work in numbers">
          <StatGrid>
            <StatCard
              label="Proposals sent"
              value={formatNumber(proposals.total)}
              hint={`${formatNumber(proposals.byStatus.SHORTLISTED)} shortlisted, ${formatNumber(proposals.byStatus.ACCEPTED)} accepted`}
              icon={FileTextIcon}
              href="/dashboard/applications"
            />
            <StatCard
              label="Active projects"
              value={formatNumber(projects.active)}
              hint={projects.offers > 0 ? `${pluralize(projects.offers, "offer")} waiting for your answer` : "Contracts in progress"}
              icon={FolderKanbanIcon}
              href={toRoute(projects.offers > 0 && projects.active === 0 ? "/dashboard/projects?tab=offers" : "/dashboard/projects")}
            />
            <StatCard
              label="Completed projects"
              value={formatNumber(projects.completed)}
              hint="Contracts you finished"
              icon={CircleCheckIcon}
              href={toRoute("/dashboard/projects?tab=completed")}
            />
            <StatCard
              label="Saved jobs"
              value={formatNumber(data.savedJobs)}
              hint="Jobs you kept for later"
              icon={BookmarkIcon}
              href="/dashboard/saved-jobs"
            />
          </StatGrid>
        </section>

        <FreelancerEarningsOverview section={data.earnings} />

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="flex min-w-0 flex-col gap-6">
            <WeeklyChartCard
              title="Proposals sent"
              seriesLabel="Proposals sent"
              verb="sent"
              weekly={data.weekly}
              empty={{
                title: "No proposals in the last 8 weeks",
                description: "Find a job that fits your skills and send a proposal. Each week's count shows up here.",
                action: findWork,
              }}
              footer={
                proposals.total > 0 ? (
                  <ProposalStatusList counts={proposals} hrefFor={(status) => toRoute(`/dashboard/applications?status=${status}`)} />
                ) : null
              }
            />
            <ActivityFeed section={data.activity} role="FREELANCER" emptyAction={findWork} />
            <RecommendedJobs section={data.recommendedJobs} samplesListed={samplesListed} />
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            <MembershipCard
              membership={viewer.membership}
              area="freelancer"
              usage={data.usage}
              checkoutOpen={isPaymentsConfigured()}
              readOnly={readOnly}
            />
            <QuickActions actions={quickActions(data, readOnly)} />
            <NotificationsPreview section={data.notifications} viewAllHref="/dashboard/notifications" />
          </div>
        </div>
      </div>
    </>
  );
}
