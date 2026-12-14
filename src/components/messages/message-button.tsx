"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { MessageSquareIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { useViewer } from "@/components/layout/viewer-provider";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { ConversationContextType } from "@/lib/domain/enums";
import { startConversationAction } from "@/server/actions/messages";

export interface MessageButtonProps {
  /** The member to talk to. */
  userId: string;
  /** What the conversation is about; the server checks that both people belong to it. */
  context: { type: ConversationContextType; jobId?: string; proposalId?: string; contractId?: string };
  label?: string;
  variant?: "default" | "outline" | "secondary" | "ghost";
  className?: string;
}

/**
 * Opens the conversation with a member (docs/ARCHITECTURE.md §22): calls
 * `startConversationAction`, which finds or creates it, then navigates to
 * the messages page with that conversation open. Visitors are sent to sign
 * in first; staff accounts see nothing; support view keeps it disabled.
 */
export function MessageButton({ userId, context, label = "Message", variant = "outline", className }: MessageButtonProps) {
  const router = useRouter();
  const { viewer, readOnly } = useViewer();
  const [pending, startTransition] = useTransition();

  if (viewer && viewer.role !== "CLIENT" && viewer.role !== "FREELANCER") return null;

  function open() {
    if (!viewer) {
      const next = `${window.location.pathname}${window.location.search}`;
      router.push(`/login?next=${encodeURIComponent(next)}` as Route);
      return;
    }
    startTransition(async () => {
      const result = await startConversationAction({
        userId,
        context: {
          type: context.type,
          ...(context.jobId ? { jobId: context.jobId } : {}),
          ...(context.proposalId ? { proposalId: context.proposalId } : {}),
          ...(context.contractId ? { contractId: context.contractId } : {}),
        },
      });
      if (handleActionResult(result, { success: false })) router.push(result.data.href);
    });
  }

  return (
    <Button
      type="button"
      variant={variant}
      className={className}
      onClick={open}
      disabled={pending || readOnly}
      aria-busy={pending || undefined}
      title={readOnly ? "Support view is read-only" : undefined}
    >
      {pending ? <Spinner data-icon="inline-start" aria-hidden /> : <MessageSquareIcon data-icon="inline-start" aria-hidden />}
      {label}
    </Button>
  );
}
