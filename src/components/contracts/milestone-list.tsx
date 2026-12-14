import { CalendarIcon, ListChecksIcon } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Money } from "@/components/shared/money";
import { RichTextDisplay } from "@/components/shared/rich-text-display";
import { Section } from "@/components/shared/section";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDate, formatDateTime, pluralize } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { ContractPartyRole, ContractWorkspaceDTO, MilestoneDTO } from "@/server/services/contracts/types";
import { SIMULATED, paymentStatusLabel } from "./copy";
import { ExternalLinks, FileLinks } from "./file-links";
import { MilestoneActions } from "./milestone-actions";
import { MilestoneFormDialog } from "./milestone-form-dialog";

type Workspace = ContractWorkspaceDTO;

/** What is waiting on whom, in one line (null when nothing is). */
function statusHint(milestone: MilestoneDTO, workspace: Workspace): string | null {
  const { contract, viewerParty } = workspace;
  const client = workspace.client.fullName;
  const freelancer = workspace.freelancer.fullName;
  const freelancerView = viewerParty === "FREELANCER";
  if (milestone.status === "APPROVED") {
    // Payments are frozen during a dispute; demo contracts have no real payments to chase.
    if (contract.isDemo || contract.status === "DISPUTED") return null;
    const payment = milestone.payment.status;
    if (payment === "RECORDED_OFF_PLATFORM") {
      return freelancerView ? "Confirm receipt once the money reaches you." : `Waiting for ${freelancer} to confirm receipt.`;
    }
    if (payment === "UNPAID") {
      if (contract.paymentMode === "RAZORPAY") {
        return freelancerView ? `Waiting for ${client} to pay through FORGE.` : null;
      }
      return freelancerView
        ? `Waiting for ${client} to pay you directly and record the payment.`
        : `Pay ${freelancer} directly, then record the payment here.`;
    }
    return null;
  }
  if (contract.status !== "ACTIVE") return null;
  switch (milestone.status) {
    case "PENDING":
      return freelancerView ? "Start work when you begin this milestone." : `Not started. You can edit or cancel it until ${freelancer} starts.`;
    case "IN_PROGRESS":
      return freelancerView ? "Submit your work when it is ready for review." : `${freelancer} is working on this.`;
    case "SUBMITTED":
      return freelancerView ? `Waiting for ${client} to review your work.` : "Review the submission, then approve it or request changes.";
    case "CHANGES_REQUESTED":
      return freelancerView ? `${client} asked for changes. Submit the work again when they are done.` : `Waiting for ${freelancer} to submit the changes.`;
    default:
      return null;
  }
}

function Submission({ milestone }: { milestone: MilestoneDTO }) {
  const submission = milestone.submission;
  if (!submission) return null;
  return (
    <div className="space-y-2 rounded-md border bg-muted/30 p-3">
      <p className="type-caption text-muted-foreground">Submitted {formatDateTime(submission.at)}</p>
      <RichTextDisplay text={submission.note} className="text-sm" />
      <ExternalLinks links={submission.links} />
      <FileLinks files={submission.files} />
    </div>
  );
}

function History({ milestone }: { milestone: MilestoneDTO }) {
  if (milestone.revisions.length === 0) return null;
  const revisions = [...milestone.revisions].reverse();
  return (
    <details className="group rounded-md border px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        {pluralize(milestone.revisions.length, "change request")}
      </summary>
      <ol className="mt-2 space-y-3">
        {revisions.map((revision, index) => (
          <li key={`${revision.at}-${index}`} className="space-y-1 border-t pt-2 first:border-t-0 first:pt-0">
            <p className="type-caption text-muted-foreground">
              {revision.byName}, {formatDateTime(revision.at)}
            </p>
            <RichTextDisplay text={revision.note} className="text-sm" />
          </li>
        ))}
      </ol>
    </details>
  );
}

function PaymentDetails({ milestone, isDemo }: { milestone: MilestoneDTO; isDemo: boolean }) {
  const { payment } = milestone;
  if (isDemo) return null;
  const parts: string[] = [];
  if (payment.recordedAt) parts.push(`Recorded ${formatDate(payment.recordedAt)}`);
  if (payment.reference) parts.push(`reference ${payment.reference}`);
  if (payment.confirmedAt) parts.push(`receipt confirmed ${formatDate(payment.confirmedAt)}`);
  if (parts.length === 0 && payment.refunds.length === 0) return null;
  return (
    <div className="space-y-0.5">
      {parts.length > 0 ? <p className="type-caption text-muted-foreground">{parts.join(", ")}.</p> : null}
      {payment.refunds.map((refund, index) => (
        <p key={`${refund.at}-${index}`} className="type-caption text-muted-foreground">
          {refund.full
            ? `The payment of ${formatMoney(refund.amount)} through FORGE was refunded on ${formatDate(refund.at)}.`
            : `${formatMoney(refund.amount)} of the payment through FORGE was refunded on ${formatDate(refund.at)}.`}
        </p>
      ))}
    </div>
  );
}

