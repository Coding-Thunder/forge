import { Timeline, type TimelineItem } from "@/components/shared/timeline";
import { statusTone } from "@/components/shared/status-badge";
import type { ProposalStatus } from "@/lib/domain/enums";
import type { ProposalStatusEventDTO } from "@/server/services/proposals/types";

type Perspective = "client" | "freelancer";

function titleFor(event: ProposalStatusEventDTO, previous: ProposalStatus | null, perspective: Perspective): string {
  switch (event.status) {
    case "SUBMITTED":
      if (previous === "SHORTLISTED") return "Moved back to review";
      if (previous === "WITHDRAWN") return perspective === "client" ? "Applied again" : "Proposal sent again";
      if (previous === "ACCEPTED") return "Back under review";
      return perspective === "client" ? "Proposal received" : "Proposal sent";
    case "SHORTLISTED":
      if (previous === "ACCEPTED") return "Contract offer ended, back on the shortlist";
      return perspective === "client" ? "Added to your shortlist" : "Shortlisted by the client";
    case "ACCEPTED":
      return "Contract offered";
    case "REJECTED":
      return perspective === "client" ? "Declined" : "Not selected";
    case "WITHDRAWN":
      return perspective === "client" ? "Withdrawn by the freelancer" : "Withdrawn";
  }
}

/** A proposal's status history, oldest first. */
export function ProposalTimeline({
  history,
  perspective,
  className,
}: {
  history: ProposalStatusEventDTO[];
  perspective: Perspective;
  className?: string;
}) {
  const items: TimelineItem[] = history.map((event, index) => ({
    id: `${event.status}-${event.at}-${index}`,
    title: titleFor(event, index > 0 ? (history[index - 1]?.status ?? null) : null, perspective),
    time: event.at,
    tone: statusTone("proposal", event.status),
  }));
  return <Timeline items={items} className={className} />;
}
