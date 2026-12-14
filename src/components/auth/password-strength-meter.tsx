"use client";

import { passwordStrength } from "@/components/auth/password-strength";
import { cn } from "@/lib/utils";

const SEGMENT_TONES = ["bg-muted", "bg-destructive", "bg-warning", "bg-success/70", "bg-success"] as const;

/** Four-segment strength bar with a plain hint under a new-password field. */
export function PasswordStrengthMeter({ password, context = [], className }: { password: string; context?: string[]; className?: string }) {
  const strength = passwordStrength(password, context);
  return (
    <div className={cn("space-y-1.5", className)}>
      <div aria-hidden className="grid grid-cols-4 gap-1">
        {[1, 2, 3, 4].map((segment) => (
          <span
            key={segment}
            className={cn("h-1 rounded-full transition-colors", strength.level >= segment ? SEGMENT_TONES[strength.level] : "bg-muted")}
          />
        ))}
      </div>
      <p aria-live="polite" className="type-caption text-muted-foreground">
        {strength.label ? <span className="font-medium text-foreground">{strength.label}. </span> : null}
        {strength.hint}
      </p>
    </div>
  );
}
