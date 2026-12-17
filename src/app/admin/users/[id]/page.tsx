import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CreditCardIcon, FolderOpenIcon, HistoryIcon, ScrollTextIcon, StarIcon } from "lucide-react";
import { AuditEntryList } from "@/components/admin/audit-entry-list";
import { adminHref } from "@/components/admin/href";
import { PortfolioModerationActions } from "@/components/admin/portfolio-moderation-actions";
import { ReviewModerationActions } from "@/components/admin/review-moderation-actions";
import {
  ChangeRoleDialog,
  GrantMembershipDialog,
  RevokeMembershipDialog,
  StartSupportViewDialog,
  UserStatusActions,
  type AdminUserSubject,
} from "@/components/admin/user-actions";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { DemoBadge } from "@/components/shared/demo-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { KeyValueList } from "@/components/shared/key-value-list";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { RelativeTime } from "@/components/shared/relative-time";
import { Section } from "@/components/shared/section";
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { Timeline } from "@/components/shared/timeline";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  ROLE_LABELS,
  SUBSCRIPTION_ENDED_REASON_LABELS,
  SUBSCRIPTION_PLAN_LABELS,
  SUBSCRIPTION_SOURCE_LABELS,
  TRANSACTION_KIND_LABELS,
} from "@/lib/domain/enums";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { RATING_MAX } from "@/lib/validation/reviews";
import { can } from "@/server/auth/rbac";
import { requireRole } from "@/server/auth/viewer";
import { NotFoundError } from "@/server/errors";
import { listAdminPortfolioProjects, type AdminPortfolioProjectDTO } from "@/server/services/admin/portfolio";
import { listAdminUserReviews, type AdminReviewDTO, type AdminReviewListDTO } from "@/server/services/admin/reviews";
import type { AdminUserRefDTO } from "@/server/services/admin/shared";
import { getAdminUserDetail, type AdminUserDetailDTO, type AdminUserPaymentDTO } from "@/server/services/admin/users";

export const metadata: Metadata = { title: "User" };

