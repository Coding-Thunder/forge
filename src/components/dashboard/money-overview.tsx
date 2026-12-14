import Link from "next/link";
import { BanknoteIcon, HourglassIcon, ReceiptTextIcon, WalletIcon } from "lucide-react";
import { Money } from "@/components/shared/money";
import { Section } from "@/components/shared/section";
import { StatCard, StatGrid } from "@/components/shared/stat-card";
import { Button } from "@/components/ui/button";
import type { ClientSpendingSummary } from "@/server/services/billing/types";
import type { DashboardSection, FreelancerEarningsDTO } from "@/server/services/dashboards/types";
import { SectionError } from "./section-error";
import { SIMULATED_MONEY_CAPTION, SimulatedBadge } from "./simulated-badge";

/**
 * Money on the dashboards (§21, §17). Money paid through FORGE and money
 * recorded as paid outside FORGE are separate figures and never added up;
 * amounts of FORGE's simulated marketplace carry "Simulated".
 */

export function FreelancerEarningsOverview({ section }: { section: DashboardSection<FreelancerEarningsDTO> }) {
  return (
    <Section
      title="Earnings"
      description="Payments through FORGE and payments recorded outside FORGE are shown separately. FORGE never handles money paid outside it."
      actions={
        <Button asChild variant="ghost" size="sm">
          <Link href="/dashboard/earnings">View earnings</Link>
        </Button>
      }
    >
      {!section.ok ? (
        <SectionError what="earnings" />
      ) : (
        <div className="flex flex-col gap-2">
          <StatGrid className="xl:grid-cols-3">
            <StatCard
              label="Paid through FORGE"
              value={<Money amount={section.data.paidOnPlatform} />}
              hint="Milestone payments collected through Razorpay"
              icon={WalletIcon}
              badge={section.data.isDemo ? <SimulatedBadge /> : undefined}
              href="/dashboard/earnings"
            />
            <StatCard
              label="Recorded outside FORGE"
              value={<Money amount={section.data.recordedOffPlatform} />}
              hint="Clients paid you directly and you confirmed it"
              icon={BanknoteIcon}
              badge={section.data.isDemo ? <SimulatedBadge /> : undefined}
              href="/dashboard/earnings"
            />
            <StatCard
              label="Pending payments"
              value={<Money amount={section.data.pendingPayments} />}
              hint={
                <>
                  <Money amount={section.data.approvedUnpaid} /> approved and not yet paid,{" "}
                  <Money amount={section.data.awaitingConfirmation} /> waiting for your confirmation
                </>
              }
              icon={HourglassIcon}
              badge={section.data.isDemo ? <SimulatedBadge /> : undefined}
              href="/dashboard/earnings"
            />
          </StatGrid>
          {section.data.isDemo ? <p className="type-caption text-muted-foreground">{SIMULATED_MONEY_CAPTION}</p> : null}
        </div>
      )}
    </Section>
  );
}

export function ClientSpendingOverview({ section }: { section: DashboardSection<ClientSpendingSummary> }) {
  return (
    <Section
      title="Project spending"
      description="Payments through FORGE and payments you recorded as made outside FORGE are shown separately. Membership fees are not included."
      actions={
        <Button asChild variant="ghost" size="sm">
          <Link href="/client/payments">View payments</Link>
        </Button>
      }
    >
      {!section.ok ? (
        <SectionError what="project spending" />
      ) : (
        <div className="flex flex-col gap-2">
          <StatGrid className="xl:grid-cols-3">
            <StatCard
              label="Paid through FORGE"
              value={<Money amount={section.data.paidOnPlatform} />}
              hint="Milestone payments made with Razorpay"
              href="/client/payments"
              icon={WalletIcon}
              badge={section.data.isDemo ? <SimulatedBadge /> : undefined}
            />
            <StatCard
              label="Recorded as paid outside FORGE"
              value={<Money amount={section.data.recordedOffPlatform} />}
              hint="Payments you made directly and recorded on a contract"
              href="/client/payments"
              icon={ReceiptTextIcon}
              badge={section.data.isDemo ? <SimulatedBadge /> : undefined}
            />
            <StatCard
              label="Approved, not yet paid"
              value={<Money amount={section.data.approvedUnpaid} />}
              hint="Approved milestones waiting for your payment"
              href="/client/payments"
              icon={HourglassIcon}
              badge={section.data.isDemo ? <SimulatedBadge /> : undefined}
            />
          </StatGrid>
          {section.data.isDemo ? <p className="type-caption text-muted-foreground">{SIMULATED_MONEY_CAPTION}</p> : null}
        </div>
      )}
    </Section>
  );
}
