"use client";

import { useState } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { PencilIcon } from "lucide-react";
import { useViewer } from "@/components/layout/viewer-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { ProposalFormProps } from "./proposal-form";
import { ProposalForm } from "./proposal-form";

export interface EditProposalDialogProps extends Omit<ProposalFormProps, "mode" | "onDone" | "onCancel"> {
  jobTitle: string;
  /** Open on load (the page was reached with `?edit=1`). */
  defaultOpen?: boolean;
  /** Where to go when the dialog closes, dropping `?edit=1`. */
  closeHref?: Route;
}

/** Edits a proposal the client has not acted on yet. */
export function EditProposalDialog({ jobTitle, defaultOpen = false, closeHref, ...formProps }: EditProposalDialogProps) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [open, setOpen] = useState(defaultOpen && !readOnly);

  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next && defaultOpen && closeHref) router.replace(closeHref, { scroll: false });
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" disabled={readOnly}>
          <PencilIcon data-icon="inline-start" aria-hidden />
          Edit proposal
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit your proposal</DialogTitle>
          <DialogDescription>For &ldquo;{jobTitle}&rdquo;. You can edit it until the client acts on it.</DialogDescription>
        </DialogHeader>
        <ProposalForm {...formProps} mode="edit" onDone={() => changeOpen(false)} onCancel={() => changeOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
