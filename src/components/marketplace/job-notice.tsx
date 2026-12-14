import { EyeOffIcon, InfoIcon, LockIcon, ShieldAlertIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { JobDetailDTO, JobViewerStateDTO } from "@/server/services/marketplace/types";

interface Notice {
  variant: "info" | "warning" | "destructive" | "default";
  icon: LucideIcon;
  title: string;
  description: string;
}

/**
 * Why the job looks different from a normal open listing: deleted, removed
 * by moderation, under review, draft, paused, closed, filled or invite-only.
 * Only the client and admins can open the first five at all.
 */
export function jobNotices(job: JobDetailDTO, viewerState: JobViewerStateDTO): Notice[] {
  const notices: Notice[] = [];
  const privileged = viewerState.isOwner || viewerState.isAdmin;
  if (job.deleted) {
    notices.push({
      variant: "warning",
      icon: EyeOffIcon,
      title: "This job was deleted",
      description: "Freelancers can no longer see it. Only the client and admins can open this page.",
    });
  }
  if (job.moderation.status === "REMOVED") {
    notices.push({
      variant: "destructive",
      icon: ShieldAlertIcon,
      title: "Removed by moderation",
      description: job.moderation.reason
        ? `Reason: ${job.moderation.reason.replace(/[\s.]+$/, "")}. Freelancers can no longer see this job.`
        : "Freelancers can no longer see this job.",
    });
  } else if (job.moderation.status === "FLAGGED" && privileged) {
    notices.push({
      variant: "warning",
      icon: ShieldAlertIcon,
      title: "Under review",
      description: "This job was reported and is being reviewed by FORGE moderators. It stays listed meanwhile.",
    });
  }
  if (job.status === "DRAFT") {
    notices.push({
      variant: "info",
      icon: EyeOffIcon,
      title: "Draft",
      description: "This job is not published yet, so freelancers can't see it.",
    });
  } else if (job.status === "PAUSED") {
    notices.push({
      variant: "warning",
      icon: EyeOffIcon,
      title: "Paused",
      description: "Freelancers can't see or apply to this job until the client reopens it.",
    });
  } else if (job.status === "CLOSED") {
    notices.push({
      variant: "default",
      icon: InfoIcon,
      title: "Closed",
      description: "This job is no longer accepting proposals.",
    });
  } else if (job.status === "FILLED") {
    notices.push({
      variant: "default",
      icon: InfoIcon,
      title: "Filled",
      description: "The client has hired for this job, so it is no longer accepting proposals.",
    });
  }
  if (job.visibility === "INVITE_ONLY") {
    notices.push({
      variant: "info",
      icon: LockIcon,
      title: "Invite only",
      description: "Only freelancers the client invited can see and apply to this job.",
    });
  }
  return notices;
}

/** The job's notices as alerts (nothing for a normal open public job). Server-safe. */
export function JobNotices({ job, viewerState }: { job: JobDetailDTO; viewerState: JobViewerStateDTO }) {
  const notices = jobNotices(job, viewerState);
  if (notices.length === 0) return null;
  return (
    <div className="space-y-2">
      {notices.map((notice) => (
        <Alert key={notice.title} variant={notice.variant}>
          <notice.icon aria-hidden />
          <AlertTitle>{notice.title}</AlertTitle>
          <AlertDescription>{notice.description}</AlertDescription>
        </Alert>
      ))}
    </div>
  );
}
