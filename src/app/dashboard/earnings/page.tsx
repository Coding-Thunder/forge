import type { Metadata } from "next";
import { BanknoteIcon, MailWarningIcon } from "lucide-react";
import { ContractEarningsTable, FreelancerEarningsCards } from "@/components/billing/earnings-summary";
import { MilestonePaymentHistoryTable } from "@/components/billing/payment-history-table";
import { WithdrawalForm } from "@/components/billing/withdrawal-form";
import { WithdrawalHistory } from "@/components/billing/withdrawal-history";
import { KeyValueList } from "@/components/shared/key-value-list";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Section } from "@/components/shared/section";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { requireRole } from "@/server/auth/viewer";
import {
  getFreelancerEarningsSummary,
  listFreelancerContractEarnings,
  listFreelancerPaymentHistory,
} from "@/server/services/billing/earnings";
import { getFreelancerBalance, listWithdrawalsForFreelancer } from "@/server/services/billing/withdrawals";
import { getPlatformSettings } from "@/server/services/settings";

export const metadata: Metadata = { title: "Earnings" };

/**
 * Freelancer earnings (§21, §22): the five totals from
 * `getFreelancerEarningsSummary`, a per-contract breakdown, milestone
 * payments clients made through FORGE (with refunds), and withdrawals of
 * money collected through FORGE when they are switched on.
 */
export default async function FreelancerEarningsPage() {
  const viewer = await requireRole("FREELANCER");
  const [summary, contracts, payments, balance, withdrawals, settings] = await Promise.all([
    getFreelancerEarningsSummary(viewer.id),
    listFreelancerContractEarnings(viewer.id),
    listFreelancerPaymentHistory(viewer.id),
    getFreelancerBalance(viewer.id),
    listWithdrawalsForFreelancer(viewer.id),
    getPlatformSettings(),
  ]);
  const readOnly = Boolean(viewer.supportView);
  const withdrawalsEnabled = settings.features.withdrawalsEnabled;
  const showWithdrawals = withdrawalsEnabled || withdrawals.length > 0;

  return (
    <>
      <PageHeader
        title="Earnings"
        description="What your clients paid through FORGE, what you and your clients recorded as paid outside FORGE, and what is still on its way."
      />
      <div className="flex flex-col gap-10">
        <FreelancerEarningsCards summary={summary} />

        <Section title="By contract" description="The same totals per contract, newest first (your latest 50 contracts).">
          <ContractEarningsTable rows={contracts} />
        </Section>

        {payments.length > 0 ? (
          <Section
            title="Payments through FORGE"
            description="Milestones your clients paid through FORGE, newest first (the latest 50). A refunded payment no longer counts towards your earnings."
          >
            <MilestonePaymentHistoryTable rows={payments} party="freelancer" />
          </Section>
        ) : null}

        <Section
          title="Withdrawals"
          description="Money clients paid through FORGE can be withdrawn to your UPI ID or bank account. Payments made outside FORGE never pass through FORGE."
        >
          <div className="flex flex-col gap-6">
            {!withdrawalsEnabled ? (
              <Alert variant="info">
                <BanknoteIcon aria-hidden />
                <AlertTitle>Withdrawals are switched off</AlertTitle>
                <AlertDescription>
                  FORGE does not pay out collected money at the moment. Most contracts are paid directly between you and your client and
                  recorded on the contract.
                </AlertDescription>
              </Alert>
            ) : null}

            {showWithdrawals ? (
              <div className="rounded-lg border bg-card p-4 shadow-2xs">
                <KeyValueList
                  layout="grid"
                  columns={3}
                  items={[
                    { label: "Available to withdraw", value: <Money amount={balance.available} className="text-lg" /> },
                    { label: "Requested, not yet paid out", value: <Money amount={balance.pending} className="text-lg" /> },
                    { label: "Paid out to you", value: <Money amount={balance.withdrawn} className="text-lg" /> },
                  ]}
                />
              </div>
            ) : null}

            {withdrawalsEnabled ? (
              viewer.isDemo ? (
                <p className="type-caption text-muted-foreground">
                  This is a sample account in FORGE&apos;s simulated marketplace, so it can&apos;t request withdrawals.
                </p>
              ) : !viewer.emailVerified ? (
                <Alert variant="warning">
                  <MailWarningIcon aria-hidden />
                  <AlertTitle>Verify your email address to request withdrawals</AlertTitle>
                  <AlertDescription>We send payout updates to {viewer.email}. Open the link we emailed you, then come back here.</AlertDescription>
                </Alert>
              ) : readOnly ? (
                <p className="type-caption text-muted-foreground">Support view is read-only, so withdrawals cannot be requested here.</p>
              ) : balance.available > 0 ? (
                <div className="rounded-lg border bg-card p-4 shadow-2xs sm:p-6">
                  <h3 className="mb-4 type-title-4">Request a withdrawal</h3>
                  <WithdrawalForm available={balance.available} />
                </div>
              ) : (
                <p className="type-caption text-muted-foreground">
                  Nothing is available to withdraw yet. Money from milestones your clients pay through FORGE shows up here.
                </p>
              )
            ) : null}

            {showWithdrawals ? <WithdrawalHistory withdrawals={withdrawals} readOnly={readOnly} /> : null}
          </div>
        </Section>
      </div>
    </>
  );
}
