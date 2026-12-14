import type { Route } from "next";
import Link from "next/link";
import { BriefcaseBusinessIcon, InboxIcon } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { pluralize } from "@/lib/format";
import type { ContractTab } from "@/lib/validation/contracts";
import type { ContractListDTO, ContractPartyRole } from "@/server/services/contracts/types";
import { ContractCard } from "./contract-card";
import { ContractTabs } from "./contract-tabs";

const EMPTY_COPY: Record<ContractPartyRole, Record<ContractTab, { title: string; description: string }>> = {
  FREELANCER: {
    offers: {
      title: "No offers waiting",
      description: "When a client hires you from one of your proposals, the offer appears here for you to accept or decline.",
    },
    active: {
      title: "No active projects",
      description: "Offers you accept become active projects. Send proposals to open jobs to get hired.",
    },
    completed: {
      title: "No completed projects yet",
      description: "Projects the client marks as completed appear here, with the reviews you exchange.",
    },
    closed: {
      title: "Nothing cancelled or declined",
      description: "Offers you decline and contracts that end early appear here.",
    },
  },
  CLIENT: {
    offers: {
      title: "No offers waiting for an answer",
      description: "Hire a freelancer from your applicants to send a contract offer. It waits here until they accept or decline.",
    },
    active: {
      title: "No active contracts",
      description: "When a freelancer accepts your offer, the contract becomes active and you track milestones here.",
    },
    completed: {
      title: "No completed contracts yet",
      description: "Contracts you complete appear here, with the reviews you exchange.",
    },
    closed: {
      title: "Nothing cancelled or declined",
      description: "Offers that were declined or withdrawn and contracts that ended early appear here.",
    },
  },
};

/** Tabs, cards and pagination for one side's contracts. */
export function ContractList({
  list,
  party,
  basePath,
}: {
  list: ContractListDTO;
  party: ContractPartyRole;
  basePath: "/dashboard/projects" | "/client/contracts";
}) {
  const copy = EMPTY_COPY[party][list.tab];
  const emptyAction =
    party === "FREELANCER" ? (
      <Button asChild>
        <Link href={"/dashboard/jobs" as Route}>Find jobs</Link>
      </Button>
    ) : (
      <Button asChild>
        <Link href={"/client/applications" as Route}>Review applicants</Link>
      </Button>
    );
  const offersWaiting = party === "FREELANCER" && list.tab !== "offers" && list.counts.offers > 0;

  return (
    <div className="space-y-4">
      {offersWaiting ? (
        <Alert>
          <InboxIcon aria-hidden />
          <AlertDescription className="flex flex-wrap items-center gap-x-2">
            <span>You have {pluralize(list.counts.offers, "contract offer")} waiting for an answer.</span>
            <Link href={`${basePath}?tab=offers` as Route} className="font-medium text-foreground underline underline-offset-2">
              Review offers
            </Link>
          </AlertDescription>
        </Alert>
      ) : null}
      <ContractTabs basePath={basePath} active={list.tab} counts={list.counts} />
      {list.items.length === 0 ? (
        <EmptyState icon={BriefcaseBusinessIcon} title={copy.title} description={copy.description} action={emptyAction} />
      ) : (
        <ul className="space-y-3">
          {list.items.map((contract) => (
            <li key={contract.id}>
              <ContractCard contract={contract} href={`${basePath}/${contract.id}` as Route} />
            </li>
          ))}
        </ul>
      )}
      <Pagination page={list.page} totalPages={list.totalPages} total={list.total} pageSize={list.pageSize} itemLabel="contracts" />
    </div>
  );
}
