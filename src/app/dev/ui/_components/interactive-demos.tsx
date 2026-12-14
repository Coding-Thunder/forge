"use client";

import { Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";

/** ConfirmDialog examples (client-only callbacks). */
export function ConfirmDialogDemo() {
  return (
    <div className="flex flex-wrap gap-2">
      <ConfirmDialog
        trigger={
          <Button variant="outline">
            <Trash2Icon data-icon="inline-start" aria-hidden />
            Withdraw proposal
          </Button>
        }
        title="Withdraw this proposal?"
        description="The client will no longer see it. You can send a new proposal while the job is open."
        confirmLabel="Withdraw proposal"
        destructive
        onConfirm={async () => {
          await new Promise((resolve) => window.setTimeout(resolve, 600));
          toast.success("Style guide: the confirm callback ran");
        }}
      />
      <ConfirmDialog
        trigger={<Button variant="outline">Reset demo data</Button>}
        title="Reset all demo data?"
        description="Every record marked Demo is deleted. Real accounts and payments are not touched."
        confirmLabel="Reset demo data"
        confirmText="RESET DEMO"
        destructive
        onConfirm={() => {
          toast.success("Style guide: confirmed after typing the phrase");
        }}
      />
      <ConfirmDialog
        trigger={<Button variant="secondary">Mark milestone approved</Button>}
        title="Approve this milestone?"
        description="The freelancer is told the work is accepted and the milestone moves to payment."
        confirmLabel="Approve milestone"
        onConfirm={() => {
          toast.success("Style guide: approved");
        }}
      />
    </div>
  );
}

/** Toast examples. */
export function ToastDemo() {
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={() => toast.success("Proposal sent", { description: "The client has been notified." })}>
        Success toast
      </Button>
      <Button variant="outline" onClick={() => toast.error("This job is no longer accepting proposals.")}>
        Error toast
      </Button>
      <Button variant="outline" onClick={() => toast.info("Payments run in test mode on this server.")}>
        Info toast
      </Button>
      <Button variant="outline" onClick={() => toast.warning("Your membership ends in 3 days.")}>
        Warning toast
      </Button>
    </div>
  );
}
