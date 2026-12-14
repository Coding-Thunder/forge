import { ScaleIcon } from "lucide-react";
import { FileLinks } from "@/components/contracts/file-links";
import { KeyValueList } from "@/components/shared/key-value-list";
import { RichTextDisplay } from "@/components/shared/rich-text-display";
import { Section } from "@/components/shared/section";
import { StatusBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { DISPUTE_REASON_LABELS, type DisputeOutcome } from "@/lib/domain/enums";
import { formatDate } from "@/lib/format";
import { DISPUTE_EVIDENCE_MAX } from "@/lib/validation/disputes";
import type { DisputeViewDTO } from "@/server/services/contracts/types";
import { AddEvidenceForm } from "./add-evidence-form";

/** What each outcome meant for the contract, as the parties read it. */
const OUTCOME_TEXT: Record<DisputeOutcome, string> = {
  RESUME_CONTRACT: "The contract was resumed.",
  COMPLETE_CONTRACT: "The contract was marked completed.",
  CANCEL_CONTRACT: "The contract was cancelled.",
};

/** The contract's open dispute (or the last one): details, evidence and the FORGE team's decision. */
export function DisputePanel({ dispute, readOnly }: { dispute: DisputeViewDTO; readOnly: boolean }) {
  const open = dispute.status === "OPEN" || dispute.status === "UNDER_REVIEW";
  return (
    <Section
      variant="card"
      title={
        <span className="flex flex-wrap items-center gap-2">
          <ScaleIcon aria-hidden className="size-4 text-muted-foreground" />
          Dispute
        </span>
      }
      actions={<StatusBadge kind="dispute" status={dispute.status} />}
      contentClassName="space-y-4"
    >
      {open ? (
        <Alert>
          <AlertTitle>{dispute.status === "UNDER_REVIEW" ? "The FORGE team is reviewing this dispute" : "Waiting for the FORGE team"}</AlertTitle>
          <AlertDescription>
            Milestone work and payments on this contract are paused until the dispute is resolved. You can still message each
            other, and both of you can add evidence.
          </AlertDescription>
        </Alert>
      ) : null}
      {dispute.resolution ? (
        <Alert>
          <AlertTitle>Resolved on {formatDate(dispute.resolution.at)}</AlertTitle>
          <AlertDescription className="space-y-1">
            <p>{OUTCOME_TEXT[dispute.resolution.outcome]}</p>
            <RichTextDisplay text={dispute.resolution.note} className="text-sm" />
          </AlertDescription>
        </Alert>
      ) : null}
      <KeyValueList
        layout="grid"
        columns={3}
        items={[
          { label: "Reason", value: DISPUTE_REASON_LABELS[dispute.reason] },
          { label: "About", value: dispute.milestone ? dispute.milestone.title : "The whole contract" },
          {
            label: "Opened",
            value: `${formatDate(dispute.createdAt)} by ${dispute.raisedByViewer ? "you" : dispute.raisedByName}`,
          },
        ]}
      />
      <div className="space-y-1.5">
        <h3 className="type-label text-muted-foreground">What happened</h3>
        <RichTextDisplay text={dispute.description} className="text-sm" />
      </div>
      <div className="space-y-2">
        <h3 className="type-label text-muted-foreground">Evidence</h3>
        {dispute.evidence.length > 0 ? (
          <FileLinks files={dispute.evidence} />
        ) : (
          <p className="text-sm text-muted-foreground">No files yet.</p>
        )}
      </div>
      {open && !readOnly ? <AddEvidenceForm disputeId={dispute.id} remaining={DISPUTE_EVIDENCE_MAX - dispute.evidence.length} /> : null}
    </Section>
  );
}
