import Link from "next/link";
import { ArrowLeftIcon, BriefcaseBusinessIcon, FlaskConicalIcon, HandshakeIcon, Maximize2Icon, UsersRoundIcon, WalletIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { DemoBadge } from "@/components/shared/demo-badge";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Section } from "@/components/shared/section";
import { StatCard, StatGrid } from "@/components/shared/stat-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { UserAvatar } from "@/components/shared/user-avatar";
import { AppShellFrame } from "@/components/layout/app-shell-frame";
import { AnnouncementList } from "@/components/layout/announcement-list";
import type { ClientViewer } from "@/components/layout/client-viewer";
import { AREA_NAV, navPathsOf, toRoute, userMenuLinks, type AppArea } from "@/components/layout/nav";
import { lockedNavPaths } from "@/components/layout/nav-locks";
import { MembershipBanner } from "@/components/layout/membership-banner";
import type { NotificationSummaryView } from "@/components/layout/notification-bell";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import { MEMBERSHIP_STATUS_LABELS, ROLE_LABELS } from "@/lib/domain/enums";
import { SAMPLE_NOW, SAMPLE_PROPOSALS, SAMPLE_VIEWERS, STYLE_GUIDE_PATH, type SampleProposal } from "./samples";

export const SHELL_AREAS: readonly AppArea[] = ["freelancer", "client", "admin"];

export function isShellArea(value: string): value is AppArea {
  return SHELL_AREAS.some((area) => area === value);
}

export const SAMPLE_NOTIFICATIONS: NotificationSummaryView = {
  unreadCount: 2,
  latest: [
    {
      id: "styleguide-n1",
      type: "PROPOSAL_SHORTLISTED",
      title: "Your proposal was shortlisted",
      body: "Checkout redesign for a D2C store",
      link: null,
      readAt: null,
      createdAt: "2026-12-11T09:10:00.000Z",
      isDemo: false,
    },
    {
      id: "styleguide-n2",
      type: "MESSAGE_RECEIVED",
      title: "New message from Arjun Mehta",
      body: "Could you share the Figma file before Friday?",
      link: null,
      readAt: null,
      createdAt: "2026-12-11T07:45:00.000Z",
      isDemo: false,
    },
    {
      id: "styleguide-n3",
      type: "MILESTONE_APPROVED",
      title: "Milestone approved",
      body: "Wireframes and user flows",
      link: null,
      readAt: "2026-12-10T18:00:00.000Z",
      createdAt: "2026-12-10T16:20:00.000Z",
      isDemo: true,
    },
  ],
  unreadMessages: 3,
};

/** Sample proposal columns. Demo markers are for staff only (§17): the admin console shows them, member areas never do. */
function proposalColumns(area: AppArea): DataTableColumn<SampleProposal>[] {
  return [
    {
      id: "freelancer",
      header: "Freelancer",
      mobile: "title",
      cell: (row) => (
        <span className="flex items-center gap-2">
          <UserAvatar name={row.freelancer} seed={row.id} size="sm" />
          <span className="font-medium">{row.freelancer}</span>
          {area === "admin" && row.isDemo ? <DemoBadge /> : null}
        </span>
      ),
    },
    ...SHARED_COLUMNS,
  ];
}

const SHARED_COLUMNS: DataTableColumn<SampleProposal>[] = [
  { id: "job", header: "Job", className: "max-w-64 truncate", cell: (row) => row.job },
  { id: "bid", header: "Bid", align: "right", cell: (row) => <Money amount={row.bid} /> },
  { id: "status", header: "Status", cell: (row) => <StatusBadge kind="proposal" status={row.status} /> },
];

const AREA_CONTENT: Record<AppArea, { title: string; description: string; tableTitle: string }> = {
  freelancer: {
    title: "Welcome back, Meera",
    description: "Your proposals, contracts and earnings at a glance.",
    tableTitle: "Proposals on jobs you follow",
  },
  client: {
    title: "Hiring overview",
    description: "Open jobs, new proposals and contracts that need your attention.",
    tableTitle: "New proposals",
  },
  admin: {
    title: "Marketplace overview",
    description: "Production figures only. Demo records are counted separately.",
    tableTitle: "Latest proposals",
  },
};

