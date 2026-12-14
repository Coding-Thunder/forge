"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { KeyRoundIcon, LogOutIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { useViewer } from "@/components/layout/viewer-provider";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { repairShowcaseAccountsAction, signOutShowcaseAccountsAction } from "@/server/actions/demo";

/**
 * Super admin tools for the two sample (showcase) accounts on
 * /admin/demo-data: restore their sign-in after the server's sample password
 * changed, and sign them out everywhere. Both are audited on the server.
 */
export function ShowcaseAccountActions({ accountsExist }: { accountsExist: boolean }) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [isRepairing, startRepair] = useTransition();

  function repair() {
    startRepair(async () => {
      const result = await repairShowcaseAccountsAction({});
      if (handleActionResult(result)) router.refresh();
    });
  }

  async function signOut(): Promise<boolean> {
    const result = await signOutShowcaseAccountsAction({});
    return handleActionResult(result);
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        type="button"
        variant="outline"
        onClick={repair}
        disabled={isRepairing || readOnly || !accountsExist}
        aria-busy={isRepairing || undefined}
      >
        {isRepairing ? <Spinner data-icon="inline-start" aria-hidden /> : <KeyRoundIcon data-icon="inline-start" aria-hidden />}
        {isRepairing ? "Repairing sample accounts" : "Repair sample accounts"}
      </Button>
      <ConfirmDialog
        trigger={
          <Button type="button" variant="outline" disabled={readOnly || !accountsExist}>
            <LogOutIcon data-icon="inline-start" aria-hidden />
            Sign out all sample accounts
          </Button>
        }
        title="Sign out all sample accounts?"
        description="Everyone using the sample freelancer or client account is signed out at once. They can sign in again from the sign-in page while sample sign-in is on."
        confirmLabel="Sign out all sample accounts"
        onConfirm={signOut}
      />
    </div>
  );
}
