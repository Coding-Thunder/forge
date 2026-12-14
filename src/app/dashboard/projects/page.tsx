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

export const metadata: Metadata = { title: "Projects" };

export default async function FreelancerProjectsPage({ searchParams }: PageProps<"/dashboard/projects">) {
  const viewer = await requireRole("FREELANCER");
  const query = await searchParams;
  const tab = searchParamEnum(query.tab, CONTRACT_TABS) ?? DEFAULT_CONTRACT_TAB;
  const list = await listContracts(viewer, { tab, params: parsePageParams(query) });

  return (
    <>
      <PageHeader
        title="Projects"
        description="Contract offers, active work and finished projects. Open one to work on its milestones."
        actions={
          <Button asChild variant="outline">
            <Link href={toRoute("/dashboard/applications")}>My proposals</Link>
          </Button>
        }
      />
      <ContractList list={list} party="FREELANCER" basePath="/dashboard/projects" />
    </>
  );
}
