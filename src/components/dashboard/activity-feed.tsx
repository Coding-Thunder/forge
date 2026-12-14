import type * as React from "react";
import Link from "next/link";
import {
  BanIcon,
  BanknoteIcon,
  CheckCheckIcon,
  CheckIcon,
  CircleCheckIcon,
  CircleSlashIcon,
  FileSignatureIcon,
  HandshakeIcon,
  HistoryIcon,
  MailIcon,
  MegaphoneIcon,
  MessageSquareQuoteIcon,
  PlayIcon,
  RotateCcwIcon,
  ScaleIcon,
  SendIcon,
  StarIcon,
  Undo2Icon,
  UploadIcon,
  WalletIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Section } from "@/components/shared/section";
import { Timeline, type TimelineItem } from "@/components/shared/timeline";
import { Badge } from "@/components/ui/badge";
import type { ActivityEventDTO, ActivityKind, DashboardSection } from "@/server/services/dashboards/types";
import { activityCopy, type DashboardRole } from "./activity-copy";
import { SectionError } from "./section-error";

const ICONS: Record<ActivityKind, LucideIcon> = {
  PROPOSAL_SUBMITTED: SendIcon,
  PROPOSAL_SHORTLISTED: StarIcon,
  PROPOSAL_REJECTED: CircleSlashIcon,
  PROPOSAL_WITHDRAWN: Undo2Icon,
  INVITATION_SENT: MailIcon,
  OFFER_SENT: FileSignatureIcon,
  OFFER_ACCEPTED: HandshakeIcon,
  OFFER_DECLINED: XIcon,
  OFFER_WITHDRAWN: Undo2Icon,
  CONTRACT_COMPLETED: CircleCheckIcon,
  CONTRACT_CANCELLED: BanIcon,
  DISPUTE_OPENED: ScaleIcon,
  CONTRACT_RESUMED: PlayIcon,
  MILESTONE_SUBMITTED: UploadIcon,
  MILESTONE_APPROVED: CheckIcon,
  MILESTONE_CHANGES_REQUESTED: RotateCcwIcon,
  PAYMENT_PAID_ON_PLATFORM: WalletIcon,
  PAYMENT_RECORDED_OFF_PLATFORM: BanknoteIcon,
  PAYMENT_CONFIRMED: CheckCheckIcon,
  REVIEW_RECEIVED: MessageSquareQuoteIcon,
  REVIEW_GIVEN: MessageSquareQuoteIcon,
  JOB_PUBLISHED: MegaphoneIcon,
};

export interface ActivityFeedProps {
  section: DashboardSection<ActivityEventDTO[]>;
  role: DashboardRole;
  /** The next step for an account without activity (a "Find work" or "Post a job" link). */
  emptyAction?: React.ReactNode;
}

function toTimelineItem(event: ActivityEventDTO, role: DashboardRole): TimelineItem {
  const copy = activityCopy(event, role);
  return {
    id: event.id,
    icon: ICONS[event.kind],
    tone: copy.tone,
    time: event.at,
    title: event.href ? (
      <Link href={event.href} className="rounded-sm hover:underline focus-visible:underline">
        {copy.title}
      </Link>
    ) : (
      copy.title
    ),
    description: (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 break-words">{copy.description}</span>
        {copy.note ? (
          <Badge variant="muted" className="font-normal">
            {copy.note}
          </Badge>
        ) : null}
      </span>
    ),
  };
}

/** The latest proposal, contract, milestone, payment and review events of the viewer, newest first. */
export function ActivityFeed({ section, role, emptyAction }: ActivityFeedProps) {
  return (
    <Section title="Recent activity" description="Your latest proposals, contracts, payments and reviews, newest first." variant="card">
      {!section.ok ? (
        <SectionError what="recent activity" />
      ) : section.data.length === 0 ? (
        <EmptyState
          variant="plain"
          size="compact"
          icon={HistoryIcon}
          title="No activity yet"
          description={
            role === "FREELANCER"
              ? "Send your first proposal. Replies from clients, offers, milestones and payments will show up here."
              : "Post your first job. Proposals, offers, milestones and payments will show up here."
          }
          action={emptyAction}
        />
      ) : (
        <Timeline items={section.data.map((event) => toTimelineItem(event, role))} />
      )}
    </Section>
  );
}
