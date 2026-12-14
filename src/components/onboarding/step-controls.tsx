"use client";

import { useTransition } from "react";
import type * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { useViewer } from "@/components/layout/viewer-provider";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { ActionResultLike } from "@/lib/forms";
import { confirmMembershipStepAction, confirmReviewAction, skipStepAction } from "@/server/actions/onboarding";

/** Moves to the step the server answered with (`{ redirectTo }`), after the usual success or error feedback. */
export function useStepNavigation() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const run = (task: () => Promise<ActionResultLike<{ redirectTo: Route }>>) =>
    startTransition(async () => {
      const result = await task();
      if (handleActionResult(result, { success: false })) {
        router.push(result.data.redirectTo);
        router.refresh();
      }
    });
  return { run, isPending };
}

/** Back (to the previous step) on the left, the step's own buttons on the right; stacked on phones. */
export function StepFooter({ backHref, children }: { backHref: Route | null; children: React.ReactNode }) {
  return (
    <div className="flex flex-col-reverse gap-3 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
      {backHref ? (
        <Button asChild variant="ghost" className="sm:w-auto">
          <Link href={backHref}>
            <ArrowLeftIcon data-icon="inline-start" aria-hidden />
            Back
          </Link>
        </Button>
      ) : (
        <span aria-hidden />
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">{children}</div>
    </div>
  );
}

function PendingContent({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <>
      {pending ? <Spinner data-icon="inline-start" aria-hidden /> : null}
      {children}
    </>
  );
}

/** "Continue" on steps without input: the review (8) and the membership step once access is active (9). */
export function ConfirmStepButton({ step, label = "Continue" }: { step: "review" | "membership"; label?: string }) {
  const { run, isPending } = useStepNavigation();
  const { readOnly } = useViewer();
  return (
    <Button
      type="button"
      disabled={isPending || readOnly}
      aria-busy={isPending || undefined}
      onClick={() => run(() => (step === "review" ? confirmReviewAction({}) : confirmMembershipStepAction({})))}
    >
      <PendingContent pending={isPending}>{label}</PendingContent>
    </Button>
  );
}

/** "Skip for now" on the optional steps (6: picture, 7: portfolio or hiring preferences). */
export function SkipStepButton({ step }: { step: 6 | 7 }) {
  const { run, isPending } = useStepNavigation();
  const { readOnly } = useViewer();
  return (
    <Button
      type="button"
      variant="outline"
      disabled={isPending || readOnly}
      aria-busy={isPending || undefined}
      onClick={() => run(() => skipStepAction({ step }))}
    >
      <PendingContent pending={isPending}>Skip for now</PendingContent>
    </Button>
  );
}
