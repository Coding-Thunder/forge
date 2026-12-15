import Link from "next/link";
import { UsersRoundIcon } from "lucide-react";
import { RatingSummary } from "@/components/proposals/rating-summary";
import { toRoute } from "@/components/layout/nav";
import { EmptyState } from "@/components/shared/empty-state";
import { Money } from "@/components/shared/money";
import { Pagination } from "@/components/shared/pagination";
import { SearchInput } from "@/components/shared/search-input";
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { pluralize } from "@/lib/format";
import type { InviteCandidatesResult } from "@/server/services/jobs/read";
import { InviteCandidateButton } from "./invite-candidate-button";

export interface InvitePanelProps {
  result: InviteCandidatesResult;
  emailVerified: boolean;
  /** A sample account's draft: it can't be published (§17), so the panel doesn't suggest it. */
  sampleDraft?: boolean;
}

/** "Invite freelancers" on the job page: public freelancers matching the job's skills or a search. */
export function InvitePanel({ result, emailVerified, sampleDraft = false }: InvitePanelProps) {
  const { job, query, candidates } = result;
  const canInvite = job.acceptingInvites && emailVerified;

  return (
    <div className="space-y-4">
      {!job.acceptingInvites ? (
        <Alert>
          <AlertDescription>
            Invitations can only be sent while the job is open.{" "}
            {sampleDraft ? "Sample accounts can save drafts but can't publish them." : "Publish or reopen it to invite freelancers."}
          </AlertDescription>
        </Alert>
      ) : null}
      {job.acceptingInvites && !emailVerified ? (
        <Alert>
          <AlertDescription>Verify your email address to invite freelancers.</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {query ? `Freelancers matching "${query}".` : "Freelancers who list at least one of this job's skills, best matches first."}
        </p>
        <SearchInput param="q" label="Search freelancers" placeholder="Search by name or headline" className="sm:max-w-xs" />
      </div>

      {candidates.items.length === 0 ? (
        <EmptyState
          icon={UsersRoundIcon}
          title="No matching freelancers"
          description={
            query
              ? "Try another name, or clear the search to see freelancers with this job's skills."
              : "No public freelancer profiles list this job's skills yet. Search by name or headline instead."
          }
        />
      ) : (
        <ul className="divide-y overflow-hidden rounded-lg border bg-card shadow-2xs">
          {candidates.items.map((candidate) => (
            <li key={candidate.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
              <div className="flex min-w-0 flex-1 gap-3">
                <UserAvatar name={candidate.fullName} src={candidate.avatarUrl} seed={candidate.id} size="lg" />
                <div className="min-w-0 space-y-1.5">
                  <div>
                    {candidate.username ? (
                      <Link href={toRoute(`/freelancers/${candidate.username}`)} className="font-medium text-foreground hover:underline">
                        {candidate.fullName}
                      </Link>
                    ) : (
                      <span className="font-medium text-foreground">{candidate.fullName}</span>
                    )}
                    {candidate.headline ? <p className="line-clamp-1 text-sm text-muted-foreground">{candidate.headline}</p> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    {candidate.hourlyRate > 0 ? <Money amount={candidate.hourlyRate} per="hour" /> : null}
                    <RatingSummary ratingAvg={candidate.ratingAvg} ratingCount={candidate.ratingCount} />
                    <span className="text-muted-foreground">{pluralize(candidate.jobsCompleted, "job")} completed</span>
                    {candidate.country ? <span className="text-muted-foreground">{candidate.country}</span> : null}
                  </div>
                  {candidate.skills.length > 0 ? (
                    <ul className="flex flex-wrap gap-1" aria-label="Skills">
                      {candidate.skills.map((skill) => (
                        <li key={skill}>
                          <Badge variant="outline" className="font-normal">
                            {skill}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {candidate.matchedSkills > 0 ? (
                    <p className="type-caption text-muted-foreground">{pluralize(candidate.matchedSkills, "skill")} in common with this job</p>
                  ) : null}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2 sm:justify-end">
                {candidate.proposalStatus && candidate.proposalStatus !== "WITHDRAWN" ? (
                  <ToneBadge tone="info">Applied</ToneBadge>
                ) : candidate.invitationStatus ? (
                  <StatusBadge kind="invitation" status={candidate.invitationStatus} label={`Invitation ${candidate.invitationStatus.toLowerCase()}`} />
                ) : (
                  <InviteCandidateButton
                    jobId={job.id}
                    jobTitle={job.title}
                    freelancerId={candidate.id}
                    freelancerName={candidate.fullName}
                    disabled={!canInvite}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination
        page={candidates.page}
        totalPages={candidates.totalPages}
        total={candidates.total}
        pageSize={candidates.pageSize}
        itemLabel="freelancers"
      />
    </div>
  );
}