function MilestoneCard({
  milestone,
  label,
  workspace,
  readOnly,
}: {
  milestone: MilestoneDTO;
  label: string;
  workspace: Workspace;
  readOnly: boolean;
}) {
  const { contract } = workspace;
  const cancelled = milestone.status === "CANCELLED";
  const hint = statusHint(milestone, workspace);
  return (
    <article
      id={`milestone-${milestone.id}`}
      aria-label={`${label}: ${milestone.title}`}
      className={cn("space-y-3 rounded-lg border bg-card p-4", cancelled && "bg-muted/30")}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="type-caption text-muted-foreground">{label}</p>
          <h3 className={cn("type-title-sm break-words text-foreground", cancelled && "text-muted-foreground line-through")}>
            {milestone.title}
          </h3>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="flex items-center gap-1.5">
              <Money amount={milestone.amount} />
              {contract.isDemo ? <span className="type-caption text-muted-foreground">({SIMULATED})</span> : null}
            </span>
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <CalendarIcon aria-hidden className="size-3.5" />
              {milestone.dueDate ? `Due ${formatDate(milestone.dueDate)}` : "No due date"}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <StatusBadge kind="milestone" status={milestone.status} />
          {milestone.status === "APPROVED" ? (
            <StatusBadge
              kind="milestonePayment"
              status={milestone.payment.status}
              label={paymentStatusLabel(milestone.payment.status, { isDemo: contract.isDemo })}
            />
          ) : null}
        </div>
      </div>

      {milestone.description ? <RichTextDisplay text={milestone.description} className="text-sm text-muted-foreground" /> : null}
      <Submission milestone={milestone} />
      {milestone.approval ? (
        <div className="space-y-1">
          <p className="type-caption text-muted-foreground">Approved {formatDateTime(milestone.approval.at)}</p>
          {milestone.approval.feedback ? <RichTextDisplay text={milestone.approval.feedback} className="text-sm" /> : null}
        </div>
      ) : null}
      <PaymentDetails milestone={milestone} isDemo={contract.isDemo} />
      <History milestone={milestone} />

      {hint || !readOnly ? (
        <div className="flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
          {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : <span aria-hidden />}
          {readOnly ? null : (
            <MilestoneActions
              milestone={milestone}
              party={workspace.viewerParty}
              contract={{ id: contract.id, status: contract.status, type: contract.type, paymentMode: contract.paymentMode, isDemo: contract.isDemo }}
              clientName={workspace.client.fullName}
              freelancerName={workspace.freelancer.fullName}
              paymentsConfigured={workspace.paymentsConfigured}
            />
          )}
        </div>
      ) : null}
    </article>
  );
}

function sectionDescription(workspace: Workspace): string {
  const { contract, totals, milestones } = workspace;
  const count = milestones.filter((milestone) => milestone.status !== "CANCELLED").length;
  const approved = milestones.filter((milestone) => milestone.status === "APPROVED").length;
  if (contract.type === "HOURLY") {
    return `Each milestone is a billing period at ${formatMoney(contract.amount)} an hour. ${approved} of ${pluralize(count, "period")} approved.`;
  }
  return `${approved} of ${pluralize(count, "milestone")} approved, ${formatMoney(totals.approved)} of ${formatMoney(totals.planned)}.`;
}

/** The contract's milestones with their submissions, reviews, payments and the viewer's actions. */
export function MilestoneList({ workspace, readOnly, party }: { workspace: Workspace; readOnly: boolean; party: ContractPartyRole }) {
  const { contract, milestones, can } = workspace;
  const planned = milestones.filter((milestone) => milestone.status !== "CANCELLED");
  const cancelled = milestones.filter((milestone) => milestone.status === "CANCELLED");
  const noun = contract.type === "HOURLY" ? "Billing period" : "Milestone";
  const ordered = [
    ...planned.map((milestone, index) => ({ milestone, label: `${noun} ${index + 1}` })),
    ...cancelled.map((milestone) => ({ milestone, label: `Cancelled ${noun.toLowerCase()}` })),
  ];
  return (
    <Section
      title={contract.type === "HOURLY" ? "Billing periods" : "Milestones"}
      description={sectionDescription(workspace)}
      actions={
        party === "CLIENT" && can.addMilestone && !readOnly ? (
          <MilestoneFormDialog contractId={contract.id} contractType={contract.type} freelancerName={workspace.freelancer.fullName} />
        ) : null
      }
    >
      {ordered.length === 0 ? (
        <EmptyState
          icon={ListChecksIcon}
          size="compact"
          title="No milestones"
          description={party === "CLIENT" ? "Add a milestone to plan the work." : "The client has not planned any milestones yet."}
        />
      ) : (
        <ol className="space-y-3">
          {ordered.map(({ milestone, label }) => (
            <li key={milestone.id}>
              <MilestoneCard milestone={milestone} label={label} workspace={workspace} readOnly={readOnly} />
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}
