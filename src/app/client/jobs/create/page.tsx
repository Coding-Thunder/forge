import type { Metadata } from "next";
import { JobForm } from "@/components/jobs/job-form";
import { toRoute } from "@/components/layout/nav";
import { PageHeader } from "@/components/shared/page-header";
import { requireRole } from "@/server/auth/viewer";
import { getJobFormOptions, getOpenJobAllowance } from "@/server/services/jobs/read";

export const metadata: Metadata = { title: "Post a job" };

export default async function CreateJobPage() {
  const viewer = await requireRole("CLIENT");
  const [options, allowance] = await Promise.all([getJobFormOptions(), getOpenJobAllowance(viewer)]);

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader
        title="Post a job"
        description="Describe the work, set a budget and choose who can apply. Save a draft at any point."
        breadcrumbs={[{ label: "My jobs", href: toRoute("/client/jobs") }, { label: "Post a job" }]}
      />
      <JobForm
        mode="create"
        defaults={{
          title: "",
          description: "",
          categoryId: "",
          skillIds: [],
          budgetType: "FIXED",
          budgetMin: "",
          budgetMax: "",
          experienceLevel: "INTERMEDIATE",
          freelancersNeeded: "1",
          visibility: "PUBLIC",
          attachmentIds: [],
        }}
        attachments={[]}
        options={options}
        budgetTypeLocked={false}
        allowance={allowance}
        emailVerified={viewer.emailVerified}
      />
    </div>
  );
}
