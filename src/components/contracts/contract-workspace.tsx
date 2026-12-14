import type { Route } from "next";
import Link from "next/link";
import {
  CircleCheckBigIcon,
  CircleDotIcon,
  FileSignatureIcon,
  FileTextIcon,
  HandshakeIcon,
  ScaleIcon,
  Undo2Icon,
  XCircleIcon,
  type LucideIcon,
} from "lucide-react";
import { OpenDisputeDialog } from "@/components/disputes/open-dispute-dialog";
import { DisputePanel } from "@/components/disputes/dispute-panel";
import { MessageButton } from "@/components/messages/message-button";
import { ReviewPanel } from "@/components/reviews/review-panel";
import { KeyValueList } from "@/components/shared/key-value-list";
import { Money } from "@/components/shared/money";
import { RichTextDisplay } from "@/components/shared/rich-text-display";
import { Section } from "@/components/shared/section";
import { StatusBadge, type StatusTone } from "@/components/shared/status-badge";
import { Timeline, type TimelineItem } from "@/components/shared/timeline";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CONTRACT_TYPE_LABELS, type ContractStatus } from "@/lib/domain/enums";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import type { ContractEventDTO, ContractPartyDTO, ContractWorkspaceDTO } from "@/server/services/contracts/types";
import {
  AcceptOfferButton,
  CancelContractButton,
  CompleteContractButton,
  DeclineOfferButton,
  WithdrawOfferButton,
} from "./contract-actions";
import { CONTRACT_EVENT_LABELS, SIMULATED, amountLabel, contractTypeNote, paymentModeNote } from "./copy";
import { MilestoneList } from "./milestone-list";

type Workspace = ContractWorkspaceDTO;

function otherParty(workspace: Workspace): ContractPartyDTO {
  return workspace.viewerParty === "CLIENT" ? workspace.freelancer : workspace.client;
}

function openDisputeOf(workspace: Workspace) {
  const dispute = workspace.dispute;
  return dispute && (dispute.status === "OPEN" || dispute.status === "UNDER_REVIEW") ? dispute : null;
}

/** The note on the most recent status change to `status` (decline and withdrawal reasons). */
function lastNote(events: ContractEventDTO[], status: ContractStatus): string | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event?.status === status) return event.note;
  }
  return null;
}

// Header ------------------------------------------------------------------------------------------

/** Status, type and the key date, under the page title. */
export function ContractHeaderMeta({ workspace }: { workspace: Workspace }) {
  const { contract } = workspace;
  const date =
    contract.status === "COMPLETED" && contract.completedAt
      ? `Completed ${formatDate(contract.completedAt)}`
      : contract.acceptedAt
        ? `Started ${formatDate(contract.acceptedAt)}`
        : `Offer sent ${formatDate(contract.createdAt)}`;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
      <StatusBadge kind="contract" status={contract.status} />
      <span>{CONTRACT_TYPE_LABELS[contract.type]}</span>
      <span>{date}</span>
    </div>
  );
}

/** Message, proposal link, dispute and cancellation, next to the page title. */
export function ContractHeaderActions({ workspace, readOnly }: { workspace: Workspace; readOnly: boolean }) {
  const { contract, viewerParty, can } = workspace;
  const other = otherParty(workspace);
  const proposalHref =
    viewerParty === "CLIENT"
      ? `/client/jobs/${contract.jobId}?tab=applicants&proposal=${contract.proposalId}`
      : `/dashboard/applications/${contract.proposalId}`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button asChild variant="ghost">
        <Link href={proposalHref as Route}>
          <FileTextIcon data-icon="inline-start" aria-hidden />
          View proposal
        </Link>
      </Button>
      {readOnly ? null : (
        <MessageButton
          userId={other.id}
          context={{ type: "CONTRACT", contractId: contract.id, jobId: contract.jobId, proposalId: contract.proposalId }}
          label={viewerParty === "CLIENT" ? "Message freelancer" : "Message client"}
          variant="outline"
        />
      )}
      {can.openDispute && !readOnly ? (
        <OpenDisputeDialog
          contractId={contract.id}
          otherPartyName={other.fullName}
          milestones={workspace.milestones
            .filter((milestone) => milestone.status !== "CANCELLED")
            .map((milestone) => ({ id: milestone.id, title: milestone.title }))}
        />
      ) : null}
      {can.cancel && !readOnly ? (
        <CancelContractButton
          contractId={contract.id}
          party={viewerParty}
          otherPartyName={other.fullName}
          paymentMode={contract.paymentMode}
          isDemo={contract.isDemo}
          approvedUnpaid={workspace.totals.approvedUnpaid}
        />
      ) : null}
    </div>
  );
}

