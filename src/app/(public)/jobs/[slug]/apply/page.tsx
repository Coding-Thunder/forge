import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MailIcon } from "lucide-react";
import { ProposalForm } from "@/components/proposals/proposal-form";
import { toRoute } from "@/components/layout/nav";
import { ResendVerificationButton } from "@/components/layout/resend-verification-button";
import { SAMPLE_CLIENT, SAMPLE_JOB_NOTE, SAMPLE_LISTING } from "@/components/marketplace/sample-copy";
import { Container } from "@/components/shared/container";
import { KeyValueList } from "@/components/shared/key-value-list";
import { MoneyRange } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { RichTextDisplay } from "@/components/shared/rich-text-display";
import { SampleBadge } from "@/components/shared/sample-badge";
import { Section } from "@/components/shared/section";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { BUDGET_TYPE_LABELS, JOB_STATUS_LABELS } from "@/lib/domain/enums";
import { rupeesInputFromMinor } from "@/lib/forms";
import { formatDate } from "@/lib/format";
import { requireViewer } from "@/server/auth/viewer";
import { getApplyContext } from "@/server/services/proposals/read";
import type { ApplyBlockReason, ApplyContextDTO } from "@/server/services/proposals/types";

export const metadata: Metadata = {
  title: "Send a proposal",
  robots: { index: false, follow: false },
};

interface BlockCopy {
  title: string;
  description: string;
  action: { label: string; href: Route } | null;
}

function blockCopy(reason: ApplyBlockReason, context: ApplyContextDTO): BlockCopy {
  const jobHref = toRoute(`/jobs/${context.job.slug}`);
  switch (reason) {
    case "OWN_JOB":
      return {
        title: "This is your job",
        description: "Freelancers send proposals here. You review them on the job's page.",
        action: { label: "Review applicants", href: toRoute(`/client/jobs/${context.job.id}?tab=applicants`) },
      };
    case "NOT_FREELANCER":
      return {
        title: "Only freelancer accounts can send proposals",
        description: "You are signed in with an account that hires or manages FORGE, so you can read the job but not apply to it.",
        action: { label: "Back to the job", href: jobHref },
      };
    case "ALREADY_APPLIED":
      return {
        title: "You have already applied to this job",
        description: "You can follow its progress, edit it before the client acts on it, or withdraw it.",
        action: context.existingProposal
          ? { label: "View your proposal", href: toRoute(`/dashboard/applications/${context.existingProposal.id}`) }
          : null,
      };
    case "NOT_OPEN":
      return {
        title: "This job is not taking proposals",
        description: `The job is ${JOB_STATUS_LABELS[context.job.status].toLowerCase()}.`,
        action: { label: "Find other jobs", href: toRoute("/jobs") },
      };
    case "DEMO_LISTING":
      return {
        title: SAMPLE_LISTING,
        description: SAMPLE_JOB_NOTE,
        action: { label: "Back to jobs", href: toRoute("/jobs") },
      };
    case "REAL_LISTING":
      return {
        title: "Sample accounts apply to sample listings only",
        description: "You are signed in to a sample account, which can't send proposals to real clients.",
        action: { label: "Back to jobs", href: toRoute("/jobs") },
      };
    case "INVITE_ONLY":
      return {
        title: "This job is open to invited freelancers",
        description:
          context.invitation?.status === "EXPIRED"
            ? "Your invitation to this job expired, so you can't apply to it."
            : "Your invitation to this job is no longer active, so you can't apply to it.",
        action: { label: "View your invitations", href: toRoute("/dashboard/invitations") },
      };
    case "EMAIL_UNVERIFIED":
      return {
        title: "Verify your email address to apply",
        description: "Clients and FORGE need a confirmed address for every proposal. Open the link in the email we sent you, then come back.",
        action: null,
      };
    case "LIMIT_REACHED":
      return {
        title: "You have used this month's proposals",
        description: `Members can send ${context.usage?.limit ?? 0} proposals each calendar month (India time). Your allowance renews on the 1st.`,
        action: { label: "See your membership", href: toRoute("/dashboard/subscription") },
      };
  }
}

