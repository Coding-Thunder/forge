import type { Metadata } from "next";
import Link from "next/link";
import {
  BriefcaseBusinessIcon,
  CircleCheckIcon,
  HandshakeIcon,
  InboxIcon,
  MegaphoneIcon,
  SquarePenIcon,
  StarIcon,
  UserRoundIcon,
  UsersRoundIcon,
} from "lucide-react";
import { ActivityFeed } from "@/components/dashboard/activity-feed";
import { AttentionList } from "@/components/dashboard/attention-list";
import { dashboardHeading } from "@/components/dashboard/greeting";
import { MembershipCard } from "@/components/dashboard/membership-card";
import { ClientSpendingOverview } from "@/components/dashboard/money-overview";
import { NotificationsPreview } from "@/components/dashboard/notifications-preview";
import { QuickActions, type QuickAction } from "@/components/dashboard/quick-actions";
import { WeeklyChartCard } from "@/components/dashboard/weekly-chart-card";
import { toRoute } from "@/components/layout/nav";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard, StatGrid } from "@/components/shared/stat-card";
import { Button } from "@/components/ui/button";
import { isPaymentsConfigured } from "@/lib/env";
import { formatNumber, pluralize } from "@/lib/format";
import { requireRole } from "@/server/auth/viewer";
import { getClientDashboard, type ClientDashboardDTO } from "@/server/services/dashboards";

export const metadata: Metadata = { title: "Dashboard" };

/** Sample accounts can save job drafts but can't publish them, and their profile can't be changed (§17). */
function quickActions(data: ClientDashboardDTO, readOnly: boolean): QuickAction[] {
  const actions: QuickAction[] = [];
  if (!readOnly) {
    actions.push({
      label: "Post a job",
      description: data.isDemo ? "Sample accounts can save job drafts but can't publish them" : "Describe the work and publish it to freelancers",
      href: "/client/jobs/create",
      icon: SquarePenIcon,
    });
  }
  if (data.applications.toReview > 0) {
    actions.push({
      label: "Review proposals",
      description: `${pluralize(data.applications.toReview, "proposal")} waiting for a first decision`,
      href: toRoute("/client/applications?status=SUBMITTED"),
      icon: InboxIcon,
    });
  }
  actions.push({ label: "Find freelancers", description: "Search profiles by skill and invite people to apply", href: "/freelancers", icon: UsersRoundIcon });
  if (data.profile.ok && data.profile.data.percent < 100 && !readOnly && !data.isDemo) {
    const next = data.profile.data.items.find((item) => !item.done);
    actions.push({
      label: "Complete your company profile",
      description: `${data.profile.data.percent}% complete${next ? `. Next: ${next.label.toLowerCase()}` : ""}`,
      href: next?.href ?? "/client/settings",
      icon: UserRoundIcon,
    });
  }
  return actions;
}

/**
 * Client home (§24, F9): member-only (`requireRole` requires membership by
 * default, §18). Every figure comes from `getClientDashboard`; nothing on
 * this page changes data, so it is safe in a support view.
 */
export default async function ClientDashboardPage() {
  const viewer = await requireRole("CLIENT");
  const data = await getClientDashboard(viewer);
  const readOnly = Boolean(viewer.supportView);
  const { jobs, applications, contracts } = data;
  const postJob = readOnly ? undefined : (
    <Button asChild size="sm">
      <Link href="/client/jobs/create">Post a job</Link>
    </Button>
  );

  return (
    <>
      <PageHeader
        title={dashboardHeading(viewer, new Date())}
        description="Your jobs, applicants and contracts at a glance."
        actions={
          readOnly ? null : (
            <Button asChild>
              <Link href="/client/jobs/create">
                <SquarePenIcon data-icon="inline-start" aria-hidden />
                Post a job
              </Link>
            </Button>
          )
        }
      />
      <div className="flex flex-col gap-8">
        <section aria-label="Your hiring in numbers">
          <StatGrid className="xl:grid-cols-3">
            <StatCard
              label="Published jobs"
              value={formatNumber(jobs.published)}
              hint={jobs.drafts > 0 ? `${pluralize(jobs.drafts, "draft")} not published yet` : "Open, paused, closed and filled"}
              icon={BriefcaseBusinessIcon}
              href="/client/jobs"
            />
            <StatCard
              label="Open jobs"
              value={formatNumber(jobs.open)}
              hint={
                data.usage.ok ? `Your membership allows ${formatNumber(data.usage.data.limit)} at a time` : "Accepting proposals now"
              }
              icon={MegaphoneIcon}
              href={toRoute("/client/jobs?tab=open")}
            />
            <StatCard
              label="Applications received"
              value={formatNumber(applications.received)}
              hint={applications.toReview > 0 ? `${pluralize(applications.toReview, "proposal")} to review` : "No proposals waiting for a decision"}
              icon={InboxIcon}
              href="/client/applications"
            />
            <StatCard
              label="Shortlisted candidates"
              value={formatNumber(applications.shortlisted)}
              hint="Proposals on your shortlists"
              icon={StarIcon}
              href={toRoute("/client/applications?status=SHORTLISTED")}
            />
            <StatCard
              label="Active contracts"
              value={formatNumber(contracts.active)}
              hint={contracts.offers > 0 ? `${pluralize(contracts.offers, "offer")} waiting for an answer` : "Work in progress"}
              icon={HandshakeIcon}
              href={toRoute(contracts.offers > 0 && contracts.active === 0 ? "/client/contracts?tab=offers" : "/client/contracts")}
            />
            <StatCard
              label="Completed contracts"
              value={formatNumber(contracts.completed)}
              hint="Work you signed off"
              icon={CircleCheckIcon}
              href={toRoute("/client/contracts?tab=completed")}
            />
          </StatGrid>
        </section>

        <ClientSpendingOverview section={data.spending} />

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="flex min-w-0 flex-col gap-6">
            <AttentionList items={data.attention} hasJobs={jobs.published + jobs.drafts > 0} emptyAction={jobs.published > 0 ? undefined : postJob} />
            <WeeklyChartCard
              title="Proposals received"
              seriesLabel="Proposals received"
              verb="received"
              weekly={data.weekly}
              empty={{
                title: "No proposals in the last 8 weeks",
                description: data.isDemo
                  ? "Invite freelancers to an open job, or reopen a paused or closed one. Each week's count of proposals shows up here."
                  : "Publish a job or invite freelancers to apply. Each week's count of proposals shows up here.",
                action: data.isDemo ? undefined : postJob,
              }}
            />
            <ActivityFeed section={data.activity} role="CLIENT" emptyAction={postJob} />
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            <MembershipCard
              membership={viewer.membership}
              area="client"
              usage={data.usage}
              checkoutOpen={isPaymentsConfigured()}
              readOnly={readOnly}
            />
            <QuickActions actions={quickActions(data, readOnly)} />
            <NotificationsPreview section={data.notifications} viewAllHref="/client/notifications" />
          </div>
        </div>
      </div>
    </>
  );
}