// Status banner -----------------------------------------------------------------------------------

function StatusBanner({ workspace, readOnly }: { workspace: Workspace; readOnly: boolean }) {
  const { contract, viewerParty, can, totals, reviews } = workspace;
  const other = otherParty(workspace);
  const isClient = viewerParty === "CLIENT";

  switch (contract.status) {
    case "PENDING_ACCEPTANCE":
      if (!isClient) {
        return (
          <Alert variant="info">
            <HandshakeIcon aria-hidden />
            <AlertTitle>{other.fullName} sent you a contract offer</AlertTitle>
            <AlertDescription className="space-y-3">
              <p>
                Sent {formatDate(contract.createdAt)}. Check the terms, amount and milestones below, then accept the offer to start the
                contract, or decline it with a reason.
              </p>
              {can.acceptOffer && !readOnly ? (
                <div className="flex flex-wrap gap-2">
                  <AcceptOfferButton contractId={contract.id} clientName={other.fullName} />
                  {can.declineOffer ? <DeclineOfferButton contractId={contract.id} clientName={other.fullName} /> : null}
                </div>
              ) : null}
            </AlertDescription>
          </Alert>
        );
      }
      return (
        <Alert variant="info">
          <HandshakeIcon aria-hidden />
          <AlertTitle>Waiting for {other.fullName} to answer your offer</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>You sent this offer on {formatDate(contract.createdAt)}. You can withdraw it until they accept it.</p>
            {can.withdrawOffer && !readOnly ? (
              <div>
                <WithdrawOfferButton contractId={contract.id} freelancerName={other.fullName} />
              </div>
            ) : null}
          </AlertDescription>
        </Alert>
      );
    case "ACTIVE":
      if (isClient && can.complete) {
        return (
          <Alert variant="success">
            <CircleCheckBigIcon aria-hidden />
            <AlertTitle>Every milestone is approved</AlertTitle>
            <AlertDescription className="space-y-3">
              <p>Complete the contract to close it. Each of you can then leave a review.</p>
              {readOnly ? null : (
                <div>
                  <CompleteContractButton contractId={contract.id} freelancerName={other.fullName} />
                </div>
              )}
            </AlertDescription>
          </Alert>
        );
      }
      return null;
    case "COMPLETED":
      return (
        <Alert variant="success">
          <CircleCheckBigIcon aria-hidden />
          <AlertTitle>Contract completed{contract.completedAt ? ` on ${formatDate(contract.completedAt)}` : ""}</AlertTitle>
          <AlertDescription>
            {can.review && reviews.windowEndsAt
              ? `Leave a review for ${other.fullName} below, until ${formatDate(reviews.windowEndsAt)}.`
              : "The work on this contract is finished."}
          </AlertDescription>
        </Alert>
      );
    case "DECLINED": {
      const reason = lastNote(workspace.events, "DECLINED");
      return (
        <Alert>
          <XCircleIcon aria-hidden />
          <AlertTitle>{isClient ? `${other.fullName} declined this offer` : "You declined this offer"}</AlertTitle>
          <AlertDescription className="space-y-1">
            {reason ? <p>Reason: {reason}</p> : null}
            {isClient ? (
              <p>
                Their proposal is back on your shortlist.{" "}
                <Link
                  href={`/client/jobs/${contract.jobId}?tab=applicants&proposal=${contract.proposalId}` as Route}
                  className="font-medium text-foreground underline underline-offset-4"
                >
                  Review the proposal
                </Link>
              </p>
            ) : null}
          </AlertDescription>
        </Alert>
      );
    }
    case "CANCELLED": {
      const cancellation = contract.cancellation;
      const withdrawn = contract.acceptedAt === null;
      const by = !cancellation
        ? null
        : cancellation.byParty === viewerParty
          ? "you"
          : cancellation.byParty
            ? cancellation.byName
            : "the FORGE team";
      const unpaid = totals.approvedUnpaid > 0 && !contract.isDemo;
      return (
        <Alert>
          {withdrawn ? <Undo2Icon aria-hidden /> : <XCircleIcon aria-hidden />}
          <AlertTitle>{withdrawn ? "Offer withdrawn" : "Contract cancelled"}</AlertTitle>
          <AlertDescription className="space-y-1">
            {cancellation ? (
              <p>
                {withdrawn ? "Withdrawn" : "Cancelled"} by {by} on {formatDate(cancellation.at)}. Reason: {cancellation.reason}
              </p>
            ) : null}
            {unpaid && contract.paymentMode === "OFF_PLATFORM" ? (
              <p>
                {isClient
                  ? `Approved milestones worth ${formatMoney(totals.approvedUnpaid)} are not settled yet. Pay ${other.fullName} directly and record each payment below.`
                  : `${other.fullName} can still record payments for approved milestones worth ${formatMoney(totals.approvedUnpaid)}.`}
              </p>
            ) : null}
            {unpaid && contract.paymentMode === "RAZORPAY" ? (
              <p>
                {isClient
                  ? `Approved milestones worth ${formatMoney(totals.approvedUnpaid)} are not paid yet. You can still pay them through FORGE below; nothing else on this contract can be paid.`
                  : `${other.fullName} can still pay approved milestones worth ${formatMoney(totals.approvedUnpaid)} through FORGE; nothing else on this contract can be paid.`}
              </p>
            ) : null}
          </AlertDescription>
        </Alert>
      );
    }
    case "DISPUTED":
      return null;
  }
}

