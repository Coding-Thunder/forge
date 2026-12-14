import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2Icon, FileIcon, GavelIcon, HandshakeIcon, MessageSquareTextIcon, ScaleIcon } from "lucide-react";
import { DisputeNoteForm, ResolveDisputeForm, StartReviewButton } from "@/components/admin/dispute-actions";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { DemoBadge } from "@/components/shared/demo-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { KeyValueList } from "@/components/shared/key-value-list";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { RichTextDisplay } from "@/components/shared/rich-text-display";
import { Section } from "@/components/shared/section";
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { Timeline, type TimelineItem } from "@/components/shared/timeline";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { CONTRACT_TYPE_LABELS, DISPUTE_OUTCOME_LABELS, DISPUTE_REASON_LABELS, PAYMENT_MODE_LABELS } from "@/lib/domain/enums";
import { formatBytes } from "@/components/forms/upload-rules";
import { formatDate, formatDateTime } from "@/lib/format";
import { requireRole, type Viewer } from "@/server/auth/viewer";
import { NotFoundError } from "@/server/errors";
import {
  getAdminDispute,
  type AdminDisputeDetailDTO,
  type AdminDisputeMilestoneDTO,
  type AdminDisputeTimelineItemDTO,
} from "@/server/services/admin/disputes";
import type { AdminUserRefDTO } from "@/server/services/admin/shared";

export const metadata: Metadata = { title: "Dispute" };