function SampleContent({ area }: { area: AppArea }) {
  const content = AREA_CONTENT[area];
  const action = AREA_NAV[area].primaryAction;
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Sample page"
        title={content.title}
        description={content.description}
        actions={
          action ? (
            <Button asChild>
              <Link href={action.href}>{action.title}</Link>
            </Button>
          ) : (
            <Button asChild variant="outline">
              <Link href={toRoute("/admin/analytics")}>Open analytics</Link>
            </Button>
          )
        }
        className="pb-0"
      />
      <StatGrid>
        <StatCard
          label={area === "admin" ? "Active members" : "Open proposals"}
          value="24"
          icon={UsersRoundIcon}
          trend={{ value: "4", direction: "up", label: "this week" }}
        />
        <StatCard label="Active contracts" value="3" icon={HandshakeIcon} hint="2 milestones due" />
        <StatCard
          label={area === "freelancer" ? "Earned this month" : "Paid this month"}
          value={<Money amount={18_450_000} compact />}
          icon={WalletIcon}
          trend={{ value: "12%", direction: "up", label: "vs November" }}
        />
        <StatCard label="Open jobs" value="5" icon={BriefcaseBusinessIcon} hint="1 closes tomorrow" />
      </StatGrid>
      <Section title={content.tableTitle} variant="card" flush>
        <DataTable
          columns={proposalColumns(area)}
          rows={SAMPLE_PROPOSALS.slice(0, 4)}
          getRowKey={(row) => row.id}
          mobile="cards"
          caption={content.tableTitle}
          className="rounded-none border-0 shadow-none"
        />
      </Section>
    </div>
  );
}

function SampleViewerNotice({ area, viewer, bounded }: { area: AppArea; viewer: ClientViewer; bounded: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-dashed bg-muted/70 px-4 py-1.5 type-caption text-muted-foreground lg:px-6">
      <FlaskConicalIcon className="size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="font-semibold text-foreground">Sample viewer (style guide only):</span> {viewer.fullName},{" "}
        {viewer.role ? ROLE_LABELS[viewer.role] : "No role yet"} · Membership: {MEMBERSHIP_STATUS_LABELS[viewer.membership.status].toLowerCase()}.
        Not a real account; notifications and session actions are inert.
      </span>
      {bounded ? (
        <Link href={toRoute(`${STYLE_GUIDE_PATH}/shell/${area}`)} className="inline-flex items-center gap-1 font-medium text-foreground hover:underline">
          <Maximize2Icon className="size-3" aria-hidden />
          Open full screen
        </Link>
      ) : (
        <Link href={toRoute(`${STYLE_GUIDE_PATH}#app-shells`)} className="inline-flex items-center gap-1 font-medium text-foreground hover:underline">
          <ArrowLeftIcon className="size-3" aria-hidden />
          Back to style guide
        </Link>
      )}
    </div>
  );
}

function NonMemberSampleContent() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Sample page"
        title="Your profile"
        description="Profile, portfolio, settings and notifications work before you join. Finding work and sending proposals need a membership."
        actions={
          <Button asChild>
            <Link href={toRoute("/membership")}>Become a member</Link>
          </Button>
        }
        className="pb-0"
      />
    </div>
  );
}

export interface ShellPreviewProps {
  area: AppArea;
  /** Overrides the area's sample viewer (for example a non-member, whose member-only links are locked). */
  viewer?: ClientViewer;
  /** Path to highlight in the sidebar; defaults to the area home. */
  activePath?: string;
  bounded?: boolean;
}

/** An app-shell preview for one area with a labelled sample viewer and sample page content. */
export function ShellPreview({ area, viewer = SAMPLE_VIEWERS[area], activePath = String(AREA_NAV[area].home), bounded = true }: ShellPreviewProps) {
  return (
    <ViewerProvider viewer={viewer}>
      <AppShellFrame
        area={area}
        viewer={viewer}
        lockedPaths={lockedNavPaths(viewer, [...navPathsOf(AREA_NAV[area]), ...userMenuLinks(viewer).map((link) => String(link.href))])}
        checkoutOpen
        bounded={bounded}
        sampleNotifications={SAMPLE_NOTIFICATIONS}
        activePath={activePath}
        banners={
          <>
            <SampleViewerNotice area={area} viewer={viewer} bounded={bounded} />
            <MembershipBanner viewer={viewer} checkoutOpen now={SAMPLE_NOW} />
            {area === "client" ? (
              <AnnouncementList
                items={[
                  {
                    id: "styleguide-announcement",
                    title: "Scheduled maintenance:",
                    body: "FORGE is read-only on Sunday 14 December from 02:00 to 03:00 IST.",
                    level: "INFO",
                  },
                ]}
              />
            ) : null}
          </>
        }
      >
        {viewer.membership.hasAccess ? <SampleContent area={area} /> : <NonMemberSampleContent />}
      </AppShellFrame>
    </ViewerProvider>
  );
}
