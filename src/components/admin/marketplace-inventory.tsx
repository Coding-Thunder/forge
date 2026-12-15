import Link from "next/link";
import { formatRate } from "@/components/admin/format";
import { DemoBadge } from "@/components/shared/demo-badge";
import { Section } from "@/components/shared/section";
import { formatNumber } from "@/lib/format";
import type { MarketplaceInventoryDTO } from "@/server/services/analytics/inventory";
import type { RealmSplit } from "@/server/services/marketplace/realm";

/**
 * The marketplace inventory panel on /admin (docs/ARCHITECTURE.md §17): what
 * members can browse, genuine and sample side by side with the sample share.
 * The two columns are never added together.
 */

const ROWS = [
  { key: "listedJobs", label: "Listed jobs" },
  { key: "listedFreelancers", label: "Listed freelancer profiles" },
  { key: "clientProfiles", label: "Client profiles" },
  { key: "portfolioProjects", label: "Portfolio projects" },
  { key: "reviewsShown", label: "Reviews shown" },
] as const satisfies ReadonlyArray<{ key: keyof MarketplaceInventoryDTO; label: string }>;

/** Share of the row that is sample inventory; "—" when the row is empty. */
function sampleShare(split: RealmSplit): string {
  const listed = split.genuine + split.sample;
  return formatRate(listed > 0 ? split.sample / listed : null);
}

export function MarketplaceInventory({ inventory }: { inventory: MarketplaceInventoryDTO }) {
  return (
    <Section
      variant="card"
      title="Marketplace inventory"
      description="What members can browse today. Sample inventory is simulated: members can browse it but cannot apply, hire, message or pay, and it is never counted as genuine activity."
      actions={
        <Link href="/admin/demo-data" className="text-sm font-medium text-primary-strong hover:underline">
          Manage sample data
        </Link>
      }
    >
      {inventory.demoMode ? null : (
        <p className="mb-3 text-sm text-muted-foreground">
          Members see genuine inventory only: sample listings are turned off in Settings.
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Marketplace inventory, genuine and sample counted apart</caption>
          <thead className="text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="py-2 pr-3 text-left font-medium">
                Inventory
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Genuine
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                <span className="inline-flex justify-end">
                  <DemoBadge label="Sample" />
                </span>
              </th>
              <th scope="col" className="py-2 pl-3 text-right font-medium">
                Sample share
              </th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => {
              const split = inventory[row.key];
              return (
                <tr key={row.key} className="border-b last:border-b-0">
                  <th scope="row" className="py-2 pr-3 text-left font-medium text-foreground">
                    {row.label}
                  </th>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(split.genuine)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(split.sample)}</td>
                  <td className="py-2 pl-3 text-right tabular-nums text-muted-foreground">{sampleShare(split)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
