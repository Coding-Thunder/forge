import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ContractHeaderActions, ContractHeaderMeta, ContractWorkspace } from "@/components/contracts/contract-workspace";
import { toRoute } from "@/components/layout/nav";
import { PageHeader } from "@/components/shared/page-header";
import { requireRole } from "@/server/auth/viewer";
import { NotFoundError } from "@/server/errors";
import { getContractWorkspace } from "@/server/services/contracts/read";

export const metadata: Metadata = { title: "Contract" };

export default async function ClientContractPage({ params }: PageProps<"/client/contracts/[id]">) {
  const viewer = await requireRole("CLIENT");
  const { id } = await params;
  const workspace = await getContractWorkspace(viewer, id).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  if (workspace.viewerParty !== "CLIENT") notFound();
  const readOnly = Boolean(viewer.supportView);

  return (
    <>
      <PageHeader
        title={workspace.contract.title}
        breadcrumbs={[{ label: "Contracts", href: toRoute("/client/contracts") }, { label: workspace.contract.title }]}
        meta={<ContractHeaderMeta workspace={workspace} />}
        actions={<ContractHeaderActions workspace={workspace} readOnly={readOnly} />}
      />
      <ContractWorkspace workspace={workspace} readOnly={readOnly} />
    </>
  );
}
