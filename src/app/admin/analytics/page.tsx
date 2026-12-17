import type { Metadata } from "next";
import { ColumnChart, BarListChart, type BarListItem } from "@/components/admin/charts";
import { adminHref } from "@/components/admin/href";
import { DemoScopeNotice } from "@/components/admin/scope-notice";
import { SegmentedLinks } from "@/components/admin/segmented-links";
import { DemoBadge } from "@/components/shared/demo-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Section } from "@/components/shared/section";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDateTime, formatNumber } from "@/lib/format";
import { requireRole } from "@/server/auth/viewer";
import {
  getAnalyticsCharts,
  type CountItemDTO,
  type MembersByPlanDTO,
  type NewVsRenewingPointDTO,
  type RevenuePointDTO,
} from "@/server/services/analytics/charts";
import type { MoneyEnvironment } from "@/server/services/analytics/overview";
import { parseAnalyticsScope } from "@/server/services/analytics/shared";
import { BarChart3Icon } from "lucide-react";

export const metadata: Metadata = { title: "Analytics" };

function toItems(items: CountItemDTO[]): BarListItem[] {
  return items.map((item) => ({ key: item.key, label: item.label, value: item.count }));
}

function total(items: CountItemDTO[]): number {
  return items.reduce((sum, item) => sum + item.count, 0);
}

export default async function AdminAnalyticsPage({ searchParams }: PageProps<"/admin/analytics">) {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const query = await searchParams;
  const scope = parseAnalyticsScope(query.scope);
  const charts = await getAnalyticsCharts(viewer, scope);
  const demo = scope === "demo";
  const simulated = demo ? <DemoBadge label="Simulated" /> : undefined;
  const { membershipRevenue, newVsRenewing, activeMembersByPlan, membershipStatusMix } = charts;

  return (
    <>
      <PageHeader
        title="Analytics"
        description={`Marketplace and membership trends, India time. Updated ${formatDateTime(charts.generatedAt)}; figures refresh every minute.`}
        actions={
          <SegmentedLinks
            label="Data shown"
            active={scope}
            options={[
              { value: "production", label: "Genuine", href: adminHref("/admin/analytics") },
              { value: "demo", label: "Sample data", href: adminHref("/admin/analytics", { scope: "demo" }) },
            ]}
          />
        }
      />
      <div className="space-y-6">
        {/* {demo ? <DemoScopeNotice /> : null} */}

        <h2 className="type-title-3 text-foreground">Marketplace</h2>
        <div className="grid gap-4 xl:grid-cols-2">
          <Section variant="card" title="Sign-ups by role" description="New accounts per month, by the role they chose." actions={simulated}>
            <ColumnChart
              title="New sign-ups per month, stacked by role"
              data={charts.usersByRole}
              xKey="short"
              labelKey="label"
              stacked
              series={[
                { key: "freelancers", label: "Freelancers" },
                { key: "clients", label: "Clients" },
                { key: "noRole", label: "No role yet" },
              ]}
            />
          </Section>
          <Section variant="card" title="Published jobs by category" description="Every job that has been published, by category." actions={simulated}>
            {total(charts.jobsByCategory) === 0 ? (
              <EmptyState size="compact" variant="plain" icon={BarChart3Icon} title="No published jobs yet" description="Categories fill in once clients publish jobs." />
            ) : (
              <BarListChart title="Published jobs by category" items={toItems(charts.jobsByCategory)} valueLabel="Jobs" labelHeader="Category" />
            )}
          </Section>
          <Section variant="card" title="Proposal funnel" description="Proposals sent, how many moved forward, and how many became completed work." actions={simulated}>
            {total(charts.proposalFunnel) === 0 ? (
              <EmptyState size="compact" variant="plain" icon={BarChart3Icon} title="No proposals yet" description="The funnel fills in once freelancers send proposals." />
            ) : (
              <BarListChart title="Proposal funnel" items={toItems(charts.proposalFunnel)} valueLabel="Count" labelHeader="Stage" />
            )}
          </Section>
          <Section variant="card" title="Contracts by status" description="Every contract, by its current status." actions={simulated}>
            {total(charts.contractsByStatus) === 0 ? (
              <EmptyState size="compact" variant="plain" icon={BarChart3Icon} title="No contracts yet" description="Contracts appear once a client hires a freelancer." />
            ) : (
              <BarListChart title="Contracts by status" items={toItems(charts.contractsByStatus)} valueLabel="Contracts" labelHeader="Status" />
            )}
          </Section>
        </div>

        <h2 className="type-title-3 text-foreground">Membership</h2>
        {membershipRevenue && newVsRenewing && activeMembersByPlan && membershipStatusMix ? (
          <MembershipCharts
            revenue={membershipRevenue}
            cohorts={newVsRenewing}
            members={activeMembersByPlan}
            mix={membershipStatusMix}
            testModeVisible={charts.testModeVisible}
          />
        ) : (
          <p className="max-w-3xl text-sm text-muted-foreground">
            Not applicable to sample data. Sample accounts never pay or hold a real membership, so membership revenue, members and
            renewals are shown for genuine accounts only.
          </p>
        )}
      </div>
    </>
  );
}

/**
 * The genuine membership charts. LIVE always; the TEST series and the "Paid
 * (test)" column only while `testModeVisible` (§21), never added to LIVE.
 * A monthly chart whose series is all zero (live revenue at launch, while
 * checkout is closed) shows an empty state, like the marketplace cards.
 */