// Side column -------------------------------------------------------------------------------------

function SummaryCard({ workspace }: { workspace: Workspace }) {
  const { contract, totals } = workspace;
  const simulated = contract.isDemo ? <span className="type-caption text-muted-foreground"> ({SIMULATED})</span> : null;
  const settledLabel = contract.isDemo
    ? "Simulated payments"
    : contract.paymentMode === "RAZORPAY"
      ? "Paid through FORGE"
      : "Recorded as paid outside FORGE";
  const typeNote = contractTypeNote(contract.type);
  return (
    <Section variant="card" title="Summary" contentClassName="space-y-4">
      <KeyValueList
        items={[
          {
            label: amountLabel(contract.type),
            value: (
              <>
                <Money amount={contract.amount} per={contract.type === "HOURLY" ? "hour" : undefined} />
                {simulated}
              </>
            ),
          },
          { label: "Type", value: CONTRACT_TYPE_LABELS[contract.type] },
          { label: "Start date", value: formatDate(contract.startDate) },
          { label: "Deadline", value: contract.deadline ? formatDate(contract.deadline) : "None set" },
          { label: "Approved", value: <Money amount={totals.approved} /> },
          { label: settledLabel, value: <Money amount={totals.settled} /> },
        ]}
      />
      <div className="space-y-2 border-t pt-3 type-caption text-muted-foreground">
        <p>{paymentModeNote(contract.paymentMode, { isDemo: contract.isDemo })}</p>
        {typeNote ? <p>{typeNote}</p> : null}
      </div>
    </Section>
  );
}

function PartyRow({ role, party, isViewer }: { role: string; party: ContractPartyDTO; isViewer: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <UserAvatar name={party.fullName} src={party.avatarUrl} seed={party.id} size="lg" />
      <div className="min-w-0 space-y-0.5">
        <p className="type-caption text-muted-foreground">{role}</p>
        <p className="truncate font-medium text-foreground">
          {party.profileHref && !isViewer ? (
            <Link href={party.profileHref as Route} className="hover:underline hover:underline-offset-4">
              {party.fullName}
            </Link>
          ) : (
            party.fullName
          )}
          {isViewer ? <span className="font-normal text-muted-foreground"> (you)</span> : null}
        </p>
        {party.subtitle ? <p className="truncate type-caption text-muted-foreground">{party.subtitle}</p> : null}
      </div>
    </div>
  );
}

