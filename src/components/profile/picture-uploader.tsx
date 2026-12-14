"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2Icon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { FileUpload } from "@/components/forms/file-upload";
import { useViewer } from "@/components/layout/viewer-provider";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { updateAvatarAction, updateCompanyLogoAction } from "@/server/actions/profile";

/**
 * Profile photo (AVATAR) or company logo (COMPANY_LOGO): upload replaces the
 * picture right away; "Remove" clears it. The server checks that the file is
 * the viewer's own upload for that purpose.
 */
export function PictureUploader({
  kind,
  name,
  seed,
  currentUrl,
  id,
}: {
  kind: "avatar" | "logo";
  name: string;
  seed: string;
  currentUrl: string | null;
  id?: string;
}) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [isPending, startTransition] = useTransition();
  const save = (fileId: string | null) =>
    startTransition(async () => {
      const saved =
        kind === "avatar" ? handleActionResult(await updateAvatarAction({ fileId })) : handleActionResult(await updateCompanyLogoAction({ fileId }));
      if (saved) router.refresh();
    });
  const noun = kind === "avatar" ? "photo" : "logo";

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
      <div className="relative self-start">
        <UserAvatar name={name} seed={seed} src={currentUrl} size="2xl" shape={kind === "logo" ? "square" : "circle"} />
        {isPending ? (
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-background/70">
            <Spinner aria-label={`Saving your ${noun}`} />
          </span>
        ) : null}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <FileUpload id={id} purpose={kind === "avatar" ? "AVATAR" : "COMPANY_LOGO"} value={[]} onUploaded={(file) => save(file.file)} disabled={isPending} />
        {currentUrl ? (
          <Button type="button" variant="ghost" size="sm" disabled={isPending || readOnly} onClick={() => save(null)}>
            <Trash2Icon data-icon="inline-start" aria-hidden />
            Remove {noun}
          </Button>
        ) : (
          <p className="type-caption text-muted-foreground">
            {kind === "avatar" ? "No photo yet: members see your initials." : "No logo yet: members see your initials."}
          </p>
        )}
      </div>
    </div>
  );
}
