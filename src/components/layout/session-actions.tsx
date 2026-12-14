"use client";

import { useTransition } from "react";
import type * as React from "react";
import { useRouter } from "next/navigation";
import { LogOutIcon, EyeOffIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { signOutAction } from "@/server/actions/auth";
import { endSupportViewAction } from "@/server/actions/support-view";

/** Signs out and returns to the home page. */
export function useSignOut() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const signOut = () =>
    startTransition(async () => {
      const result = await signOutAction({});
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      router.replace(result.data.redirectTo);
      router.refresh();
    });
  return { signOut, isPending };
}

/** Ends the administrative support view and returns to the admin console. */
export function useEndSupportView() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const endSupportView = () =>
    startTransition(async () => {
      const result = await endSupportViewAction({});
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success("Support view ended");
      router.replace(result.data.redirectTo);
      router.refresh();
    });
  return { endSupportView, isPending };
}

export function SignOutButton({ className, variant = "ghost" }: { className?: string; variant?: React.ComponentProps<typeof Button>["variant"] }) {
  const { signOut, isPending } = useSignOut();
  return (
    <Button type="button" variant={variant} size="sm" onClick={signOut} disabled={isPending} className={className}>
      {isPending ? <Spinner data-icon="inline-start" aria-hidden /> : <LogOutIcon data-icon="inline-start" aria-hidden />}
      Sign out
    </Button>
  );
}

export function EndSupportViewButton({
  className,
  variant = "inverse",
  size = "sm",
}: {
  className?: string;
  variant?: React.ComponentProps<typeof Button>["variant"];
  size?: React.ComponentProps<typeof Button>["size"];
}) {
  const { endSupportView, isPending } = useEndSupportView();
  return (
    <Button type="button" variant={variant} size={size} onClick={endSupportView} disabled={isPending} className={className}>
      {isPending ? <Spinner data-icon="inline-start" aria-hidden /> : <EyeOffIcon data-icon="inline-start" aria-hidden />}
      End support view
    </Button>
  );
}