function PeopleCard({ workspace }: { workspace: Workspace }) {
  return (
    <Section variant="card" title="People" contentClassName="space-y-4">
      <PartyRow role="Client" party={workspace.client} isViewer={workspace.viewerParty === "CLIENT"} />
      <PartyRow role="Freelancer" party={workspace.freelancer} isViewer={workspace.viewerParty === "FREELANCER"} />
    </Section>
  );
}

const EVENT_STYLE: Record<ContractStatus, { icon: LucideIcon; tone: StatusTone }> = {
  PENDING_ACCEPTANCE: { icon: FileSignatureIcon, tone: "neutral" },
  ACTIVE: { icon: CircleDotIcon, tone: "info" },
  COMPLETED: { icon: CircleCheckBigIcon, tone: "success" },
  CANCELLED: { icon: XCircleIcon, tone: "neutral" },
  DECLINED: { icon: XCircleIcon, tone: "neutral" },
  DISPUTED: { icon: ScaleIcon, tone: "danger" },
};

function eventTitle(event: ContractEventDTO, previous: ContractEventDTO | undefined): string {
  if (event.status === "ACTIVE") return previous?.status === "DISPUTED" ? "Contract resumed" : "Offer accepted";
  if (event.status === "CANCELLED" && previous?.status === "PENDING_ACCEPTANCE") return "Offer withdrawn";
  return CONTRACT_EVENT_LABELS[event.status];
}

function ActivityCard({ workspace }: { workspace: Workspace }) {
  const { events } = workspace;
  const items: TimelineItem[] = events
    .map((event, index) => {
      const style = EVENT_STYLE[event.status];
      const by = event.byName ? `By ${event.byName}.` : null;
      return {
        id: event.id,
        title: eventTitle(event, events[index - 1]),
        time: event.at,
        icon: style.icon,
        tone: style.tone,
        description:
          by || event.note ? (
            <span className="block space-y-0.5 type-caption">
              {by ? <span className="block">{by}</span> : null}
              {event.note ? <span className="block break-words">{event.note}</span> : null}
            </span>
          ) : undefined,
      };
    })
    .reverse();
  return (
    <Section variant="card" title="Activity">
      {items.length > 0 ? <Timeline items={items} /> : <p className="text-sm text-muted-foreground">No activity yet.</p>}
    </Section>
  );
}

// Workspace ---------------------------------------------------------------------------------------

/**
 * A contract for one of its parties (F5): status and next step, the open
 * dispute, milestones with their actions, reviews and terms, with the
 * summary, people and activity alongside. Read-only in a support view.
 */
export function ContractWorkspace({ workspace, readOnly }: { workspace: Workspace; readOnly: boolean }) {
  const { contract } = workspace;
  const openDispute = openDisputeOf(workspace);
  const pastDispute = workspace.dispute && !openDispute ? workspace.dispute : null;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-6">
        <StatusBanner workspace={workspace} readOnly={readOnly} />
        {openDispute ? <DisputePanel dispute={openDispute} readOnly={readOnly} /> : null}
        <MilestoneList workspace={workspace} readOnly={readOnly} party={workspace.viewerParty} />
        <ReviewPanel workspace={workspace} />
        <Section title="Terms">
          <div className="rounded-lg border bg-card p-4">
            <RichTextDisplay text={contract.terms} className="text-sm" />
          </div>
        </Section>
        {pastDispute ? <DisputePanel dispute={pastDispute} readOnly /> : null}
      </div>
      <aside aria-label="Contract details" className="min-w-0 space-y-6">
        <SummaryCard workspace={workspace} />
        <PeopleCard workspace={workspace} />
        <ActivityCard workspace={workspace} />
      </aside>
    </div>
  );
}
