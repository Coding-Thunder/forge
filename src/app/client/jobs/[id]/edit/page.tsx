import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LockIcon } from "lucide-react";
import { JobForm } from "@/components/jobs/job-form";
import { toRoute } from "@/components/layout/nav";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/server/auth/viewer";
import { getJobForEdit, getJobFormOptions, getOpenJobAllowance } from "@/server/services/jobs/read";

export const metadata: Metadata = { title: "Edit job" };

export default async function EditJobPage({ params }: PageProps<"/client/jobs/[id]/edit">) {
  const viewer = await requireRole("CLIENT");
  const { id } = await params;
  const job = await getJobForEdit(viewer, id);
  if (!job) notFound();

  const breadcrumbs = [
    { label: "My jobs", href: toRoute("/client/jobs") },
    { label: job.title, href: toRoute(`/client/jobs/${job.id}`) },
    { label: "Edit" },
  ];

  if (!job.canEdit) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <PageHeader title="Edit job" breadcrumbs={breadcrumbs} />
        <EmptyState
          icon={LockIcon}
          title="This job can't be edited"
          description={
            viewer.isDemo && job.status !== "DRAFT"
              ? "This is a sample account in FORGE's simulated marketplace, so it can edit job drafts but not a listed job."
              : "Only draft, open and paused jobs can be edited. Reopen a closed job first, or post a new job."
          }
          action={
            <Button asChild variant="outline">
              <Link href={toRoute(`/client/jobs/${job.id}`)}>Back to the job</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const [options, allowance] = await Promise.all([
    getJobFormOptions({ categoryId: job.values.categoryId, skillIds: job.values.skillIds }),
    getOpenJobAllowance(viewer),
  ]);

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader
        title="Edit job"
        description={
          job.status !== "DRAFT"
            ? "Freelancers who already applied are told when the title, description, budget, scope or skills change."
            : viewer.isDemo
              ? "Finish the draft. Sample accounts can save drafts but can't publish them."
              : "Finish the draft, then publish it when you are ready."
        }
        breadcrumbs={breadcrumbs}
      />
      <JobForm
        mode="edit"
        jobId={job.id}
        status={job.status}
        defaults={job.values}
        attachments={job.attachments}
        options={options}
        budgetTypeLocked={job.hasProposals}
        allowance={allowance}
        emailVerified={viewer.emailVerified}
      />
    </div>
  );
}
