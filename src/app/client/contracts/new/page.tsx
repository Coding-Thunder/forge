import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EyeOffIcon, FileSearchIcon, FileSignatureIcon, MailWarningIcon } from "lucide-react";
import { paymentModeNote, termsTemplate } from "@/components/contracts/copy";
import { HireForm } from "@/components/contracts/hire-form";
import { toRoute } from "@/components/layout/nav";
import { EmptyState } from "@/components/shared/empty-state";
import { KeyValueList } from "@/components/shared/key-value-list";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { RichTextDisplay } from "@/components/shared/rich-text-display";
import { Section } from "@/components/shared/section";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PROPOSAL_STATUS_LABELS } from "@/lib/domain/enums";
import { pluralize, toIstDateInputValue } from "@/lib/format";
import { rupeesInputFromMinor } from "@/lib/forms";
import { formatMoney } from "@/lib/money";
import { searchParamObjectId } from "@/lib/validation/common";
import { CONTRACT_TITLE_MAX, type CreateContractFormValues } from "@/lib/validation/contracts";
import { isActor, requireRole } from "@/server/auth/viewer";
import { NotFoundError } from "@/server/errors";
import { getProposalForHire } from "@/server/services/proposals/service";
import type { ProposalHireDTO } from "@/server/services/proposals/types";
import { getPlatformSettings } from "@/server/services/settings";

export const metadata: Metadata = { title: "Send a contract offer" };

const DAY_MS = 24 * 60 * 60 * 1000;

/** The hire form prefilled from the proposal: the bid, the delivery time and a first milestone plan. */
function hireDefaults(hire: ProposalHireDTO, now: Date): CreateContractFormValues {
  const type = hire.job.budgetType;
  const amount = hire.proposal.bidType === type ? rupeesInputFromMinor(hire.proposal.bidAmount) : "";
  const deadline =
    type === "FIXED" && hire.proposal.deliveryDays > 0 ? toIstDateInputValue(now.getTime() + hire.proposal.deliveryDays * DAY_MS) : "";
  return {
    proposalId: hire.proposal.id,
    title: hire.job.title.slice(0, CONTRACT_TITLE_MAX),
    terms: termsTemplate({ jobTitle: hire.job.title, freelancerName: hire.freelancer.fullName, type }),
    type,
    amount,
    startDate: toIstDateInputValue(now),
    deadline,
    milestones:
      type === "FIXED"
        ? [{ title: "Project delivery", description: "", amount, dueDate: deadline }]
        : [{ title: "Week 1", description: "", amount: "", dueDate: "" }],
  };
}

function Header({ description }: { description?: string }) {
  return (
    <PageHeader
      title="Send a contract offer"
      description={description}
      breadcrumbs={[{ label: "Contracts", href: toRoute("/client/contracts") }, { label: "New offer" }]}
    />
  );
}

