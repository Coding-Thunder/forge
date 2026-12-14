"use client";

import { useEffect, useState } from "react";
import { CircleAlertIcon, CircleCheckIcon } from "lucide-react";
import { useWatch, type FieldPath, type FieldValues } from "react-hook-form";
import { TextField, type FieldControlProps } from "@/components/forms/fields";
import { Spinner } from "@/components/ui/spinner";
import { USERNAME_MAX_LENGTH } from "@/lib/domain/reserved-usernames";
import type { UsernameCheckResult } from "@/lib/validation/account";
import { checkUsernameAction } from "@/server/actions/account";

const CHECK_DELAY_MS = 450;

type CheckState = { status: "idle" } | { status: "checking"; username: string } | { status: "done"; result: UsernameCheckResult };

function StatusLine({ state, hint }: { state: CheckState; hint: string }) {
  if (state.status === "checking") {
    return (
      <span className="inline-flex items-center gap-1.5">
        <Spinner className="size-3" aria-hidden />
        Checking availability
      </span>
    );
  }
  if (state.status === "done") {
    const { status, message } = state.result;
    const good = status === "available" || status === "current";
    return (
      <span className={good ? "inline-flex items-center gap-1.5 text-success" : "inline-flex items-center gap-1.5 text-destructive"}>
        {good ? <CircleCheckIcon className="size-3.5" aria-hidden /> : <CircleAlertIcon className="size-3.5" aria-hidden />}
        {message}
      </span>
    );
  }
  return <>{hint}</>;
}

/**
 * Username input with a live availability check (`checkUsernameAction`):
 * format, reserved names and names already taken. The save action checks
 * again, so a stale answer can never let a duplicate through.
 */
export function UsernameField<T extends FieldValues, N extends FieldPath<T>, TT = T>({
  control,
  name,
  label = "Username",
  disabled,
  className,
}: Omit<FieldControlProps<T, N, TT>, "label" | "description"> & { label?: string }) {
  const value = useWatch({ control, name });
  const typed = typeof value === "string" ? value.trim().toLowerCase() : "";
  /** The last answer and the username it is for; `result: null` when the check could not run. */
  const [checked, setChecked] = useState<{ username: string; result: UsernameCheckResult | null } | null>(null);

  useEffect(() => {
    if (typed.length < 3) return;
    let current = true;
    const timer = window.setTimeout(() => {
      checkUsernameAction({ username: typed })
        .then((result) => {
          if (current) setChecked({ username: typed, result: result.ok ? result.data : null });
        })
        .catch(() => {
          if (current) setChecked({ username: typed, result: null });
        });
    }, CHECK_DELAY_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [typed]);

  // Derived during render: an answer only counts for the username it was given for.
  const answer = checked !== null && checked.username === typed ? checked : null;
  const state: CheckState =
    typed.length < 3
      ? { status: "idle" }
      : answer === null
        ? { status: "checking", username: typed }
        : answer.result
          ? { status: "done", result: answer.result }
          : { status: "idle" };

  return (
    <div className={className}>
      <TextField
        control={control}
        name={name}
        label={label}
        disabled={disabled}
        autoComplete="username"
        maxLength={USERNAME_MAX_LENGTH}
        prefix="@"
        description={
          <span aria-live="polite">
            <StatusLine state={state} hint="3 to 30 characters: letters, numbers, - or _. It appears in your profile address." />
          </span>
        }
      />
    </div>
  );
}
