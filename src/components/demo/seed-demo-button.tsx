"use client";

import { useRouter } from "next/navigation";
import { DatabaseIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { useViewer } from "@/components/layout/viewer-provider";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import { startDemoSeedAction } from "@/server/actions/demo";
import type { SeedQuantities } from "@/server/seed/types";

/** Starts the initial seed (default quantities) after a confirmation that lists what it creates. */
export function SeedDemoButton({ quantities, disabled }: { quantities: SeedQuantities; disabled: boolean }) {
  const router = useRouter();
  const { readOnly } = useViewer();

  async function seed(): Promise<boolean> {
    const result = await startDemoSeedAction({});
    if (!handleActionResult(result)) return false;
    router.refresh();
    return true;
  }

  return (
    <ConfirmDialog
      trigger={
        <Button type="button" disabled={disabled || readOnly}>
          <DatabaseIcon data-icon="inline-start" aria-hidden />
          Seed demo data
        </Button>
      }
      title="Seed demo data?"
      description={
        <div className="space-y-2">
          <p>
            This creates {formatNumber(quantities.freelancers)} freelancers, {formatNumber(quantities.clients)} clients,{" "}
            {formatNumber(quantities.jobs)} jobs, {formatNumber(quantities.proposals)} proposals, {formatNumber(quantities.contracts)}{" "}
            contracts, {formatNumber(quantities.reviews)} reviews, {formatNumber(quantities.messages)} messages,{" "}
            {formatNumber(quantities.portfolioProjects)} portfolio projects and {formatNumber(quantities.notifications)} notifications,
            all labelled as demo records.
          </p>
          <p>It runs in the background and usually takes under a minute. This page shows the progress.</p>
        </div>
      }
      confirmLabel="Seed demo data"
      onConfirm={seed}
    />
  );
}