export default async function NewContractPage({ searchParams }: PageProps<"/client/contracts/new">) {
  const viewer = await requireRole("CLIENT");
  const query = await searchParams;
  const proposalId = searchParamObjectId(query.proposal);

  if (!proposalId) {
    return (
      <>
        <Header />
        <EmptyState
          icon={FileSearchIcon}
          title="Choose a proposal first"
          description="Open an applicant's proposal and choose Hire to send them a contract offer."
          action={
            <Button asChild>
              <Link href={toRoute("/client/applications")}>Review applicants</Link>
            </Button>
          }
        />
      </>
    );
  }

  if (!isActor(viewer)) {
    return (
      <>
        <Header />
        <EmptyState
          icon={EyeOffIcon}
          title="Not available in support view"
          description="Sending a contract offer changes data, so this form is not shown during a support view."
          action={
            <Button asChild variant="outline">
              <Link href={toRoute("/client/contracts")}>View contracts</Link>
            </Button>
          }
        />
      </>
    );
  }

  const hire = await getProposalForHire(viewer, proposalId).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const proposalHref = toRoute(`/client/jobs/${hire.job.id}?tab=applicants&proposal=${hire.proposal.id}`);
  const backToProposal = (
    <Button asChild variant="outline">
      <Link href={proposalHref}>Back to the proposal</Link>
    </Button>
  );

  if (hire.proposal.status === "ACCEPTED") {
    return (
      <>
        <Header />
        <EmptyState
          icon={FileSignatureIcon}
          title="You already sent an offer for this proposal"
          description={`Your offer to ${hire.freelancer.fullName} is with your contracts. Withdraw it there if you want to change the terms.`}
          action={
            <Button asChild>
              <Link href={toRoute("/client/contracts?tab=offers")}>View offers</Link>
            </Button>
          }
        />
      </>
    );
  }
  if (hire.proposal.status !== "SUBMITTED" && hire.proposal.status !== "SHORTLISTED") {
    return (
      <>
        <Header />
        <EmptyState
          icon={FileSearchIcon}
          title="This proposal can't be hired"
          description={`It is ${PROPOSAL_STATUS_LABELS[hire.proposal.status].toLowerCase()}. Choose another applicant for "${hire.job.title}".`}
          action={backToProposal}
        />
      </>
    );
  }
  if (hire.isDemo !== viewer.isDemo) {
    return (
      <>
        <Header />
        <EmptyState
          icon={EyeOffIcon}
          title="This is a sample proposal"
          description="Sample proposals in FORGE's simulated marketplace can't be hired from a real account."
          action={backToProposal}
        />
      </>
    );
  }

  const settings = await getPlatformSettings();
  const paymentMode = settings.features.milestonePaymentsMode;
  const now = new Date();
  const hourly = hire.job.budgetType === "HOURLY";
  const bid = `${formatMoney(hire.proposal.bidAmount)}${hire.proposal.bidType === "HOURLY" ? " an hour" : ""}`;
  const freelancer = hire.freelancer;
  const profileHref = freelancer.username ? (`/freelancers/${encodeURIComponent(freelancer.username)}` as Route) : null;

  return (
    <>
      <Header description={`To ${freelancer.fullName}, for "${hire.job.title}". They can accept or decline it.`} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          {viewer.emailVerified ? null : (
            <Alert variant="warning">
              <MailWarningIcon aria-hidden />
              <AlertTitle>Verify your email address first</AlertTitle>
              <AlertDescription>
                <p>
                  Contract offers need a verified email address.{" "}
                  <Link href={toRoute("/verify-email")} className="font-medium text-foreground underline underline-offset-4">
                    Verify your email
                  </Link>
                </p>
              </AlertDescription>
            </Alert>
          )}
          <HireForm
            defaults={hireDefaults(hire, now)}
            type={hire.job.budgetType}
            freelancerName={freelancer.fullName}
            bidText={`Their bid: ${bid}, delivery in ${pluralize(hire.proposal.deliveryDays, "day")}.`}
            today={toIstDateInputValue(now)}
            cancelHref={proposalHref}
          />
        </div>
        <aside aria-label="About this hire" className="min-w-0 space-y-4">
          <Section variant="card" title="Freelancer">
            <div className="flex items-start gap-3">
              <UserAvatar name={freelancer.fullName} src={freelancer.avatarUrl} seed={freelancer.id} size="lg" />
              <div className="min-w-0 space-y-0.5">
                <p className="truncate font-medium">
                  {profileHref ? (
                    <Link href={profileHref} className="hover:underline hover:underline-offset-4">
                      {freelancer.fullName}
                    </Link>
                  ) : (
                    freelancer.fullName
                  )}
                </p>
                {freelancer.headline ? <p className="type-caption text-muted-foreground">{freelancer.headline}</p> : null}
              </div>
            </div>
          </Section>
          <Section variant="card" title="Their proposal" contentClassName="space-y-3">
            <KeyValueList
              items={[
                {
                  label: hire.proposal.bidType === "HOURLY" ? "Hourly rate" : "Bid",
                  value: <Money amount={hire.proposal.bidAmount} per={hire.proposal.bidType === "HOURLY" ? "hour" : undefined} />,
                },
                { label: "Delivery", value: pluralize(hire.proposal.deliveryDays, "day") },
              ]}
            />
            <RichTextDisplay text={hire.proposal.coverLetter} clamp={6} className="text-sm text-muted-foreground" />
            <Link href={proposalHref} className="text-sm font-medium underline underline-offset-4">
              Read the full proposal
            </Link>
          </Section>
          <Section variant="card" title="Payments">
            <p className="text-sm text-muted-foreground">{paymentModeNote(paymentMode, { isDemo: hire.isDemo })}</p>
            {hourly ? (
              <p className="mt-2 text-sm text-muted-foreground">
                Hourly contracts are billed in periods: each milestone you add is one billing period.
              </p>
            ) : null}
          </Section>
          <Section variant="card" title="What happens next">
            <ol className="list-decimal space-y-1.5 pl-4 text-sm text-muted-foreground">
              <li>{freelancer.fullName} accepts or declines the offer.</li>
              <li>Once accepted, they work through the milestones and submit each one.</li>
              <li>You approve each milestone or ask for changes, then settle it.</li>
              <li>When every milestone is approved, you complete the contract and you both leave reviews.</li>
            </ol>
          </Section>
        </aside>
      </div>
    </>
  );
}
