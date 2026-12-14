"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, XIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { toRoute } from "@/components/layout/nav";
import { useViewer } from "@/components/layout/viewer-provider";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { respondToInvitationAction } from "@/server/actions/invitations";

export interface InvitationActionsProps {
  invitationId: string;
  jobTitle: string;
  clientName: string;
  /** The job still takes proposals; otherwise only declining is offered. */
  canAccept: boolean;
}

/** Accept (continue to the apply page) or decline (the client is told) a pending invitation. */
export function InvitationActions({ invitationId, jobTitle, clientName, canAccept }: InvitationActionsProps) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [isPending, startTransition] = useTransition();

  function accept() {
    startTransition(async () => {
      const result = await respondToInvitationAction({ invitationId, response: "ACCEPT" });
      if (!handleActionResult(result, { success: false })) return;
      if (result.data.applyHref) router.push(toRoute(result.data.applyHref));
      else router.refresh();
    });
  }

  async function decline(): Promise<boolean> {
    const result = await respondToInvitationAction({ invitationId, response: "DECLINE" });
    if (!handleActionResult(result)) return false;
    router.refresh();
    return true;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ConfirmDialog
        trigger={
          <Button type="button" variant="ghost" disabled={readOnly || isPending}>
            <XIcon data-icon="inline-start" aria-hidden />
            Decline
          </Button>
        }
        title="Decline this invitation?"
        description={`${clientName} is told you declined the invitation to "${jobTitle}".`}
        confirmLabel="Decline invitation"
        onConfirm={decline}
      />
      {canAccept ? (
        <Button type="button" disabled={readOnly || isPending} onClick={accept}>
          {isPending ? <Spinner data-icon="inline-start" aria-hidden /> : <CheckIcon data-icon="inline-start" aria-hidden />}
          Accept and apply
        </Button>
      ) : null}
    </div>
  );
}
