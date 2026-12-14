"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BriefcaseBusinessIcon, UserRoundIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { signInAsShowcaseAction } from "@/server/actions/demo";
import type { ShowcaseAccountKind } from "@/lib/validation/demo";

const BUTTONS: Record<ShowcaseAccountKind, { label: string; pendingLabel: string; icon: typeof UserRoundIcon }> = {
  FREELANCER: { label: "Explore as a freelancer", pendingLabel: "Opening the freelancer account", icon: UserRoundIcon },
  CLIENT: { label: "Explore as a client", pendingLabel: "Opening the client account", icon: BriefcaseBusinessIcon },
};

/** One button per available sample account; each signs in on the server and follows the returned redirect. */
export function ShowcaseLoginButtons({ accounts }: { accounts: ShowcaseAccountKind[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [pendingAccount, setPendingAccount] = useState<ShowcaseAccountKind | null>(null);

  function signIn(account: ShowcaseAccountKind) {
    setPendingAccount(account);
    startTransition(async () => {
      const result = await signInAsShowcaseAction({ account });
      if (handleActionResult(result, { success: false })) {
        router.replace(result.data.redirectTo);
        router.refresh();
        return;
      }
      setPendingAccount(null);
    });
  }

  return (
    <div className="grid gap-2">
      {accounts.map((account) => {
        const button = BUTTONS[account];
        const Icon = button.icon;
        const pending = isPending && pendingAccount === account;
        return (
          <Button
            key={account}
            type="button"
            variant="outline"
            className="w-full"
            disabled={isPending}
            aria-busy={pending || undefined}
            onClick={() => signIn(account)}
          >
            {pending ? <Spinner data-icon="inline-start" aria-hidden /> : <Icon data-icon="inline-start" aria-hidden />}
            {pending ? button.pendingLabel : button.label}
          </Button>
        );
      })}
    </div>
  );
}
