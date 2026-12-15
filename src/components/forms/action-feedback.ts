import { toast } from "sonner";
import type { FieldValues } from "react-hook-form";
import { actionErrorLink, applyActionError, type ActionErrorTarget, type ActionResultLike } from "@/lib/forms";

export interface ActionFeedbackOptions<TData, TFieldValues extends FieldValues> {
  /** The form to put field errors on. */
  form?: ActionErrorTarget<TFieldValues>;
  /** Success toast. Defaults to the action's `message`; pass `false` for no toast. */
  success?: string | ((data: TData) => string) | false;
}

/** The current page, for the membership link's `next` (client only). */
function currentPath(): string | null {
  if (typeof window === "undefined") return null;
  return `${window.location.pathname}${window.location.search}`;
}

/**
 * Standard client handling of a server action result: success toast, or
 * field errors on the form plus an error toast. A MEMBERSHIP_REQUIRED error
 * (§18) gets a "About membership" action that opens /membership. Returns true
 * on success.
 *
 *   const result = await submitProposalAction(values);
 *   if (handleActionResult(result, { form, success: "Proposal sent" })) router.push(...);
 */
export function handleActionResult<TData, TFieldValues extends FieldValues = FieldValues>(
  result: ActionResultLike<TData>,
  options: ActionFeedbackOptions<TData, TFieldValues> = {},
): result is { ok: true; data: TData; message?: string } {
  if (result.ok) {
    const { success } = options;
    const message = success === false ? null : typeof success === "function" ? success(result.data) : (success ?? result.message);
    if (message) toast.success(message);
    return true;
  }
  const applied = options.form ? applyActionError(options.form, result.error) : null;
  const link = actionErrorLink(result.error, currentPath());
  const message = applied?.message ?? result.error.message;
  if (link) {
    toast.error(message, { action: { label: link.label, onClick: () => window.location.assign(link.href) } });
  } else {
    toast.error(message);
  }
  return false;
}
