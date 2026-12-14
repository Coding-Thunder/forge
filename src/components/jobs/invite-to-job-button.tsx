import { getViewer } from "@/server/auth/viewer";
import { getInviteDialogData } from "@/server/services/invitations/read";
import { InviteToJobDialog } from "./invite-to-job-dialog";

export interface InviteToJobButtonProps {
  freelancerId: string;
  freelancerName: string;
  isDemo: boolean;
}

/**
 * "Invite to job" for a freelancer (docs/ARCHITECTURE.md §22). Renders only
 * for signed-in CLIENT members outside support view. Across data realms
 * (a real client and a sample profile, or the reverse) it shows a plain note
 * instead, because invitations can't cross them (§17).
 */
export async function InviteToJobButton({ freelancerId, freelancerName, isDemo }: InviteToJobButtonProps) {
  const viewer = await getViewer();
  if (!viewer || viewer.role !== "CLIENT" || viewer.supportView || !viewer.membership.hasAccess) return null;
  if (viewer.id === freelancerId) return null;

  if (viewer.isDemo !== isDemo) {
    return (
      <p className="type-caption max-w-xs text-muted-foreground">
        {isDemo
          ? "This is a sample profile in FORGE's simulated marketplace, so it can't receive invitations."
          : "Sample accounts can only invite sample profiles."}
      </p>
    );
  }

  const data = await getInviteDialogData(viewer, freelancerId);
  if (data.freelancerUnavailable) return null;
  return (
    <InviteToJobDialog
      freelancerId={freelancerId}
      freelancerName={freelancerName}
      jobs={data.jobs}
      emailVerified={viewer.emailVerified}
    />
  );
}
