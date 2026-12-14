"use client";

import { useTransition } from "react";
import type * as React from "react";
import { useRouter } from "next/navigation";
import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/** Reloads the page's server data, e.g. after verifying the email in another tab ("I have verified it"). */
export function RefreshStatusButton({
  children,
  variant = "outline",
  className,
}: {
  children: React.ReactNode;
  variant?: React.ComponentProps<typeof Button>["variant"];
  className?: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  return (
    <Button type="button" size="sm" variant={variant} className={className} disabled={isPending} onClick={() => startTransition(() => router.refresh())}>
      {isPending ? <Spinner data-icon="inline-start" aria-hidden /> : <RefreshCwIcon data-icon="inline-start" aria-hidden />}
      {children}
    </Button>
  );
}
