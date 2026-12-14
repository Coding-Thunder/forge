import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ContractHeaderActions, ContractHeaderMeta, ContractWorkspace } from "@/components/contracts/contract-workspace";
import { toRoute } from "@/components/layout/nav";
import { PageHeader } from "@/components/shared/page-header";
import { requireRole } from "@/server/auth/viewer";
import { NotFoundError } from "@/server/errors";
import { getContractWorkspace } from "@/server/services/contracts/read";

export const metadata: Metadata = { title: "Project" };

export default async function FreelancerProjectPage({ params }: PageProps<"/dashboard/projects/[id]">) {
  const viewer = await requireRole("FREELANCER");
  const { id } = await params;
  const workspace = await getContractWorkspace(viewer, id).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  if (workspace.viewerParty !== "FREELANCER") notFound();
  const readOnly = Boolean(viewer.supportView);

  return (
    <>
      <PageHeader
        title={workspace.contract.title}
        breadcrumbs={[{ label: "Projects", href: toRoute("/dashboard/projects") }, { label: workspace.contract.title }]}
        meta={<ContractHeaderMeta workspace={workspace} />}
        actions={<ContractHeaderActions workspace={workspace} readOnly={readOnly} />}
      />
      <ContractWorkspace workspace={workspace} readOnly={readOnly} />
    </>
  );
}
