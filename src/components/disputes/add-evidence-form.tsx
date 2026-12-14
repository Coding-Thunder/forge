"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PaperclipIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { FileUpload, type UploadedFile } from "@/components/forms/file-upload";
import { useViewer } from "@/components/layout/viewer-provider";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { pluralize } from "@/lib/format";
import { addDisputeEvidenceAction } from "@/server/actions/disputes";

/** Adds files to an open dispute (either party). */
export function AddEvidenceForm({ disputeId, remaining }: { disputeId: string; remaining: number }) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [isPending, startTransition] = useTransition();

  function submit() {
    startTransition(async () => {
      const result = await addDisputeEvidenceAction({ disputeId, evidence: files.map((file) => file.file) });
      if (handleActionResult(result)) {
        setFiles([]);
        router.refresh();
      }
    });
  }

  if (remaining <= 0) {
    return <p className="type-caption text-muted-foreground">This dispute has the most evidence files it can hold.</p>;
  }

  return (
    <div className="space-y-2">
      <p className="type-label">Add evidence</p>
      <p className="type-caption text-muted-foreground">
        You can add {pluralize(remaining, "more file")}. The other party and the FORGE team can open them.
      </p>
      <FileUpload
        purpose="DISPUTE_EVIDENCE"
        maxFiles={remaining}
        value={files}
        disabled={readOnly || isPending}
        onUploaded={(file) => setFiles((current) => [...current, file])}
        onRemove={(file) => setFiles((current) => current.filter((entry) => entry.file !== file.file))}
      />
      <div className="flex justify-end">
        <Button type="button" size="sm" onClick={submit} disabled={readOnly || isPending || files.length === 0}>
          {isPending ? <Spinner data-icon="inline-start" aria-hidden /> : <PaperclipIcon data-icon="inline-start" aria-hidden />}
          {files.length > 0 ? `Add ${pluralize(files.length, "file")}` : "Add files"}
        </Button>
      </div>
    </div>
  );
}
