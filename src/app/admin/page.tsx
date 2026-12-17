import type { Metadata } from "next";
import type { Route } from "next";
import type * as React from "react";
import Link from "next/link";
import {
  BriefcaseBusinessIcon,
  FileTextIcon,
  FlagIcon,
  HandshakeIcon,
  ScaleIcon,
  UserCheckIcon,
  UsersRoundIcon,
} from "lucide-react";
import { ColumnChart } from "@/components/admin/charts";
import { formatRate } from "@/components/admin/format";
import { adminHref } from "@/components/admin/href";
import { MarketplaceInventory } from "@/components/admin/marketplace-inventory";
import { PaymentConfigurationSummary } from "@/components/admin/payment-configuration";
import { DemoScopeNotice } from "@/components/admin/scope-notice";
import { SegmentedLinks } from "@/components/admin/segmented-links";
import { DemoBadge } from "@/components/shared/demo-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { RelativeTime } from "@/components/shared/relative-time";
import { Section } from "@/components/shared/section";
import { StatCard, StatGrid } from "@/components/shared/stat-card";
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { REPORT_REASON_LABELS, REPORT_TARGET_TYPE_LABELS, ROLE_LABELS } from "@/lib/domain/enums";
import { formatNumber, pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { GROWTH_INTERVALS, GROWTH_INTERVAL_LABELS } from "@/lib/validation/admin";
import { requireRole } from "@/server/auth/viewer";
import { getPaymentConfiguration } from "@/server/services/admin/payments";
import { getMarketplaceInventory } from "@/server/services/analytics/inventory";
import {
  getGrowthSeries,
  getOpenQueues,
  getOverviewMetrics,
  listRecentRegistrations,
  type MoneyByEnvironment,
} from "@/server/services/analytics/overview";
import { parseAnalyticsScope, parseGrowthInterval } from "@/server/services/analytics/shared";

export const metadata: Metadata = { title: "Admin overview" };

/** Shown where the sample scope has no figure: sample accounts never pay (§17). */
const NOT_APPLICABLE = "Not applicable to sample data";

/** Card labels per scope: genuine figures say so; sample figures never borrow the genuine names. */
const LABELS = {
  production: {
    users: "Genuine registered users",
    applications: "Genuine applications",
    completed: "Genuine completed projects",
  },
  demo: {
    users: "Sample accounts",
    applications: "Sample applications",
    completed: "Sample completed projects",
  },
} as const;

export default async function AdminOverviewPage({ searchParams }: PageProps<"/admin">) {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const query = await searchParams;
  const scope = parseAnalyticsScope(query.scope);
  const interval = parseGrowthInterval(query.interval, "week");
  const [metrics, inventory, growth, recent, queues, payments] = await Promise.all([
    getOverviewMetrics(viewer, scope),
    getMarketplaceInventory(viewer),
    getGrowthSeries(viewer, scope, interval),
    listRecentRegistrations(viewer, scope, 8),
    getOpenQueues(viewer, scope, 5),
    getPaymentConfiguration(viewer),
  ]);
  const demo = scope === "demo";
  const scopeParam = demo ? "demo" : null;
  const simulated = demo ? <DemoBadge label="Simulated" /> : undefined;
  const labels = LABELS[scope];
  const paidMembership = metrics.conversions.signupToPaidMembership;

  return (
    <>
      <PageHeader
        title="Overview"
        description="The state of the marketplace. Figures are counted from the database and refresh every minute."
        actions={
          <SegmentedLinks
            label="Data shown"
            active={scope}
            options={[
              { value: "production", label: "Genuine", href: adminHref("/admin", { interval: query.interval ? interval : null }) },
              { value: "demo", label: "Sample data", href: adminHref("/admin", { scope: "demo", interval: query.interval ? interval : null }) },
            ]}
          />
        }
      />
      <div className="space-y-6">
        {/* {demo ? <DemoScopeNotice /> : null} */}
        <PaymentConfigurationSummary config={payments} />
        <MarketplaceInventory inventory={inventory} />

        <StatGrid>
          <StatCard
            label={labels.users}
            value={formatNumber(metrics.users.total)}
            hint={
              demo
                ? `${formatNumber(metrics.users.newLast30Days)} in the last 30 days`
                : `${formatNumber(metrics.users.newLast30Days)} in the last 30 days. Sample and staff accounts are not counted.`
            }
            icon={UsersRoundIcon}
            badge={simulated}
            href={adminHref("/admin/users", { data: scopeParam })}
          />
          <StatCard
            label="Active freelancers"
            value={formatNumber(metrics.users.activeFreelancers)}
            hint="Active accounts that finished onboarding"
            icon={UserCheckIcon}
            badge={simulated}
          />
          <StatCard
            label="Active clients"
            value={formatNumber(metrics.users.activeClients)}
            hint="Active accounts that finished onboarding"
            icon={UserCheckIcon}
            badge={simulated}
          />
          <StatCard
            label="Published jobs"
            value={formatNumber(metrics.jobs.published)}
            hint={`${formatNumber(metrics.jobs.open)} open now`}
            icon={BriefcaseBusinessIcon}
            badge={simulated}
            href={adminHref("/admin/jobs", { data: scopeParam })}
          />
          <StatCard
            label={labels.applications}
            value={formatNumber(metrics.applications.total)}
            hint={demo ? "Sample proposals, all time" : "Proposals from genuine freelancers to genuine jobs, all time"}
            icon={FileTextIcon}
            badge={simulated}
            href={adminHref("/admin/applications", { data: scopeParam })}
          />
          <StatCard
            label="Active contracts"
            value={formatNumber(metrics.contracts.active)}
            hint={`${formatNumber(metrics.contracts.disputed)} in dispute`}
            icon={HandshakeIcon}
            badge={simulated}
            href={adminHref("/admin/contracts", { status: "ACTIVE", data: scopeParam })}
          />
          <StatCard
            label={labels.completed}
            value={formatNumber(metrics.contracts.completed)}
            hint={demo ? "Sample contracts completed" : "Completed contracts between genuine accounts"}
            icon={HandshakeIcon}
            badge={simulated}
            href={adminHref("/admin/contracts", { status: "COMPLETED", data: scopeParam })}
          />
          <StatCard
            label="Open reports and disputes"
            value={formatNumber(metrics.queues.openReports + metrics.queues.openDisputes)}
            hint={`${formatNumber(metrics.queues.openReports)} reports · ${formatNumber(metrics.queues.openDisputes)} disputes`}
            icon={FlagIcon}
            badge={simulated}
          />
        </StatGrid>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Section
            variant="card"
            title="Subscription revenue (actual)"
            description="Live membership payments captured through Razorpay, minus refunds. Complimentary months and sample records are never revenue."
          >
            {metrics.subscriptionRevenue ? (
              <EnvironmentTotals totals={metrics.subscriptionRevenue} testModeVisible={metrics.testModeVisible} />
            ) : (
              <NotApplicable>Sample accounts never pay, so there is no revenue to show.</NotApplicable>
            )}
          </Section>
          <Section
            variant="card"
            title="Milestone payment volume"
            description={
              // null in the sample scope; the clause only appears once an off-platform record exists.
              metrics.offPlatformRecords
                ? `Milestone payments collected through Razorpay. ${pluralize(metrics.offPlatformRecords, "off-platform record is", "off-platform records are")} not counted as volume.`
                : "Milestone payments collected through Razorpay."
            }
          >
            {metrics.paymentVolume ? (
              <EnvironmentTotals totals={metrics.paymentVolume} testModeVisible={metrics.testModeVisible} />
            ) : (
              <NotApplicable>Sample contracts never move money, so there is no payment volume to show.</NotApplicable>
            )}
          </Section>
        </div>

        <StatGrid>
          <StatCard
            label="Sign-up to onboarding complete"
            value={formatRate(metrics.conversions.signupToOnboarding.rate)}
            hint={`${formatNumber(metrics.conversions.signupToOnboarding.numerator)} of ${formatNumber(metrics.conversions.signupToOnboarding.denominator)} accounts`}
            badge={simulated}
          />
          <StatCard
            label="Job to hire"
            value={formatRate(metrics.conversions.jobToHire.rate)}
            hint={`${formatNumber(metrics.conversions.jobToHire.numerator)} of ${formatNumber(metrics.conversions.jobToHire.denominator)} published jobs hired`}
            badge={simulated}
          />
          <StatCard
            label="Proposals per job"
            value={metrics.conversions.proposalsPerJob === null ? "—" : formatNumber(metrics.conversions.proposalsPerJob, 1)}
            hint="Across published jobs"
            badge={simulated}
          />
          <StatCard
            label="Sign-up to paid membership"
            value={paidMembership ? formatRate(paidMembership.LIVE.rate) : "—"}
            hint={
              paidMembership
                ? metrics.testModeVisible
                  ? `Live payments · test mode: ${formatRate(paidMembership.TEST.rate)}`
                  : "Live payments"
                : NOT_APPLICABLE
            }
          />
        </StatGrid>

        <Section
          variant="card"
          title="Growth"
          description="New sign-ups and newly published jobs, India time."
          actions={
            <SegmentedLinks
              label="Interval"
              active={interval}
              options={GROWTH_INTERVALS.map((value) => ({
                value,
                label: GROWTH_INTERVAL_LABELS[value],
                href: adminHref("/admin", { scope: scopeParam, interval: value }),
              }))}
            />
          }
        >
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="min-w-0 space-y-2">
              <h3 className="type-label text-foreground">Sign-ups</h3>
              <ColumnChart
                title={`New sign-ups, ${GROWTH_INTERVAL_LABELS[interval].toLowerCase()}`}
                data={growth.points}
                xKey="short"
                labelKey="label"
                series={[{ key: "users", label: "Sign-ups" }]}
              />
            </div>
            <div className="min-w-0 space-y-2">
              <h3 className="type-label text-foreground">Jobs published</h3>
              <ColumnChart
                title={`Jobs published, ${GROWTH_INTERVAL_LABELS[interval].toLowerCase()}`}
                data={growth.points}
                xKey="short"
                labelKey="label"
                series={[{ key: "jobs", label: "Jobs published" }]}
              />
            </div>
          </div>
        </Section>

        {/* A zero-minimum column (grid-cols-1): a long email is truncated instead of widening a phone screen. */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Section variant="card" flush title="Recent registrations" actions={<Link href={adminHref("/admin/users", { data: scopeParam })} className="text-sm font-medium text-primary-strong hover:underline">All users</Link>}>
            {recent.length === 0 ? (
              <EmptyState size="compact" variant="plain" icon={UsersRoundIcon} title="No sign-ups yet" description="New accounts appear here as people register." />
            ) : (
              <ul className="divide-y">
                {recent.map((user) => (
                  <li key={user.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <Link href={`/admin/users/${user.id}` as Route} className="font-medium text-foreground hover:underline">
                        {user.fullName}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                    </div>
                    <ToneBadge tone="neutral" hideDot>
                      {user.role ? ROLE_LABELS[user.role] : "No role yet"}
                    </ToneBadge>
                    {user.onboardingComplete ? null : <ToneBadge tone="warning">Onboarding</ToneBadge>}
                    {user.isDemo ? <DemoBadge /> : null}
                    <span className="text-xs text-muted-foreground">
                      <RelativeTime date={user.createdAt} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <div className="space-y-4">
            <Section
              variant="card"
              flush
              title={`Open reports (${formatNumber(queues.reports.total)})`}
              actions={<Link href={adminHref("/admin/reports", { status: "OPEN", data: scopeParam })} className="text-sm font-medium text-primary-strong hover:underline">Review reports</Link>}
            >
              {queues.reports.items.length === 0 ? (
                <EmptyState size="compact" variant="plain" icon={FlagIcon} title="No open reports" description="Reports from members wait here until someone handles them." />
              ) : (
                <ul className="divide-y">
                  {queues.reports.items.map((report) => (
                    <li key={report.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                      <span className="font-medium text-foreground">{REPORT_TARGET_TYPE_LABELS[report.targetType]}</span>
                      <span className="text-muted-foreground">{REPORT_REASON_LABELS[report.reason]}</span>
                      {report.isDemo ? <DemoBadge /> : null}
                      <span className="ml-auto text-xs text-muted-foreground">
                        <RelativeTime date={report.createdAt} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            <Section
              variant="card"
              flush
              title={`Open disputes (${formatNumber(queues.disputes.total)})`}
              actions={<Link href={adminHref("/admin/disputes", { data: scopeParam })} className="text-sm font-medium text-primary-strong hover:underline">Review disputes</Link>}
            >
              {queues.disputes.items.length === 0 ? (
                <EmptyState size="compact" variant="plain" icon={ScaleIcon} title="No open disputes" description="Disputes raised on contracts wait here for the team." />
              ) : (
                <ul className="divide-y">
                  {queues.disputes.items.map((dispute) => (
                    <li key={dispute.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                      <Link href={`/admin/disputes/${dispute.id}` as Route} className="min-w-0 flex-1 truncate font-medium text-foreground hover:underline">
                        {dispute.contractTitle}
                      </Link>
                      <StatusBadge kind="dispute" status={dispute.status} />
                      {dispute.isDemo ? <DemoBadge /> : null}
                      <span className="text-xs text-muted-foreground">
                        <RelativeTime date={dispute.createdAt} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
        </div>
      </div>
    </>
  );
}

/** "Not applicable to sample data", with the reason. */
function NotApplicable({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-sm text-muted-foreground">
      <span className="font-medium text-foreground">{NOT_APPLICABLE}.</span> {children}
    </p>
  );
}

/**
 * LIVE (the actual figure) first; TEST beside it only while `testModeVisible`
 * (§21), labelled "Test mode" and never added to LIVE. LIVE shows ₹0 rather
 * than nothing before the first payment.
 */
function EnvironmentTotals({ totals, testModeVisible }: { totals: MoneyByEnvironment; testModeVisible: boolean }) {
  const environments = testModeVisible ? (["LIVE", "TEST"] as const) : (["LIVE"] as const);
  return (
    <dl className={cn("grid gap-4", testModeVisible && "sm:grid-cols-2")}>
      {environments.map((environment) => (
        <div key={environment} className="space-y-1 rounded-lg border p-3">
          <dt className="flex items-center gap-2">
            <StatusBadge kind="paymentEnvironment" status={environment} />
          </dt>
          <dd className="type-figure text-xl font-medium text-foreground">
            <Money amount={totals[environment].net} />
          </dd>
          {/* Each figure stays with its word, and a separator never starts a line (no-break space before it). */}
          <dd className="type-caption text-muted-foreground">
            <span className="whitespace-nowrap">{pluralize(totals[environment].payments, "payment")}</span>
            {"\u00a0· "}
            <span className="whitespace-nowrap">
              <Money amount={totals[environment].gross} /> captured
            </span>
            {"\u00a0· "}
            <span className="whitespace-nowrap">
              <Money amount={totals[environment].refunded} /> refunded
            </span>
          </dd>
          {environment === "TEST" ? (
            <dd className="type-caption text-muted-foreground">Razorpay test mode: no real money moved. Never added to live figures.</dd>
          ) : null}
        </div>
      ))}
    </dl>
  );
}
