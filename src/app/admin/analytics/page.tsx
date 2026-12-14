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
import { getAnalyticsCharts, type CountItemDTO } from "@/server/services/analytics/charts";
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
  const membersTotal = charts.activeMembersByPlan.reduce((sum, row) => sum + row.paidLive + row.paidTest + row.complimentary, 0);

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
              { value: "production", label: "Production", href: adminHref("/admin/analytics") },
              { value: "demo", label: "Demo (simulated)", href: adminHref("/admin/analytics", { scope: "demo" }) },
            ]}
          />
        }
      />
      <div className="space-y-6">
        {demo ? <DemoScopeNotice /> : null}

        <h2 className="type-title-3 text-foreground">Marketplace</h2>
        <div className="grid gap-4 xl:grid-cols-2">
          <Section variant="card" title="Sign-ups by role" description="New member accounts per month, by the role they chose." actions={simulated}>
            <ColumnChart
              title="New member sign-ups per month, stacked by role"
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
        {demo ? (
          <p className="max-w-3xl text-sm text-muted-foreground">
            Demo accounts have showcase memberships that never involve a payment, so the demo scope shows no membership revenue.
          </p>
        ) : (
          <p className="max-w-3xl text-sm text-muted-foreground">
            Revenue counts membership payments captured through Razorpay, minus refunds. Live and test-mode payments are shown
            separately and never added together. Complimentary months are not revenue.
          </p>
        )}
        <div className="grid gap-4 xl:grid-cols-2">
          {(["LIVE", "TEST"] as const).map((environment) => (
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
              <ColumnChart
                title={`Membership revenue by month, ${environment === "LIVE" ? "live" : "test mode"} payments`}
                data={charts.membershipRevenue[environment]}
                xKey="short"
                labelKey="label"
                format="money"
                series={[{ key: "amount", label: "Net revenue" }]}
              />
            </Section>
          ))}
          {(["LIVE", "TEST"] as const).map((environment) => (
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
              <ColumnChart
                title={`New and renewing membership payments by month, ${environment === "LIVE" ? "live" : "test mode"}`}
                data={charts.newVsRenewing[environment]}
                xKey="short"
                labelKey="label"
                series={[
                  { key: "newMembers", label: "New" },
                  { key: "renewals", label: "Renewing" },
                ]}
              />
            </Section>
          ))}
          <Section variant="card" title="Active members by plan" description="Memberships running today, split by how they are held." actions={simulated}>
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
                      <th scope="col" className="px-3 py-2 text-right font-medium">Paid (test)</th>
                      <th scope="col" className="py-2 pl-3 text-right font-medium">Complimentary</th>
                    </tr>
                  </thead>
                  <tbody>
                    {charts.activeMembersByPlan.map((row) => (
                      <tr key={row.plan} className="border-b last:border-b-0">
                        <th scope="row" className="py-2 pr-3 text-left font-medium text-foreground">{row.label}</th>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.paidLive)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.paidTest)}</td>
                        <td className="py-2 pl-3 text-right tabular-nums">{formatNumber(row.complimentary)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
          <Section
            variant="card"
            title="Membership status"
            description={demo ? "Demo accounts hold showcase memberships." : "Freelancers and clients by the state of their membership today."}
            actions={simulated}
          >
            {total(charts.membershipStatusMix) === 0 ? (
              <EmptyState size="compact" variant="plain" icon={BarChart3Icon} title="No members yet" description="The mix fills in as people sign up." />
            ) : (
              <BarListChart title="Members by membership status" items={toItems(charts.membershipStatusMix)} valueLabel="Members" labelHeader="Status" />
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
