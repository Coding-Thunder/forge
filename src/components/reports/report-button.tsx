"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { FlagIcon } from "lucide-react";
import { useForm } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { RadioGroupField, TextareaField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { membershipHref, toRoute } from "@/components/layout/nav";
import { useViewer } from "@/components/layout/viewer-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { REPORT_REASON_LABELS, REPORT_REASONS, type ReportTargetType } from "@/lib/domain/enums";
import { cn } from "@/lib/utils";
import {
  REPORT_DETAILS_MAX,
  createReportSchema,
  type CreateReportInput,
  type CreateReportValues,
} from "@/lib/validation/reports";
import { createReportAction } from "@/server/actions/reports";

export interface ReportButtonProps {
  targetType: ReportTargetType;
  targetId: string;
  variant?: "icon" | "text";
  className?: string;
}

const TARGET_NOUN: Record<ReportTargetType, string> = {
  USER: "member",
  JOB: "job",
  PROPOSAL: "proposal",
  MESSAGE: "message",
  REVIEW: "review",
};

const REASON_OPTIONS = REPORT_REASONS.map((reason) => ({ value: reason, label: REPORT_REASON_LABELS[reason] }));

/**
 * "Report" control for a user, job, proposal, message or review
 * (docs/ARCHITECTURE.md §22). Opens a dialog with a reason and optional
 * details and sends `createReportAction`. Visitors get a sign-in link,
 * members without access a membership link (§18); admins and the member's
 * own profile see nothing. Disabled in a support view.
 */
export function ReportButton({ targetType, targetId, variant = "text", className }: ReportButtonProps) {
  const pathname = usePathname();
  const { viewer, readOnly } = useViewer();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const noun = TARGET_NOUN[targetType];
  const defaults: CreateReportInput = { targetType, targetId, reason: "SPAM", details: "" };
  const form = useForm<CreateReportInput, unknown, CreateReportValues>({
    resolver: zodResolver(createReportSchema),
    defaultValues: defaults,
  });

  if (viewer && viewer.role !== "CLIENT" && viewer.role !== "FREELANCER") return null;
  if (viewer && targetType === "USER" && viewer.id === targetId) return null;

  const label = `Report this ${noun}`;
  const trigger = (content: ReactNode) =>
    variant === "icon" ? (
      <Tooltip>
        <TooltipTrigger asChild>{content}</TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    ) : (
      content
    );
  const buttonProps = {
    variant: "ghost" as const,
    size: variant === "icon" ? ("icon-sm" as const) : ("sm" as const),
    className: cn(variant === "text" && "text-muted-foreground", className),
    "aria-label": variant === "icon" ? label : undefined,
  };
  const body =
    variant === "icon" ? (
      <FlagIcon aria-hidden />
    ) : (
      <>
        <FlagIcon data-icon="inline-start" aria-hidden />
        Report
      </>
    );

  const next = pathname || "/";
  if (!viewer) {
    return trigger(
      <Button asChild {...buttonProps}>
        <Link href={toRoute(`/login?next=${encodeURIComponent(next)}`)}>{body}</Link>
      </Button>,
    );
  }
  if (!viewer.membership.hasAccess) {
    return trigger(
      <Button asChild {...buttonProps}>
        <Link href={membershipHref(next)}>{body}</Link>
      </Button>,
    );
  }

  const onValid = () =>
    startTransition(async () => {
      const result = await createReportAction(form.getValues());
      if (handleActionResult(result, { form })) {
        setOpen(false);
        form.reset(defaults);
      }
    });

  return (
    <>
      {trigger(
        <Button
          type="button"
          {...buttonProps}
          disabled={readOnly}
          onClick={() => {
            form.reset(defaults);
            setOpen(true);
          }}
        >
          {body}
        </Button>,
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>
              Tell the FORGE team what is wrong. We review every report; the member is not told who sent it.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-5">
            <RadioGroupField control={form.control} name="reason" label="Reason" options={REASON_OPTIONS} />
            <TextareaField
              control={form.control}
              name="details"
              label="Details"
              optional
              rows={4}
              maxLength={REPORT_DETAILS_MAX}
              description="What happened, and where we can see it."
            />
            <FormRootError control={form.control} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <SubmitButton pending={isPending} pendingLabel="Sending">
                Send report
              </SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
