"use client";

import { useState } from "react";
import type { Route } from "next";
import { FileUpload, type UploadedFile } from "@/components/forms/file-upload";
import { SkipStepButton, StepFooter, useStepNavigation } from "@/components/onboarding/step-controls";
import { useViewer } from "@/components/layout/viewer-provider";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { OnboardingRole } from "@/lib/validation/onboarding";
import { savePictureAction } from "@/server/actions/onboarding";

function PictureSlot({
  id,
  title,
  description,
  name,
  seed,
  currentUrl,
  uploaded,
  shape,
  purpose,
  onChange,
}: {
  id: string;
  title: string;
  description: string;
  name: string;
  seed: string;
  currentUrl: string | null;
  uploaded: UploadedFile | null;
  shape: "circle" | "square";
  purpose: "AVATAR" | "COMPANY_LOGO";
  onChange: (file: UploadedFile | null) => void;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-4 rounded-lg border p-4 sm:flex-row sm:items-start">
      <UserAvatar name={name} seed={seed} src={uploaded?.url ?? currentUrl} size="2xl" shape={shape} />
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <h2 id={`${id}-title`} className="type-label text-foreground">
            {title}
          </h2>
          <p className="type-caption text-muted-foreground">{description}</p>
        </div>
        <FileUpload
          id={id}
          purpose={purpose}
          value={uploaded ? [uploaded] : []}
          onUploaded={(file) => onChange(file)}
          onRemove={() => onChange(null)}
        />
        {currentUrl && !uploaded ? <p className="type-caption text-muted-foreground">Your current picture stays unless you upload a new one.</p> : null}
      </div>
    </section>
  );
}

/** Step 6: a profile photo (freelancers) or a company logo plus an optional photo (clients). Skippable. */
export function PictureStep({
  role,
  name,
  userId,
  avatarUrl,
  logoUrl,
  companyName,
  backHref,
}: {
  role: OnboardingRole;
  name: string;
  userId: string;
  avatarUrl: string | null;
  logoUrl: string | null;
  companyName: string;
  backHref: Route | null;
}) {
  const [avatar, setAvatar] = useState<UploadedFile | null>(null);
  const [logo, setLogo] = useState<UploadedFile | null>(null);
  const { run, isPending } = useStepNavigation();
  const { readOnly } = useViewer();
  const isClient = role === "CLIENT";

  return (
    <div className="space-y-5">
      {isClient ? (
        <PictureSlot
          id="company-logo"
          title="Company logo"
          description="Square images work best. It appears on your jobs and company profile."
          name={companyName || name}
          seed={`${userId}-logo`}
          currentUrl={logoUrl}
          uploaded={logo}
          shape="square"
          purpose="COMPANY_LOGO"
          onChange={setLogo}
        />
      ) : null}
      <PictureSlot
        id="profile-photo"
        title={isClient ? "Your photo (optional)" : "Profile photo"}
        description={
          isClient
            ? "Shown next to your name in messages and contracts."
            : "A clear, friendly photo of your face. It appears on your profile and proposals."
        }
        name={name}
        seed={userId}
        currentUrl={avatarUrl}
        uploaded={avatar}
        shape="circle"
        purpose="AVATAR"
        onChange={setAvatar}
      />
      <StepFooter backHref={backHref}>
        <SkipStepButton step={6} />
        <Button
          type="button"
          disabled={isPending || readOnly}
          aria-busy={isPending || undefined}
          onClick={() => run(() => savePictureAction({ avatarFileId: avatar?.file ?? null, logoFileId: logo?.file ?? null }))}
        >
          {isPending ? <Spinner data-icon="inline-start" aria-hidden /> : null}
          Continue
        </Button>
      </StepFooter>
    </div>
  );
}
