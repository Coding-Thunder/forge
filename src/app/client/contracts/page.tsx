import type { Metadata } from "next";
import Link from "next/link";
import { ContractList } from "@/components/contracts/contract-list";
import { toRoute } from "@/components/layout/nav";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { parsePageParams } from "@/lib/pagination";
import { searchParamEnum } from "@/lib/validation/common";
import { CONTRACT_TABS, DEFAULT_CONTRACT_TAB } from "@/lib/validation/contracts";
import { requireRole } from "@/server/auth/viewer";
import { listContracts } from "@/server/services/contracts/read";

export const metadata: Metadata = { title: "Contracts" };

export default async function ClientContractsPage({ searchParams }: PageProps<"/client/contracts">) {
  const viewer = await requireRole("CLIENT");
  const query = await searchParams;
  const tab = searchParamEnum(query.tab, CONTRACT_TABS) ?? DEFAULT_CONTRACT_TAB;
  const list = await listContracts(viewer, { tab, params: parsePageParams(query) });

  return (
    <>
      <PageHeader
        title="Contracts"
        description="Offers you sent, work in progress and finished contracts. To hire someone, open an applicant's proposal."
        actions={
          <Button asChild variant="outline">
            <Link href={toRoute("/client/applications")}>Review applicants</Link>
          </Button>
        }
      />
      <ContractList list={list} party="CLIENT" basePath="/client/contracts" />
    </>
  );
}