async function loadUser(viewer: Parameters<typeof getAdminUserDetail>[0], id: string): Promise<AdminUserDetailDTO> {
  try {
    return await getAdminUserDetail(viewer, id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}

const PAYMENT_COLUMNS: DataTableColumn<AdminUserPaymentDTO>[] = [
  {
    id: "what",
    header: "Payment",
    mobile: "title",
    cell: (payment) => (
      <Link href={adminHref("/admin/payments", { tx: payment.id, user: null })} className="font-medium text-foreground hover:underline">
        {TRANSACTION_KIND_LABELS[payment.kind]}
        {payment.plan ? ` · ${SUBSCRIPTION_PLAN_LABELS[payment.plan]}` : ""}
      </Link>
    ),
  },
  { id: "amount", header: "Amount", align: "right", cell: (payment) => <Money amount={payment.amount} /> },
  { id: "status", header: "Status", cell: (payment) => <StatusBadge kind="transaction" status={payment.status} /> },
  { id: "environment", header: "Mode", cell: (payment) => <StatusBadge kind="paymentEnvironment" status={payment.environment} /> },
  { id: "date", header: "Date", cell: (payment) => formatDate(payment.capturedAt ?? payment.createdAt) },
];

/** Shown to staff on a sample member's page (§17 staff moderation). */
const SAMPLE_ACCOUNT_NOTE = "This is a sample account. You can suspend or ban it to hide it and its listings; other changes are turned off.";

function UserLink({ user }: { user: AdminUserRefDTO | null }) {
  if (!user) return <span className="text-muted-foreground">Deleted account</span>;
  return (
    <Link href={`/admin/users/${user.id}` as Route} className="hover:underline">
      {user.fullName}
    </Link>
  );
}

/** Whether a project or review is shown, or was removed by the FORGE team and why. */
function ModerationState({ removed, reason }: { removed: boolean; reason: string | null }) {
  return (
    <div className="space-y-0.5">
      <ToneBadge tone={removed ? "danger" : "success"}>{removed ? "Removed" : "Shown"}</ToneBadge>
      {removed && reason ? <p className="max-w-64 text-xs whitespace-normal text-muted-foreground">Reason: {reason}</p> : null}
    </div>
  );
}

const PORTFOLIO_COLUMNS: DataTableColumn<AdminPortfolioProjectDTO>[] = [
  {
    id: "project",
    header: "Project",
    mobile: "title",
    className: "min-w-64",
    cell: (project) => (
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium text-foreground">{project.title}</p>
        {project.excerpt ? <p className="line-clamp-2 max-w-md text-xs whitespace-normal text-muted-foreground">{project.excerpt}</p> : null}
        {project.link ? <p className="max-w-md truncate text-xs text-muted-foreground">{project.link}</p> : null}
      </div>
    ),
  },
  { id: "images", header: "Images", align: "right", cell: (project) => formatNumber(project.imageCount) },
  { id: "added", header: "Added", cell: (project) => formatDate(project.createdAt) },
  { id: "status", header: "Status", cell: (project) => <ModerationState removed={project.removed} reason={project.moderationReason} /> },
];

/** Review columns; `counterpart` is the other member: the reviewer for reviews received, the reviewee for reviews given. */
function reviewColumns(counterpart: "reviewer" | "reviewee"): DataTableColumn<AdminReviewDTO>[] {
  return [
    {
      id: "review",
      header: "Review",
      mobile: "title",
      className: "min-w-64",
      cell: (review) => (
        <div className="min-w-0 space-y-0.5">
          <p className="flex items-center gap-1 font-medium text-foreground">
            <StarIcon className="size-3.5" aria-hidden />
            {formatNumber(review.rating)} of {RATING_MAX}
          </p>
          {review.excerpt ? <p className="line-clamp-2 max-w-md text-xs whitespace-normal text-muted-foreground">{review.excerpt}</p> : null}
        </div>
      ),
    },
    { id: counterpart, header: counterpart === "reviewer" ? "From" : "For", cell: (review) => <UserLink user={review[counterpart]} /> },
    { id: "date", header: "Date", cell: (review) => formatDate(review.createdAt) },
    { id: "status", header: "Status", cell: (review) => <ModerationState removed={review.removed} reason={review.moderationReason} /> },
  ];
}

const RECEIVED_REVIEW_COLUMNS = reviewColumns("reviewer");
const GIVEN_REVIEW_COLUMNS = reviewColumns("reviewee");

function ReviewList({
  title,
  list,
  columns,
  emptyDescription,
}: {
  title: string;
  list: AdminReviewListDTO;
  columns: DataTableColumn<AdminReviewDTO>[];
  emptyDescription: string;
}) {
  const shown = list.items.length;
  const scope = list.total > shown ? `The newest ${formatNumber(shown)} of ${formatNumber(list.total)}` : "Newest first";
  return (
    <Section title={title} description={`${scope}, removed ones included. Removing a review hides it everywhere and recalculates the rating.`}>
      <DataTable
        columns={columns}
        rows={list.items}
        getRowKey={(review) => review.id}
        caption={title}
        mobile="cards"
        rowActions={(review) => <ReviewModerationActions review={{ id: review.id, removed: review.removed, isDemo: review.isDemo }} />}
        empty={<EmptyState size="compact" icon={StarIcon} title="No reviews yet" description={emptyDescription} />}
      />
    </Section>
  );
}

export default async function AdminUserPage({ params }: PageProps<"/admin/users/[id]">) {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const { id } = await params;
  const user = await loadUser(viewer, id);

  const subject: AdminUserSubject = { id: user.id, fullName: user.fullName, role: user.role, status: user.status, isDemo: user.isDemo };
  const isSelf = viewer.id === user.id;
  const targetIsStaff = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  const isMember = user.role === "CLIENT" || user.role === "FREELANCER";
  const editable = !isSelf && !user.isDemo && !user.deleted;
  // Staff may suspend or ban a sample member to hide it and its listings (§17); every other change stays off for samples.
  const statusEditable = !isSelf && !user.deleted && (!user.isDemo || isMember);
  const canManageStatus =
    statusEditable && can(viewer.role, "admin.users.manage") && (!targetIsStaff || can(viewer.role, "admin.users.manage_admins"));
  const canChangeRole = editable && can(viewer.role, "admin.users.manage_admins");
  const canManageMembership = editable && isMember && viewer.role === "SUPER_ADMIN";
  const canSupportView = editable && isMember && user.status === "ACTIVE" && can(viewer.role, "support.view");
  const membership = user.membership;
  const hasRunningMembership = membership.status === "ACTIVE";
  const subscription = user.subscription;
  // A membership paid with Razorpay test keys: no money moved, so its source says so.
  const paidInTestMode =
    membership.source === "PAYMENT" && subscription !== null && subscription.id === membership.subscriptionId && subscription.environment === "TEST";
  // Portfolio projects and reviews are moderated with admin.reports.manage, like reported content.
  const moderatesContent = can(viewer.role, "admin.reports.manage");
  const [portfolio, reviews] = await Promise.all([
    moderatesContent && user.role === "FREELANCER" ? listAdminPortfolioProjects(viewer, user.id) : null,
    moderatesContent && isMember ? listAdminUserReviews(viewer, user.id) : null,
  ]);

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Users", href: "/admin/users" }, { label: user.fullName }]}
        title={
          <span className="flex items-center gap-3">
            {/* Decorative beside the name: the heading's accessible name is the person's name alone. */}
            <span aria-hidden="true" className="shrink-0">
              <UserAvatar name={user.fullName} src={user.avatarUrl} seed={user.id} size="lg" />
            </span>
            <span className="min-w-0 break-words">{user.fullName}</span>
          </span>
        }
        description={user.email}
        meta={
          <>
            <ToneBadge tone="neutral" hideDot>
              {user.role ? ROLE_LABELS[user.role] : "No role yet"}
            </ToneBadge>
            <StatusBadge kind="account" status={user.status} />
            {user.isDemo ? <DemoBadge /> : null}
            {user.isShowcase ? <ToneBadge tone="accent">Showcase login</ToneBadge> : null}
            {user.deleted ? <ToneBadge tone="neutral">Deleted</ToneBadge> : null}
            {isSelf ? <ToneBadge tone="info">You</ToneBadge> : null}
          </>
        }
        actions={canSupportView ? <StartSupportViewDialog user={subject} canViewMessages={can(viewer.role, "support.view_messages")} /> : null}
      />

      <div className="space-y-6">
        {user.isDemo ? (
          <Alert variant="info">
            <AlertTitle>Sample account</AlertTitle>
            <AlertDescription>{canManageStatus ? SAMPLE_ACCOUNT_NOTE : "This is a sample account. Changes to it are turned off."}</AlertDescription>
          </Alert>
        ) : null}
        {isSelf ? (
          <Alert variant="info">
            <AlertTitle>This is your account</AlertTitle>
            <AlertDescription>Staff cannot change their own status or role from here. Ask another super admin.</AlertDescription>
          </Alert>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-6">
            <Section variant="card" title="Account">
              <KeyValueList
                layout="grid"
                columns={2}
                items={[
                  { label: "Email", value: user.email, hint: user.emailVerified ? "Verified" : "Not verified yet" },
                  {
                    label: "Username",
                    value:
                      user.username && user.role === "FREELANCER" ? (
                        <Link href={`/freelancers/${user.username}` as Route} className="hover:underline">
                          @{user.username}
                        </Link>
                      ) : user.username ? (
                        `@${user.username}`
                      ) : null,
                  },
                  { label: "Joined", value: formatDateTime(user.createdAt) },
                  { label: "Last active", value: user.lastActiveAt ? <RelativeTime date={user.lastActiveAt} /> : "Never" },
                  {
                    label: "Onboarding",
                    value: user.onboardingComplete ? "Complete" : `In progress (step ${formatNumber(user.onboardingStep)})`,
                  },
                  { label: "Profile completion", value: `${formatNumber(user.profileCompletion, 0)}%` },
                ]}
              />
            </Section>

            <Section variant="card" title="Activity" description="Counts across the marketplace.">
              <KeyValueList
                layout="grid"
                columns={3}
                items={[
                  { label: "Jobs posted", value: formatNumber(user.counts.jobsPosted), hint: `${formatNumber(user.counts.openJobs)} open` },
                  { label: "Proposals sent", value: formatNumber(user.counts.proposalsSent) },
                  { label: "Contracts as client", value: formatNumber(user.counts.contractsAsClient) },
                  { label: "Contracts as freelancer", value: formatNumber(user.counts.contractsAsFreelancer) },
                  { label: "Disputes raised", value: formatNumber(user.counts.disputesRaised) },
                  {
                    label: "Reports",
                    value: `${formatNumber(user.counts.reportsAgainst)} against`,
                    hint: `${formatNumber(user.counts.reportsFiled)} filed by them`,
                  },
                ]}
              />
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm">
                {user.counts.jobsPosted > 0 ? (
                  <Link href={adminHref("/admin/jobs", { client: user.id, data: user.isDemo ? "demo" : null })} className="font-medium text-primary-strong hover:underline">
                    Their jobs
                  </Link>
                ) : null}
                {user.counts.proposalsSent > 0 ? (
                  <Link href={adminHref("/admin/applications", { user: user.id, data: user.isDemo ? "demo" : null })} className="font-medium text-primary-strong hover:underline">
                    Their proposals
                  </Link>
                ) : null}
                {user.counts.contractsAsClient + user.counts.contractsAsFreelancer > 0 ? (
                  <Link href={adminHref("/admin/contracts", { user: user.id, data: user.isDemo ? "demo" : null })} className="font-medium text-primary-strong hover:underline">
                    Their contracts
                  </Link>
                ) : null}
              </div>
            </Section>

            <Section variant="card" title="Status and role history" description="Every status or role change, with the reason given.">
              {user.statusHistory.length === 0 ? (
                <EmptyState size="compact" variant="plain" icon={HistoryIcon} title="No changes yet" description="Suspensions, bans, reactivations and role changes appear here." />
              ) : (
                <Timeline
                  items={user.statusHistory.map((item) => ({
                    id: item.id,
                    title: item.title,
                    description: [item.reason ? `Reason: ${item.reason}` : null, item.actorName ? `By ${item.actorName}` : null]
                      .filter(Boolean)
                      .join(" · "),
                    time: item.at,
                  }))}
                />
              )}
            </Section>

            {can(viewer.role, "admin.audit.read") ? (
              <Section
                title="Recent audit entries"
                description="Actions by or about this account."
                actions={
                  <Link href={adminHref("/admin/audit-logs", { target: user.id })} className="text-sm font-medium text-primary-strong hover:underline">
                    Open audit log
                  </Link>
                }
              >
                {user.recentAudit.length === 0 ? (
                  <EmptyState size="compact" icon={ScrollTextIcon} title="No audit entries yet" description="Changes made by or to this account are logged here." />
                ) : (
                  <AuditEntryList entries={user.recentAudit} />
                )}
              </Section>
            ) : null}
          </div>

          <div className="min-w-0 space-y-6">
            <Section variant="card" title="Account status">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge kind="account" status={user.status} />
                  {user.statusReason && user.status !== "ACTIVE" ? <span className="text-sm text-muted-foreground">{user.statusReason}</span> : null}
                </div>
                {canManageStatus ? (
                  <>
                    <p className="text-sm text-muted-foreground">
                      {user.isDemo
                        ? "Suspending pauses its open jobs; banning closes them. Either one hides the sample account from the marketplace. No email is sent."
                        : "Suspending pauses their open jobs; banning closes them. Both sign them out everywhere, and they get a notification with the reason."}
                    </p>
                    <UserStatusActions user={subject} />
                  </>
                ) : statusEditable && targetIsStaff ? (
                  <p className="text-sm text-muted-foreground">Only super admins can change the status of staff accounts.</p>
                ) : null}
              </div>
            </Section>

            <Section variant="card" title="Role">
              <div className="space-y-3">
                <p className="text-sm text-foreground">{user.role ? ROLE_LABELS[user.role] : "No role chosen yet"}</p>
                {user.isLastSuperAdmin ? (
                  <p className="text-sm text-muted-foreground">This is the only active super admin, so the role cannot be removed.</p>
                ) : null}
                {canChangeRole ? (
                  <ChangeRoleDialog user={subject} isLastSuperAdmin={user.isLastSuperAdmin} hasMarketplaceActivity={user.hasMarketplaceActivity} />
                ) : editable ? (
                  <p className="text-sm text-muted-foreground">Only super admins can change roles.</p>
                ) : null}
              </div>
            </Section>

            <Section variant="card" title="Membership">
              {membership.status === "STAFF" ? (
                <p className="text-sm text-muted-foreground">Staff accounts do not need a membership.</p>
              ) : !isMember && !user.isDemo ? (
                <p className="text-sm text-muted-foreground">A membership applies once the person chooses to work as a client or freelancer.</p>
              ) : (
                <div className="space-y-4">
                  <KeyValueList
                    items={[
                      { label: "Status", value: <StatusBadge kind="membership" status={membership.status} /> },
                      { label: "Plan", value: membership.plan ? SUBSCRIPTION_PLAN_LABELS[membership.plan] : null },
                      {
                        label: "Source",
                        value: user.isDemo
                          ? "Sample data"
                          : membership.source
                            ? `${SUBSCRIPTION_SOURCE_LABELS[membership.source]}${paidInTestMode ? " (test mode)" : ""}`
                            : null,
                      },
                      {
                        label: membership.status === "ACTIVE" ? "Current period ends" : "Last period ended",
                        value: membership.periodEnd ? formatDate(membership.periodEnd) : null,
                        hint: membership.cancelAtPeriodEnd ? "Will not renew" : undefined,
                      },
                      {
                        label: "Ended because",
                        value: subscription?.endedReason ? SUBSCRIPTION_ENDED_REASON_LABELS[subscription.endedReason] : null,
                      },
                      { label: "Note", value: subscription?.grantNote ?? null },
                    ].filter((item) => item.value !== null)}
                  />
                  {canManageMembership ? (
                    <div className="flex flex-wrap gap-2">
                      <GrantMembershipDialog user={subject} hasRunningMembership={hasRunningMembership} />
                      {hasRunningMembership ? <RevokeMembershipDialog user={subject} /> : null}
                    </div>
                  ) : editable && isMember ? (
                    <p className="text-sm text-muted-foreground">Only super admins can grant or revoke memberships.</p>
                  ) : null}
                </div>
              )}
            </Section>
          </div>
        </div>

        {portfolio ? (
          <Section
            title="Portfolio"
            description="Projects on this freelancer's profile, newest first, and any the FORGE team removed. Removing a project hides it from the profile and from proposals that included it."
          >
            <DataTable
              columns={PORTFOLIO_COLUMNS}
              rows={portfolio}
              getRowKey={(project) => project.id}
              caption="Portfolio projects"
              mobile="cards"
              rowActions={(project) => (
                <PortfolioModerationActions project={{ id: project.id, title: project.title, removed: project.removed, isDemo: project.isDemo }} />
              )}
              empty={
                <EmptyState size="compact" icon={FolderOpenIcon} title="No portfolio projects" description="Projects appear here once the freelancer adds them." />
              }
            />
          </Section>
        ) : null}

        {reviews ? (
          <>
            <ReviewList
              title="Reviews received"
              list={reviews.received}
              columns={RECEIVED_REVIEW_COLUMNS}
              emptyDescription="Reviews appear here once a contract is completed and the other side leaves one."
            />
            <ReviewList
              title="Reviews given"
              list={reviews.given}
              columns={GIVEN_REVIEW_COLUMNS}
              emptyDescription="Reviews this member leaves after a completed contract appear here."
            />
          </>
        ) : null}

        {isMember || user.payments.length > 0 ? (
          <Section title="Membership payments" description="Membership payments and refunds for this account, newest first.">
            <DataTable
              columns={PAYMENT_COLUMNS}
              rows={user.payments}
              getRowKey={(payment) => payment.id}
              caption="Membership payments"
              mobile="cards"
              empty={
                <EmptyState
                  size="compact"
                  icon={CreditCardIcon}
                  title="No membership payments"
                  description="Payments appear here once this person checks out a membership."
                />
              }
            />
          </Section>
        ) : null}
      </div>
    </>
  );
}
