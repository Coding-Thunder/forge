import { toast } from "sonner";
import type { FieldValues } from "react-hook-form";
import { applyActionError, type ActionErrorTarget, type ActionResultLike } from "@/lib/forms";

export interface ActionFeedbackOptions<TData, TFieldValues extends FieldValues> {
  /** The form to put field errors on. */
  form?: ActionErrorTarget<TFieldValues>;
  /** Success toast. Defaults to the action's `message`; pass `false` for no toast. */
  success?: string | ((data: TData) => string) | false;
}

/**
 * Standard client handling of a server action result: success toast, or
 * field errors on the form plus an error toast. Returns true on success.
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
  toast.error(applied?.message ?? result.error.message);
  return false;
}
