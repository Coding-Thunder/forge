import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FileIcon } from "lucide-react";
import { formatBytes } from "@/components/forms/upload-rules";
import { ClientInfoCard } from "@/components/marketplace/client-info-card";
import { JobCard } from "@/components/marketplace/job-card";
import { JobCtaPanel } from "@/components/marketplace/job-cta-panel";
import { JobNotices } from "@/components/marketplace/job-notice";
import { proposalCountLabel } from "@/components/marketplace/labels";
import { SAMPLE_LISTING } from "@/components/marketplace/sample-copy";
import { SkillList } from "@/components/marketplace/skill-list";
import { ReportButton } from "@/components/reports/report-button";
import { Container } from "@/components/shared/container";
import { CopyButton } from "@/components/shared/copy-button";
import { KeyValueList } from "@/components/shared/key-value-list";
import { MoneyRange } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { RelativeTime } from "@/components/shared/relative-time";
import { RichTextDisplay } from "@/components/shared/rich-text-display";
import { SampleBadge } from "@/components/shared/sample-badge";
import { Section } from "@/components/shared/section";
import { StatusBadge } from "@/components/shared/status-badge";
import {
  BUDGET_TYPE_LABELS,
  ENGAGEMENT_TYPE_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  JOB_DURATION_LABELS,
} from "@/lib/domain/enums";
import { absoluteUrl } from "@/lib/env";
import { can } from "@/server/auth/rbac";
import { getViewer, requireViewer } from "@/server/auth/viewer";
import { getJobBySlug, getJobMetadata } from "@/server/services/marketplace/jobs";

const NO_INDEX = { index: false, follow: false } as const;

/** Member-only page: titles come from the job for members' tabs, never indexed (§24). */
export async function generateMetadata({ params }: PageProps<"/jobs/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const viewer = await getViewer();
  if (!viewer?.membership.hasAccess) return { title: "Job", robots: NO_INDEX };
  const job = await getJobMetadata(viewer, slug);
  if (!job) return { title: "Job not found", robots: NO_INDEX };
  return { title: job.title, description: job.excerpt, robots: NO_INDEX };
}

/**
 * Job detail (§24 `/jobs/[slug]`): the job, its client, the apply or manage
 * action, and related jobs. A sample job is labelled "Sample listing" in the
 * header and its client "Sample client" (§17).
 */
export default async function JobPage({ params }: PageProps<"/jobs/[slug]">) {
  const viewer = await requireViewer();
  const { slug } = await params;
  const data = await getJobBySlug(viewer, slug);
  if (!data) notFound();
  const { job, viewerState, related } = data;
  const readOnly = Boolean(viewer.supportView);
  const sameRealm = job.isDemo === viewer.isDemo;
  const canReport = can(viewer.role, "report.create") && !viewerState.isOwner && !readOnly && sameRealm;

  return (
    <Container className="py-6 md:py-8">
      <PageHeader
        breadcrumbs={[{ label: "Jobs", href: "/jobs" }, { label: job.title }]}
        eyebrow={job.category.name}
        title={<span className="break-words">{job.title}</span>}
        meta={
          <>
            {job.isDemo ? <SampleBadge label={SAMPLE_LISTING} /> : null}
            <StatusBadge kind="job" status={job.status} />
            {job.publishedAt ? (
              <span className="type-caption text-muted-foreground">
                Posted <RelativeTime date={job.publishedAt} />
              </span>
            ) : null}
            <span className="type-caption text-muted-foreground">{proposalCountLabel(job.proposalCount)}</span>
          </>
        }
        actions={
          <>
            <CopyButton value={absoluteUrl(`/jobs/${job.slug}`)} label="Copy link" showLabel variant="outline" />
            {canReport ? <ReportButton targetType="JOB" targetId={job.id} variant="text" /> : null}
          </>
        }
      />

      <div className="space-y-6">
        <JobNotices job={job} viewerState={viewerState} />

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr]">
          <JobCtaPanel
            job={job}
            viewerState={viewerState}
            viewer={{ role: viewer.role, isDemo: viewer.isDemo, readOnly }}
            className="lg:col-start-2 lg:row-start-1"
          />

          <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-span-2 lg:row-start-1">
            <Section variant="card" title="Job details">
              <KeyValueList
                layout="grid"
                columns={3}
                items={[
                  {
                    label: job.budgetType === "HOURLY" ? "Hourly rate" : "Budget",
                    value: (
                      <MoneyRange
                        min={job.budgetMin}
                        max={job.budgetMax}
                        per={job.budgetType === "HOURLY" ? "hour" : undefined}
                      />
                    ),
                  },
                  { label: "Budget type", value: BUDGET_TYPE_LABELS[job.budgetType] },
                  { label: "Experience level", value: EXPERIENCE_LEVEL_LABELS[job.experienceLevel] },
                  { label: "Project length", value: JOB_DURATION_LABELS[job.duration] },
                  { label: "Engagement", value: ENGAGEMENT_TYPE_LABELS[job.engagement] },
                  {
                    label: "Freelancers needed",
                    value: String(job.freelancersNeeded),
                    hint: job.hiredCount > 0 ? `${job.hiredCount} hired so far` : undefined,
                  },
                ]}
              />
            </Section>

            <Section title="Description">
              <RichTextDisplay text={job.description} className="type-body-lg text-foreground" />
            </Section>

            {job.skills.length > 0 ? (
              <Section title="Skills">
                <SkillList skills={job.skills} label="Required skills" />
              </Section>
            ) : null}

            {job.attachments.length > 0 ? (
              <Section title="Attachments">
                <ul className="divide-y rounded-lg border bg-card">
                  {job.attachments.map((attachment) => (
                    <li key={attachment.fileId}>
                      <a
                        href={attachment.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-3 px-4 py-3 text-sm outline-none hover:bg-muted/60 focus-visible:bg-muted/60"
                      >
                        <FileIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate font-medium text-foreground">{attachment.name}</span>
                        <span className="shrink-0 text-muted-foreground">{formatBytes(attachment.size)}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}
          </div>

          <ClientInfoCard client={job.client} sample={job.isDemo} className="self-start lg:col-start-2 lg:row-start-2" />
        </div>

        {related.length > 0 ? (
          <Section title="Related jobs" description="Open jobs in the same category or with similar skills.">
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {related.map((item) => (
                <li key={item.id}>
                  <JobCard job={item} className="h-full" />
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>
    </Container>
  );
}
