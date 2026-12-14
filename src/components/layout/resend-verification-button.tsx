"use client";

import { useTransition } from "react";
import { SendIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { resendVerificationAction } from "@/server/actions/auth";

export function ResendVerificationButton({ disabled = false }: { disabled?: boolean }) {
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="shrink-0 self-start sm:self-auto"
      disabled={disabled || isPending}
      onClick={() =>
        startTransition(async () => {
          const result = await resendVerificationAction({});
          if (result.ok) toast.success(result.message ?? "Check your inbox for a new verification link.");
          else toast.error(result.error.message);
        })
      }
    >
      {isPending ? <Spinner data-icon="inline-start" aria-hidden /> : <SendIcon data-icon="inline-start" aria-hidden />}
      Resend email
    </Button>
  );
}