export default async function ApplyPage({ params }: PageProps<"/jobs/[slug]/apply">) {
  const viewer = await requireViewer();
  const { slug } = await params;
  const context = await getApplyContext(viewer, slug);
  if (!context) notFound();

  const { job, usage, invitation } = context;
  const block = context.block ? blockCopy(context.block, context) : null;
  // A sample job never takes a proposal from a real account, nor a real job from a sample account (§17):
  // the page says so in its title and leaves out the allowance.
  const sampleListing = context.block === "DEMO_LISTING";
  const realmBlocked = sampleListing || context.block === "REAL_LISTING";
  const hourly = job.budgetType === "HOURLY";
  const previous = context.previous;
  const usablePortfolio = new Set(context.portfolio.map((item) => item.id));

  return (
    <Container size="lg" className="py-8 lg:py-10">
      <PageHeader
        title={sampleListing ? "This job can't receive proposals" : realmBlocked ? "You can't apply to this job" : "Send a proposal"}
        description={job.title}
        breadcrumbs={[
          { label: "Jobs", href: toRoute("/jobs") },
          { label: job.title, href: toRoute(`/jobs/${job.slug}`) },
          { label: "Apply" },
        ]}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          {invitation && (invitation.status === "PENDING" || invitation.status === "ACCEPTED") && !block ? (
            <Alert>
              <MailIcon aria-hidden />
              <AlertTitle>{job.clientName} invited you to apply</AlertTitle>
              {invitation.message ? (
                <AlertDescription>
                  <RichTextDisplay text={invitation.message} />
                </AlertDescription>
              ) : null}
            </Alert>
          ) : null}

          {block ? (
            <Section variant="card">
              <div className="space-y-3">
                <h2 className="type-title-4">{block.title}</h2>
                <p className="text-sm text-muted-foreground">{block.description}</p>
                <div className="flex flex-wrap gap-2">
                  {context.block === "EMAIL_UNVERIFIED" ? <ResendVerificationButton /> : null}
                  {block.action ? (
                    <Button asChild>
                      <Link href={block.action.href}>{block.action.label}</Link>
                    </Button>
                  ) : null}
                </div>
              </div>
            </Section>
          ) : (
            <Section
              variant="card"
              title="Your proposal"
              description={
                context.reapplying
                  ? "You withdrew a proposal for this job earlier. Your last answers are filled in; sending counts as a new proposal this month."
                  : "Clients read the cover letter first. Keep it specific to this job."
              }
            >
              <ProposalForm
                mode="submit"
                jobId={job.id}
                invitationId={invitation && (invitation.status === "PENDING" || invitation.status === "ACCEPTED") ? invitation.id : null}
                budget={{ type: job.budgetType, min: job.budgetMin, max: job.budgetMax }}
                defaults={{
                  coverLetter: previous?.coverLetter ?? "",
                  bidAmount: previous ? rupeesInputFromMinor(previous.bidAmount) : "",
                  deliveryDays: previous ? String(previous.deliveryDays) : "",
                  portfolioRefs: previous ? previous.portfolioRefs.filter((id) => usablePortfolio.has(id)) : [],
                  attachmentIds: previous ? previous.attachments.map((file) => file.file) : [],
                }}
                attachments={previous?.attachments ?? []}
                portfolio={context.portfolio}
              />
            </Section>
          )}
        </div>

        <aside className="space-y-6">
          <Section variant="card" title="The job">
            <div className="space-y-4 text-sm">
              <p className="text-muted-foreground">{job.excerpt}</p>
              <KeyValueList
                items={[
                  {
                    label: "Client",
                    value: job.isDemo ? (
                      <span className="inline-flex flex-wrap items-center gap-1.5 sm:justify-end">
                        {job.clientName}
                        <SampleBadge label={SAMPLE_CLIENT} />
                      </span>
                    ) : (
                      job.clientName
                    ),
                  },
                  {
                    label: "Budget",
                    value: hourly ? (
                      // "/hr" already says the job is hourly.
                      <MoneyRange min={job.budgetMin} max={job.budgetMax} per="hour" />
                    ) : (
                      <>
                        <MoneyRange min={job.budgetMin} max={job.budgetMax} />{" "}
                        <span className="text-muted-foreground">({BUDGET_TYPE_LABELS[job.budgetType].toLowerCase()})</span>
                      </>
                    ),
                  },
                  { label: "Category", value: job.categoryName ?? "Not set" },
                  { label: "Posted", value: job.publishedAt ? formatDate(job.publishedAt) : "Not published" },
                ]}
              />
              {job.skills.length > 0 ? (
                <ul className="flex flex-wrap gap-1.5" aria-label="Skills">
                  {job.skills.map((skill) => (
                    <li key={skill.id}>
                      <Badge variant="outline" className="font-normal">
                        {skill.name}
                      </Badge>
                    </li>
                  ))}
                </ul>
              ) : null}
              <Link href={toRoute(`/jobs/${job.slug}`)} className="inline-block font-medium text-primary hover:underline">
                Read the full job
              </Link>
            </div>
          </Section>

          {usage && !realmBlocked ? (
            <Section variant="card" title="Proposals this month">
              <div className="space-y-2 text-sm">
                <p>
                  <span className="font-medium tabular-nums">{usage.used}</span> of{" "}
                  <span className="tabular-nums">{usage.limit}</span> used
                </p>
                <Progress
                  value={usage.limit > 0 ? Math.min(100, Math.round((usage.used / usage.limit) * 100)) : 0}
                  aria-label={`${usage.used} of ${usage.limit} proposals used this month`}
                />
                <p className="type-caption text-muted-foreground">Counts reset on the 1st of each month, India time.</p>
              </div>
            </Section>
          ) : null}
        </aside>
      </div>
    </Container>
  );
}
