import Link from "next/link";
import { BanknoteIcon, HourglassIcon, ReceiptTextIcon, WalletIcon } from "lucide-react";
import { SAMPLE_AMOUNTS_NOTE } from "@/components/marketplace/sample-copy";
import { Money } from "@/components/shared/money";
import { Section } from "@/components/shared/section";
import { StatCard, StatGrid } from "@/components/shared/stat-card";
import { Button } from "@/components/ui/button";
import type { ClientSpendingSummary } from "@/server/services/billing/types";
import type { DashboardSection, FreelancerEarningsDTO } from "@/server/services/dashboards/types";
import { SectionError } from "./section-error";

/**
 * Money on the dashboards (§21, §17). Money paid through FORGE and money
 * recorded as paid outside FORGE are separate figures and never added up.
 * A sample account's amounts carry the "Sample amounts" caption under the
 * cards: each card is a link, and the "Sample" label never goes inside one.
 */

/** The header link's text lines up with the cards: under the title on phones, at the right from sm up. */
const ALIGNED_LINK = "-ml-2.5 sm:ml-0 sm:-mr-2.5";

export function FreelancerEarningsOverview({ section }: { section: DashboardSection<FreelancerEarningsDTO> }) {
  return (
    <Section
      title="Earnings"
      description="Payments through FORGE and payments recorded outside FORGE are shown separately. FORGE never handles money paid outside it."
      actions={
        <Button asChild variant="ghost" size="sm" className={ALIGNED_LINK}>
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
              href="/dashboard/earnings"
            />
            <StatCard
              label="Recorded outside FORGE"
              value={<Money amount={section.data.recordedOffPlatform} />}
              hint="Clients paid you directly and you confirmed it"
              icon={BanknoteIcon}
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
              href="/dashboard/earnings"
            />
          </StatGrid>
          {section.data.isDemo ? <p className="type-caption text-muted-foreground">{SAMPLE_AMOUNTS_NOTE}</p> : null}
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
        <Button asChild variant="ghost" size="sm" className={ALIGNED_LINK}>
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
            />
            <StatCard
              label="Recorded as paid outside FORGE"
              value={<Money amount={section.data.recordedOffPlatform} />}
              hint="Payments you made directly and recorded on a contract"
              href="/client/payments"
              icon={ReceiptTextIcon}
            />
            <StatCard
              label="Approved, not yet paid"
              value={<Money amount={section.data.approvedUnpaid} />}
              hint="Approved milestones waiting for your payment"
              href="/client/payments"
              icon={HourglassIcon}
            />
          </StatGrid>
          {section.data.isDemo ? <p className="type-caption text-muted-foreground">{SAMPLE_AMOUNTS_NOTE}</p> : null}
        </div>
      )}
    </Section>
  );
}