async function loadDispute(viewer: Viewer, id: string): Promise<AdminDisputeDetailDTO> {
  try {
    return await getAdminDispute(viewer, id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}

function UserLink({ user, fallback = "Deleted account" }: { user: AdminUserRefDTO | null; fallback?: string }) {
  if (!user) return <span className="text-muted-foreground">{fallback}</span>;
  return (
    <Link href={`/admin/users/${user.id}` as Route} className="hover:underline">
      {user.fullName}
    </Link>
  );
}

const TIMELINE_ICONS = {
  dispute: ScaleIcon,
  contract: HandshakeIcon,
  note: MessageSquareTextIcon,
  resolution: GavelIcon,
} as const;

const TIMELINE_TONES = {
  dispute: "warning",
  contract: "neutral",
  note: "info",
  resolution: "success",
} as const;

function toTimelineItem(item: AdminDisputeTimelineItemDTO): TimelineItem {
  return {
    id: item.id,
    title: item.title,
    description: item.description ?? undefined,
    time: item.at,
    icon: TIMELINE_ICONS[item.kind],
    tone: TIMELINE_TONES[item.kind],
  };
}

const MILESTONE_COLUMNS: DataTableColumn<AdminDisputeMilestoneDTO>[] = [
  {
    id: "title",
    header: "Milestone",
    mobile: "title",
    cell: (milestone) => (
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-foreground">
          {milestone.order}. {milestone.title}
        </span>
        {milestone.disputed ? <ToneBadge tone="danger">Disputed</ToneBadge> : null}
      </div>
    ),
  },
  { id: "amount", header: "Amount", align: "right", cell: (milestone) => <Money amount={milestone.amount} /> },
  { id: "status", header: "Work", cell: (milestone) => <StatusBadge kind="milestone" status={milestone.status} /> },
  { id: "payment", header: "Payment", cell: (milestone) => <StatusBadge kind="milestonePayment" status={milestone.paymentStatus} /> },
  { id: "due", header: "Due", cell: (milestone) => (milestone.dueDate ? formatDate(milestone.dueDate) : "—") },
];

export default async function AdminDisputePage({ params }: PageProps<"/admin/disputes/[id]">) {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const { id } = await params;
  const dispute = await loadDispute(viewer, id);
  const open = dispute.status === "OPEN" || dispute.status === "UNDER_REVIEW";
  const actionable = open && !dispute.isDemo;

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Disputes", href: "/admin/disputes" }, { label: dispute.contract.title }]}
        eyebrow="Dispute"
        title={dispute.contract.title}
        description={DISPUTE_REASON_LABELS[dispute.reason]}
        meta={
          <>
            <StatusBadge kind="dispute" status={dispute.status} />
            {dispute.isDemo ? <DemoBadge /> : null}
            <span className="text-sm text-muted-foreground">Opened {formatDateTime(dispute.createdAt)}</span>
          </>
        }
        actions={actionable && dispute.status === "OPEN" ? <StartReviewButton disputeId={dispute.id} /> : null}
      />

      <div className="space-y-6">
        {dispute.isDemo ? (
          <Alert variant="info">
            <AlertTitle>Demo dispute</AlertTitle>
            <AlertDescription>This dispute is part of the labelled demo data. It is read-only for real staff accounts.</AlertDescription>
          </Alert>
        ) : null}
        {dispute.resolution ? (
          <Alert variant="success">
            <CheckCircle2Icon aria-hidden />
            <AlertTitle>Resolved: {DISPUTE_OUTCOME_LABELS[dispute.resolution.outcome]}</AlertTitle>
            <AlertDescription>
              <p>{dispute.resolution.note}</p>
              <p className="mt-1 text-xs">
                {dispute.resolution.by ? `By ${dispute.resolution.by.fullName}, ` : ""}
                {formatDateTime(dispute.resolution.at)}
              </p>
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-6">
            <Section variant="card" title="What was raised">
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  <UserLink user={dispute.raisedBy} /> raised this against <UserLink user={dispute.against} fallback="a deleted account" />.
                </p>
                <RichTextDisplay text={dispute.description} />
              </div>
            </Section>

            <Section variant="card" title="Evidence" description="Files the parties attached to the dispute.">
              {dispute.evidence.length === 0 ? (
                <EmptyState size="compact" variant="plain" icon={FileIcon} title="No evidence attached" description="Either party can attach files while the dispute is open." />
              ) : (
                <ul className="divide-y rounded-lg border">
                  {dispute.evidence.map((file) => (
                    <li key={file.fileId} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                      <FileIcon className="size-4 text-muted-foreground" aria-hidden />
                      <a href={file.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate font-medium text-foreground hover:underline">
                        {file.name}
                      </a>
                      <span className="text-xs text-muted-foreground">{formatBytes(file.size)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="Milestones" description="The contract's milestones; the one under dispute is marked.">
              <DataTable
                columns={MILESTONE_COLUMNS}
                rows={dispute.milestones}
                getRowKey={(milestone) => milestone.id}
                caption="Contract milestones"
                mobile="cards"
                isRowHighlighted={(milestone) => milestone.disputed}
                empty={<EmptyState size="compact" title="No milestones" description="This contract has no milestones." />}
              />
            </Section>

            <Section variant="card" title="Timeline" description="Dispute events, contract status changes and internal notes, newest first.">
              {dispute.timeline.length === 0 ? (
                <EmptyState size="compact" variant="plain" title="No events yet" description="Events appear as the dispute moves forward." />
              ) : (
                <Timeline items={dispute.timeline.map(toTimelineItem)} />
              )}
            </Section>
          </div>

          <div className="min-w-0 space-y-6">
            <Section variant="card" title="Contract">
              <KeyValueList
                items={[
                  { label: "Status", value: <StatusBadge kind="contract" status={dispute.contract.status} /> },
                  { label: "Client", value: <UserLink user={dispute.contract.client} /> },
                  { label: "Freelancer", value: <UserLink user={dispute.contract.freelancer} /> },
                  {
                    label: "Amount",
                    value: <Money amount={dispute.contract.amount} per={dispute.contract.type === "HOURLY" ? "hour" : undefined} />,
                    hint: CONTRACT_TYPE_LABELS[dispute.contract.type],
                  },
                  { label: "Payments", value: PAYMENT_MODE_LABELS[dispute.contract.paymentMode] },
                  { label: "Started", value: formatDate(dispute.contract.startDate) },
                  { label: "Deadline", value: dispute.contract.deadline ? formatDate(dispute.contract.deadline) : null },
                ]}
              />
            </Section>

            {actionable ? (
              <Section variant="card" title="Decide the outcome" description="Both parties are told the decision and your note.">
                <ResolveDisputeForm disputeId={dispute.id} />
              </Section>
            ) : null}

            <Section variant="card" title="Internal notes" description="Only staff can see these notes.">
              <div className="space-y-4">
                {actionable ? <DisputeNoteForm disputeId={dispute.id} /> : null}
                {dispute.notes.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No notes yet.</p>
                ) : (
                  <ul className="space-y-3">
                    {dispute.notes.map((note, index) => (
                      <li key={`${note.at}-${index}`} className="rounded-lg border bg-muted/30 p-3 text-sm">
                        <p className="whitespace-pre-line text-foreground">{note.body}</p>
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          {note.by?.fullName ?? "Former staff member"} · {formatDateTime(note.at)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Section>
          </div>
        </div>
      </div>
    </>
  );
}