function MembershipCharts({
  revenue,
  cohorts,
  members,
  mix,
  testModeVisible,
}: {
  revenue: Record<MoneyEnvironment, RevenuePointDTO[]>;
  cohorts: Record<MoneyEnvironment, NewVsRenewingPointDTO[]>;
  members: MembersByPlanDTO[];
  mix: CountItemDTO[];
  testModeVisible: boolean;
}) {
  const environments = testModeVisible ? (["LIVE", "TEST"] as const) : (["LIVE"] as const);
  const membersTotal = members.reduce((sum, row) => sum + row.paidLive + row.paidTest + row.complimentary, 0);
  // Net revenue can be ₹0 in every month although members paid: each payment refunded in its own month.
  const anyPayment = (environment: MoneyEnvironment) => cohorts[environment].some((point) => point.newMembers + point.renewals > 0);
  return (
    <>
      <p className="max-w-3xl text-sm text-muted-foreground">
        Revenue counts live membership payments captured through Razorpay, minus refunds. Complimentary months are not revenue.
        {testModeVisible ? " Test-mode payments are shown separately and never added to live figures." : null}
      </p>
      <div className="grid gap-4 xl:grid-cols-2">
        {environments.map((environment) => (
          <Section
            key={`revenue-${environment}`}
            variant="card"
            title={
              <span className="flex flex-wrap items-center gap-2">
                Membership revenue by month <StatusBadge kind="paymentEnvironment" status={environment} />
              </span>
            }
            description={environment === "LIVE" ? "Real payments, net of refunds." : "Razorpay test mode. No real money moved."}
          >
            {revenue[environment].every((point) => point.amount === 0) ? (
              <EmptyState
                size="compact"
                variant="plain"
                icon={BarChart3Icon}
                title={
                  anyPayment(environment)
                    ? `No net ${environment === "LIVE" ? "live" : "test-mode"} membership revenue in the last 12 months`
                    : environment === "LIVE"
                      ? "No live membership revenue yet"
                      : "No test-mode membership revenue yet"
                }
                description={
                  anyPayment(environment)
                    ? "Every payment in this period was refunded in the month it was made, so net revenue is ₹0."
                    : "Revenue appears here once members pay through Razorpay."
                }
              />
            ) : (
              <ColumnChart
                title={`Membership revenue by month, ${environment === "LIVE" ? "live" : "test mode"} payments`}
                data={revenue[environment]}
                xKey="short"
                labelKey="label"
                format="money"
                series={[{ key: "amount", label: "Net revenue" }]}
              />
            )}
          </Section>
        ))}
        {environments.map((environment) => (
          <Section
            key={`renewals-${environment}`}
            variant="card"
            title={
              <span className="flex flex-wrap items-center gap-2">
                New and renewing members <StatusBadge kind="paymentEnvironment" status={environment} />
              </span>
            }
            description="A member's first membership payment counts as new; every later payment counts as a renewal."
          >
            {cohorts[environment].every((point) => point.newMembers + point.renewals === 0) ? (
              <EmptyState
                size="compact"
                variant="plain"
                icon={BarChart3Icon}
                title={environment === "LIVE" ? "No live membership payments yet" : "No test-mode membership payments yet"}
                description="New and renewing members appear here once members pay through Razorpay."
              />
            ) : (
              <ColumnChart
                title={`New and renewing membership payments by month, ${environment === "LIVE" ? "live" : "test mode"}`}
                data={cohorts[environment]}
                xKey="short"
                labelKey="label"
                series={[
                  { key: "newMembers", label: "New" },
                  { key: "renewals", label: "Renewing" },
                ]}
              />
            )}
          </Section>
        ))}
        <Section variant="card" title="Active members by plan" description="Memberships running today, split by how they are held.">
          {membersTotal === 0 ? (
            <EmptyState size="compact" variant="plain" icon={BarChart3Icon} title="No active members" description="Members appear here once someone pays for a plan or receives complimentary access." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Active members by plan</caption>
                <thead className="text-muted-foreground">
                  <tr className="border-b">
                    <th scope="col" className="py-2 pr-3 text-left font-medium">Plan</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Paid (live)</th>
                    {testModeVisible ? <th scope="col" className="px-3 py-2 text-right font-medium">Paid (test)</th> : null}
                    <th scope="col" className="py-2 pl-3 text-right font-medium">Complimentary</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((row) => (
                    <tr key={row.plan} className="border-b last:border-b-0">
                      <th scope="row" className="py-2 pr-3 text-left font-medium text-foreground">{row.label}</th>
                      <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.paidLive)}</td>
                      {testModeVisible ? <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.paidTest)}</td> : null}
                      <td className="py-2 pl-3 text-right tabular-nums">{formatNumber(row.complimentary)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
        <Section variant="card" title="Membership status" description="Freelancers and clients by the state of their membership today.">
          {total(mix) === 0 ? (
            <EmptyState size="compact" variant="plain" icon={BarChart3Icon} title="No members yet" description="The mix fills in as people sign up." />
          ) : (
            <BarListChart title="Members by membership status" items={toItems(mix)} valueLabel="Members" labelHeader="Status" />
          )}
        </Section>
      </div>
    </>
  );
}
