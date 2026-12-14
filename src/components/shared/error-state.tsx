import type * as React from "react";
import { CircleAlertIcon, CloudOffIcon, LockIcon, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type ErrorStateKind = "error" | "unavailable" | "forbidden";

const KIND_DEFAULTS: Record<ErrorStateKind, { icon: LucideIcon; title: string; description: string }> = {
  error: {
    icon: CircleAlertIcon,
    title: "Something went wrong",
    description: "This part of the page could not be loaded. Try again, and if it keeps happening, contact support.",
  },
  unavailable: {
    icon: CloudOffIcon,
    title: "Temporarily unavailable",
    description: "We could not reach the database just now. Your data is safe. Try again in a moment.",
  },
  forbidden: {
    icon: LockIcon,
    title: "You do not have access to this",
    description: "Your account does not have permission to view this content.",
  },
};

export interface ErrorStateProps {
  kind?: ErrorStateKind;
  title?: string;
  description?: React.ReactNode;
  /** Recovery actions: a retry button (client), a link back. */
  action?: React.ReactNode;
  /** Error digest or request reference shown in monospace for support. */
  reference?: string;
  variant?: "bordered" | "plain";
  className?: string;
}

/** Inline error for a page region. Pair with a retry action where one makes sense. */
export function ErrorState({
  kind = "error",
  title,
  description,
  action,
  reference,
  variant = "bordered",
  className,
}: ErrorStateProps) {
  const defaults = KIND_DEFAULTS[kind];
  const Icon = defaults.icon;
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center gap-3 rounded-lg px-6 py-10 text-center",
        variant === "bordered" && "border bg-card",
        className,
      )}
    >
      <span
        className={cn(
          "flex size-9 items-center justify-center rounded-lg",
          kind === "error" ? "bg-destructive-soft text-destructive" : "bg-muted text-muted-foreground",
        )}
      >
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="max-w-md space-y-1">
        <p className="type-title-4 text-foreground">{title ?? defaults.title}</p>
        <div className="text-pretty text-muted-foreground">{description ?? defaults.description}</div>
      </div>
      {action ? <div className="flex flex-wrap items-center justify-center gap-2 pt-1">{action}</div> : null}
      {reference ? (
        <p className="type-caption text-muted-foreground">
          Reference <span className="type-figure text-foreground">{reference}</span>
        </p>
      ) : null}
    </div>
  );
}
