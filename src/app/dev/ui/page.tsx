import type * as React from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRightIcon,
  BadgeCheckIcon,
  BriefcaseBusinessIcon,
  CircleCheckIcon,
  DownloadIcon,
  FileTextIcon,
  HandshakeIcon,
  InboxIcon,
  InfoIcon,
  PencilIcon,
  PlusIcon,
  SearchXIcon,
  SendIcon,
  TriangleAlertIcon,
  UserPlusIcon,
  WalletIcon,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Logo, LogoMark } from "@/components/brand/logo";
import { Container } from "@/components/shared/container";
import { CopyButton } from "@/components/shared/copy-button";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { DemoBadge } from "@/components/shared/demo-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { FilterBar } from "@/components/shared/filter-bar";
import { KeyValueList } from "@/components/shared/key-value-list";
import { StatsSkeleton, TableSkeleton } from "@/components/shared/loading-skeleton";
import { Money, MoneyRange } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { RelativeTime } from "@/components/shared/relative-time";
import { RichTextDisplay } from "@/components/shared/rich-text-display";
import { Section } from "@/components/shared/section";
import { StatCard, StatGrid } from "@/components/shared/stat-card";
import {
  STATUS_DEFINITIONS,
  StatusBadge,
  ToneBadge,
  type StatusKind,
  type StatusTone,
} from "@/components/shared/status-badge";
import { Stepper } from "@/components/shared/stepper";
import { Timeline } from "@/components/shared/timeline";
import { UserAvatar, type UserAvatarSize } from "@/components/shared/user-avatar";
import { AnnouncementList } from "@/components/layout/announcement-list";
import { DemoEnvironmentBar } from "@/components/layout/demo-environment-banner";
import { EmailVerificationBanner } from "@/components/layout/email-verification-banner";
import { MembershipBanner } from "@/components/layout/membership-banner";
import { toRoute } from "@/components/layout/nav";
import { SupportViewBar } from "@/components/layout/support-view-banner";
import { PROPOSAL_STATUSES, PROPOSAL_STATUS_LABELS } from "@/lib/domain/enums";
import { absoluteUrl, isProduction } from "@/lib/env";
import { formatDate, formatDateTime, pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FormDemo } from "./_components/form-demo";
import { ConfirmDialogDemo, ToastDemo } from "./_components/interactive-demos";
import {
  SAMPLE_MEMBERSHIP_STATES,
  SAMPLE_NON_MEMBER_VIEWER,
  SAMPLE_NOW,
  SAMPLE_PROPOSALS,
  SAMPLE_RICH_TEXT,
  SAMPLE_SUPPORT_VIEWER,
  SAMPLE_UNVERIFIED_VIEWER,
  STYLE_GUIDE_PATH,
  type SampleProposal,
} from "./_components/samples";
import { SHELL_AREAS, ShellPreview } from "./_components/shell-preview";

export const metadata: Metadata = {
  title: "Style guide",
  robots: { index: false, follow: false },
};

const SECTIONS = [
  { id: "brand", title: "Brand" },
  { id: "colour", title: "Colour" },
  { id: "typography", title: "Typography" },
  { id: "buttons", title: "Buttons" },
  { id: "badges", title: "Badges and status" },
  { id: "forms", title: "Forms" },
  { id: "page-structure", title: "Page structure" },
  { id: "tables", title: "Tables and filters" },
  { id: "feedback", title: "Feedback" },
  { id: "overlays", title: "Dialogs and toasts" },
  { id: "people-and-values", title: "People and values" },
  { id: "content", title: "Content" },
  { id: "banners", title: "Banners" },
  { id: "app-shells", title: "App shells" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

function sectionTitle(id: SectionId): string {
  return SECTIONS.find((section) => section.id === id)?.title ?? id;
}

/* ---------- Layout helpers for this page ---------- */

function GuideSection({ id, description, children }: { id: SectionId; description: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-16 space-y-6 border-t py-10 first:border-t-0">
      <div className="max-w-2xl space-y-1">
        <h2 id={`${id}-heading`} className="type-title-2 text-foreground">
          {sectionTitle(id)}
        </h2>
        <p className="text-pretty text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

function Specimen({
  label,
  note,
  surface = "card",
  wide = false,
  className,
  children,
}: {
  label: string;
  note?: string;
  surface?: "card" | "page" | "ink" | "bare";
  /** Span both columns of a two-column specimen grid. */
  wide?: boolean;
  /** Classes for the specimen surface. */
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <figure className={cn("min-w-0 space-y-2", wide && "lg:col-span-2")}>
      <figcaption className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="type-overline text-muted-foreground">{label}</span>
        {note ? <span className="type-caption text-muted-foreground">{note}</span> : null}
      </figcaption>
      <div
        className={cn(
          surface === "card" && "rounded-lg border bg-card p-5 shadow-2xs",
          surface === "page" && "rounded-lg border bg-background p-5",
          surface === "ink" && "forge-grid rounded-lg bg-inverse p-5 text-inverse-foreground",
          className,
        )}
      >
        {children}
      </div>
    </figure>
  );
}

function Row({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("flex flex-wrap items-center gap-3", className)}>{children}</div>;
}

/* ---------- Colour ---------- */

interface SwatchDefinition {
  token: string;
  name: string;
  use: string;
}

const COLOUR_GROUPS: { title: string; description: string; swatches: SwatchDefinition[] }[] = [
  {
    title: "Graphite neutrals",
    description: "Surfaces, text and hairlines. Most of every screen.",
    swatches: [
      { token: "background", name: "Background", use: "Page canvas" },
      { token: "card", name: "Card", use: "Raised surfaces" },
      { token: "muted", name: "Muted", use: "Table headers, wells" },
      { token: "secondary", name: "Secondary", use: "Secondary buttons, skeletons" },
      { token: "border", name: "Border", use: "Hairlines" },
      { token: "input", name: "Input", use: "Field borders" },
      { token: "muted-foreground", name: "Muted text", use: "Hints, captions" },
      { token: "foreground", name: "Foreground", use: "Body text, headings" },
    ],
  },
  {
    title: "Ember",
    description: "The single accent: primary actions, the active nav item and key highlights.",
    swatches: [
      { token: "primary", name: "Primary", use: "Primary buttons" },
      { token: "primary-hover", name: "Primary hover", use: "Pressed and hover" },
      { token: "primary-strong", name: "Primary strong", use: "Ember text on light" },
      { token: "primary-soft", name: "Primary soft", use: "Highlighted rows, accent badges" },
      { token: "ember-bright", name: "Ember bright", use: "Accents on ink" },
    ],
  },
  {
    title: "Steel blue",
    description: "Information and focus. Never used for actions.",
    swatches: [
      { token: "info", name: "Info", use: "Info text and icons" },
      { token: "info-soft", name: "Info soft", use: "Info banners, badges" },
      { token: "ring", name: "Focus ring", use: "Keyboard focus" },
    ],
  },
  {
    title: "Status",
    description: "Success, warning and danger. Always paired with a label or an icon.",
    swatches: [
      { token: "success", name: "Success", use: "Paid, approved, active" },
      { token: "success-soft", name: "Success soft", use: "Success badges" },
      { token: "warning", name: "Warning", use: "Pending, expiring" },
      { token: "warning-soft", name: "Warning soft", use: "Warning banners" },
      { token: "destructive", name: "Danger", use: "Errors, destructive actions" },
      { token: "destructive-soft", name: "Danger soft", use: "Error badges" },
    ],
  },
  {
    title: "Ink",
    description: "Inverse surfaces: the auth brand panel and the support-view bar.",
    swatches: [
      { token: "inverse", name: "Ink", use: "Inverse surface" },
      { token: "inverse-foreground", name: "Ink text", use: "Text on ink" },
      { token: "inverse-muted", name: "Ink muted", use: "Secondary text on ink" },
    ],
  },
  {
    title: "Charts",
    description: "Categorical order for admin analytics: teal, ember, plum, ochre, steel. Assign in this order; never cycle.",
    swatches: [
      { token: "chart-1", name: "Chart 1", use: "Teal" },
      { token: "chart-2", name: "Chart 2", use: "Ember" },
      { token: "chart-3", name: "Chart 3", use: "Plum" },
      { token: "chart-4", name: "Chart 4", use: "Ochre" },
      { token: "chart-5", name: "Chart 5", use: "Steel" },
    ],
  },
];

function Swatch({ token, name, use }: SwatchDefinition) {
  return (
    <li className="min-w-0 space-y-2">
      <div className="h-14 rounded-md border shadow-2xs" style={{ background: `var(--${token})` }} />
      <div className="space-y-0.5">
        <p className="type-label text-foreground">{name}</p>
        <p className="truncate font-mono type-caption text-muted-foreground">--{token}</p>
        <p className="type-caption text-muted-foreground">{use}</p>
      </div>
    </li>
  );
}

/* ---------- Typography ---------- */

const TYPE_SPECIMENS: { className: string; name: string; spec: string; sample: string }[] = [
  { className: "type-display", name: "Display", spec: "32–44 px · marketing heroes only", sample: "Build. Connect. Earn." },
  { className: "type-title-1", name: "Title 1", spec: "24–30 px · marketing sections", sample: "Find freelancers for your next project" },
  { className: "type-title-2", name: "Title 2", spec: "22 px · page titles", sample: "Checkout redesign for a D2C store" },
  { className: "type-title-3", name: "Title 3", spec: "17 px · section titles", sample: "Proposals" },
  { className: "type-title-4", name: "Title 4", spec: "15 px · card titles", sample: "Milestone 2: checkout flow" },
  {
    className: "type-lead",
    name: "Lead",
    spec: "17 px · intro paragraphs",
    sample: "Clients post work, freelancers send proposals, and every payment is tied to an approved milestone.",
  },
  {
    className: "type-body-lg",
    name: "Body large",
    spec: "16 px · long-form reading",
    sample: "Job descriptions and profiles use the larger body size on public pages.",
  },
  {
    className: "type-body",
    name: "Body",
    spec: "14 px · app default",
    sample: "Body text is 14 px on a 22 px line. App screens use it for almost everything.",
  },
  { className: "type-label", name: "Label", spec: "13 px medium · field labels", sample: "Budget per milestone" },
  { className: "type-caption", name: "Caption", spec: "12 px · hints and metadata", sample: "Posted 3 days ago · 12 proposals" },
  { className: "type-overline", name: "Overline", spec: "11 px caps · group labels", sample: "Account" },
  { className: "type-figure", name: "Figure", spec: "Mono, tabular · money and ids", sample: "₹1,25,000.00 · INV-2026-000184" },
];

/* ---------- Status catalogue ---------- */

const STATUS_KIND_LABELS: Record<StatusKind, string> = {
  account: "Account",
  availability: "Availability",
  job: "Job",
  moderation: "Moderation",
  proposal: "Proposal",
  invitation: "Invitation",
  contract: "Contract",
  milestone: "Milestone",
  milestonePayment: "Milestone payment",
  dispute: "Dispute",
  report: "Report",
  transaction: "Transaction",
  subscription: "Subscription record",
  membership: "Membership (viewer)",
  invoice: "Invoice",
  withdrawal: "Withdrawal",
  webhookEvent: "Webhook event",
  demoBatch: "Demo batch",
  contact: "Contact message",
  email: "Email",
  paymentEnvironment: "Payment environment",
};

const STATUS_KINDS = Object.keys(STATUS_KIND_LABELS) as StatusKind[];

function StatusCatalogue({ kind }: { kind: StatusKind }) {
  const definition: { labels: Record<string, string>; tones: Record<string, StatusTone> } = STATUS_DEFINITIONS[kind];
  return (
    <li className="space-y-2.5 rounded-lg border bg-card p-4 shadow-2xs">
      <p className="type-title-4 text-foreground">{STATUS_KIND_LABELS[kind]}</p>
      <div className="flex flex-wrap gap-1.5">
        {Object.entries(definition.labels).map(([value, label]) => (
          <ToneBadge key={value} tone={definition.tones[value] ?? "neutral"}>
            {label}
          </ToneBadge>
        ))}
      </div>
    </li>
  );
}

/* ---------- Sample proposals table (URL-driven) ---------- */

const PAGE_SIZE = 5;
const SORT_KEYS = ["freelancer", "bid", "submitted"] as const;
type SortKey = (typeof SORT_KEYS)[number];
type SearchParams = Record<string, string | string[] | undefined>;

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function compareProposals(a: SampleProposal, b: SampleProposal, sort: SortKey): number {
  if (sort === "freelancer") return a.freelancer.localeCompare(b.freelancer, "en-IN");
  if (sort === "bid") return a.bid - b.bid;
  return a.submittedAt.localeCompare(b.submittedAt);
}

function querySampleProposals(params: SearchParams) {
  const q = firstParam(params.q).trim().toLowerCase();
  const statusParam = firstParam(params.status);
  const status = PROPOSAL_STATUSES.find((value) => value === statusParam);
  const hideDemo = firstParam(params.hideDemo) === "1";
  const sortParam = firstParam(params.sort);
  const sortKey = SORT_KEYS.find((key) => key === sortParam);
  const sort: SortKey = sortKey ?? "submitted";
  const direction = sortKey ? (firstParam(params.dir) === "desc" ? "desc" : "asc") : "desc";

  const filtered = SAMPLE_PROPOSALS.filter(
    (row) =>
      (!q || row.freelancer.toLowerCase().includes(q) || row.job.toLowerCase().includes(q)) &&
      (!status || row.status === status) &&
      (!hideDemo || !row.isDemo),
  ).sort((a, b) => compareProposals(a, b, sort) * (direction === "asc" ? 1 : -1));

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const requested = Number.parseInt(firstParam(params.page), 10);
  const page = Number.isFinite(requested) ? Math.min(Math.max(requested, 1), totalPages) : 1;
  return { rows: filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total, totalPages, page };
}

const PROPOSAL_COLUMNS: DataTableColumn<SampleProposal>[] = [
  {
    id: "freelancer",
    header: "Freelancer",
    sortKey: "freelancer",
    mobile: "title",
    cell: (row) => (
      <span className="flex items-center gap-2">
        <UserAvatar name={row.freelancer} seed={row.id} size="sm" />
        <span className="font-medium whitespace-nowrap">{row.freelancer}</span>
        {row.isDemo ? <DemoBadge /> : null}
      </span>
    ),
  },
  { id: "job", header: "Job", className: "min-w-48", cell: (row) => row.job },
  { id: "bid", header: "Bid", sortKey: "bid", defaultDirection: "desc", align: "right", cell: (row) => <Money amount={row.bid} /> },
  {
    id: "delivery",
    header: "Delivery",
    align: "right",
    className: "whitespace-nowrap",
    cell: (row) => pluralize(row.deliveryDays, "day"),
  },
  { id: "status", header: "Status", cell: (row) => <StatusBadge kind="proposal" status={row.status} /> },
  {
    id: "submitted",
    header: "Submitted",
    sortKey: "submitted",
    defaultDirection: "desc",
    className: "whitespace-nowrap",
    cell: (row) => formatDate(row.submittedAt),
  },
];

/* ---------- Page ---------- */

const AVATAR_SIZES: UserAvatarSize[] = ["xs", "sm", "md", "lg", "xl", "2xl"];
const AVATAR_NAMES = ["Ananya Krishnan", "Rohan Desai", "Fatima Sheikh", "Vikram Joshi", "Sneha Pillai", "Karthik Rao"];

export default async function StyleGuidePage({ searchParams }: PageProps<"/dev/ui">) {
  if (isProduction()) notFound();
  const { rows, total, totalPages, page } = querySampleProposals(await searchParams);

  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b bg-card">
        <Container className="flex flex-col gap-5 py-8 md:flex-row md:items-end md:justify-between">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <Logo size={26} />
              <ToneBadge tone="info">Development only</ToneBadge>
            </div>
            <h1 className="type-title-1 text-foreground">Style guide</h1>
            <p className="max-w-2xl text-pretty text-muted-foreground">
              Tokens, components and app shells for FORGE. This page returns 404 in production. Every person, amount and message on it is
              sample content, and controls only act on this page, except the file upload in the form demo, which uses the real upload
              endpoint and needs a signed-in account.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href={toRoute("/")}>
              Marketplace home
              <ArrowRightIcon data-icon="inline-end" aria-hidden />
            </Link>
          </Button>
        </Container>
      </header>

      <nav aria-label="Style guide sections" className="sticky top-0 z-30 border-b bg-background">
        <Container>
          <ul className="-mx-2 flex gap-0.5 overflow-x-auto py-2">
            {SECTIONS.map((section) => (
              <li key={section.id} className="shrink-0">
                <a
                  href={`#${section.id}`}
                  className="block rounded-md px-2 py-1 type-label font-normal text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {section.title}
                </a>
              </li>
            ))}
          </ul>
        </Container>
      </nav>

      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
        <Container className="pb-20">
          {/* Brand */}
          <GuideSection id="brand" description="The mark is a forged F whose middle arm is a detached ember bar, the spark struck off the stem. Mark and wordmark are drawn as paths, so they render the same in the app, the icon and the sharing image. Use the lockup in headers and the mark alone where space is tight.">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <Specimen label="Lockup" note="24 and 32 px">
                <div className="flex flex-col items-start gap-4">
                  <Logo size={32} />
                  <Logo size={24} />
                </div>
              </Specimen>
              <Specimen label="Mark" note="48, 32 and 20 px">
                <Row className="gap-4">
                  <LogoMark size={48} title="FORGE" />
                  <LogoMark size={32} title="FORGE" />
                  <LogoMark size={20} title="FORGE" />
                </Row>
              </Specimen>
              <Specimen label="Inverse" note="On ink" surface="ink">
                <div className="flex flex-col items-start gap-4">
                  <Logo size={32} tone="inverse" />
                  <LogoMark size={32} tone="inverse" title="FORGE" />
                </div>
              </Specimen>
              <Specimen label="Mono" note="Print and single-colour use">
                <div className="flex flex-col items-start gap-4">
                  <Logo size={32} tone="mono" />
                  <LogoMark size={32} tone="mono" title="FORGE" />
                </div>
              </Specimen>
            </div>
            <Specimen label="Open Graph image" note="1200 × 630, generated by src/app/opengraph-image.tsx">
              <Image
                src="/opengraph-image"
                alt="FORGE social sharing image"
                width={1200}
                height={630}
                unoptimized
                className="h-auto w-full max-w-xl rounded-md border"
              />
            </Specimen>
          </GuideSection>

          {/* Colour */}
          <GuideSection id="colour" description="Light theme only. Text colours meet WCAG AA (at least 4.5:1) on the surfaces they are used on, and the focus ring is at least 3:1. Use the semantic tokens, never raw colour values.">
            <div className="space-y-8">
              {COLOUR_GROUPS.map((group) => (
                <div key={group.title} className="space-y-3">
                  <div>
                    <h3 className="type-title-4 text-foreground">{group.title}</h3>
                    <p className="type-caption text-muted-foreground">{group.description}</p>
                  </div>
                  <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-8">
                    {group.swatches.map((swatch) => (
                      <Swatch key={swatch.token} {...swatch} />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </GuideSection>

          {/* Typography */}
          <GuideSection id="typography" description="Schibsted Grotesk for headings, Instrument Sans for text, IBM Plex Mono for figures. Use the type-* utilities instead of ad-hoc sizes; nothing goes above 44 px.">
            <div className="divide-y rounded-lg border bg-card shadow-2xs">
              {TYPE_SPECIMENS.map((specimen) => (
                <div key={specimen.className} className="grid gap-2 px-5 py-4 md:grid-cols-[13rem_1fr] md:items-baseline md:gap-6">
                  <div className="space-y-0.5">
                    <p className="type-label text-foreground">{specimen.name}</p>
                    <p className="font-mono type-caption text-muted-foreground">{specimen.className}</p>
                    <p className="type-caption text-muted-foreground">{specimen.spec}</p>
                  </div>
                  <p className={cn("min-w-0", specimen.className)}>{specimen.sample}</p>
                </div>
              ))}
            </div>
          </GuideSection>

          {/* Buttons */}
          <GuideSection id="buttons" description="One primary (ember) button per view. Destructive actions are soft red and always confirm. Icon-only buttons carry an accessible name and a tooltip.">
            <div className="grid gap-4 lg:grid-cols-2">
              <Specimen label="Variants">
                <Row>
                  <Button>Post a job</Button>
                  <Button variant="secondary">Save draft</Button>
                  <Button variant="outline">Preview</Button>
                  <Button variant="ghost">Cancel</Button>
                  <Button variant="destructive">Withdraw</Button>
                  <Button variant="link">View details</Button>
                </Row>
              </Specimen>
              <Specimen label="Sizes" note="xs, sm, default, lg, xl">
                <Row>
                  <Button size="xs">Extra small</Button>
                  <Button size="sm">Small</Button>
                  <Button>Default</Button>
                  <Button size="lg">Large</Button>
                  <Button size="xl">Extra large</Button>
                </Row>
              </Specimen>
              <Specimen label="With icons">
                <Row>
                  <Button>
                    <PlusIcon data-icon="inline-start" aria-hidden />
                    Add milestone
                  </Button>
                  <Button variant="outline">
                    Continue
                    <ArrowRightIcon data-icon="inline-end" aria-hidden />
                  </Button>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button variant="outline" size="icon" aria-label="Download invoice">
                        <DownloadIcon aria-hidden />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Download invoice</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label="Edit milestone">
                        <PencilIcon aria-hidden />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Edit milestone</TooltipContent>
                  </Tooltip>
                </Row>
              </Specimen>
              <Specimen label="States">
                <Row>
                  <Button disabled>Disabled</Button>
                  <Button disabled>
                    <Spinner data-icon="inline-start" aria-hidden />
                    Sending proposal
                  </Button>
                  <Button variant="outline" disabled>
                    <SendIcon data-icon="inline-start" aria-hidden />
                    Read-only in support view
                  </Button>
                </Row>
              </Specimen>
              <Specimen label="On ink" surface="ink" wide>
                <Row>
                  <Button variant="inverse">End support view</Button>
                  <Button variant="inverse" size="sm">
                    Small inverse
                  </Button>
                </Row>
              </Specimen>
            </div>
          </GuideSection>

          {/* Badges */}
          <GuideSection id="badges" description="Status badges come from one map per enum, so the same status always has the same label and tone. The dot and the label carry meaning; colour is never the only signal.">
            <div className="grid gap-4 lg:grid-cols-3">
              <Specimen label="Badge variants">
                <Row className="gap-2">
                  <Badge>Default</Badge>
                  <Badge variant="secondary">Secondary</Badge>
                  <Badge variant="outline">Outline</Badge>
                  <Badge variant="muted">Muted</Badge>
                  <Badge variant="info">Info</Badge>
                  <Badge variant="success">Success</Badge>
                  <Badge variant="warning">Warning</Badge>
                  <Badge variant="destructive">Destructive</Badge>
                  <Badge variant="ember">Ember</Badge>
                </Row>
              </Specimen>
              <Specimen label="Tones" note="ToneBadge">
                <Row className="gap-2">
                  <ToneBadge tone="neutral">Neutral</ToneBadge>
                  <ToneBadge tone="info">Info</ToneBadge>
                  <ToneBadge tone="success">Success</ToneBadge>
                  <ToneBadge tone="warning">Warning</ToneBadge>
                  <ToneBadge tone="danger">Danger</ToneBadge>
                  <ToneBadge tone="accent">Accent</ToneBadge>
                </Row>
              </Specimen>
              <Specimen label="Markers" note="DemoBadge is for admin pages only (§17); member-facing pages never mark items as demo">
                <Row className="gap-2">
                  <DemoBadge />
                  <Badge variant="outline">
                    <BadgeCheckIcon data-icon="inline-start" aria-hidden />
                    Verified
                  </Badge>
                </Row>
              </Specimen>
            </div>
            <div className="space-y-3">
              <h3 className="type-title-4 text-foreground">Every status</h3>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {STATUS_KINDS.map((kind) => (
                  <StatusCatalogue key={kind} kind={kind} />
                ))}
              </ul>
            </div>
          </GuideSection>

          {/* Forms */}
          <GuideSection id="forms" description="Every field wrapper is wired to React Hook Form and Zod. Labels sit above fields, hints below, errors replace hints. Server errors map onto fields with applyActionError.">
            <Specimen label="Post a job" note="Submit to validate; “Show a server error” applies a sample action error">
              <div className="max-w-3xl">
                <FormDemo />
              </div>
            </Specimen>
          </GuideSection>

          {/* Page structure */}
          <GuideSection id="page-structure" description="App pages start with one PageHeader, then Sections and StatCards. The app shell already provides the max-width container and padding.">
            <Specimen label="PageHeader" surface="page">
              <PageHeader
                breadcrumbs={[{ label: "My jobs", href: toRoute("/client/jobs") }, { label: "Checkout redesign for a D2C store" }]}
                eyebrow="Fixed-price job"
                title="Checkout redesign for a D2C store"
                description="Redesign the cart and checkout of a Shopify store selling handmade ceramics. Figma deliverables, two rounds of revisions."
                meta={
                  <>
                    <StatusBadge kind="job" status="OPEN" />
                    <span className="type-caption text-muted-foreground">Posted {formatDate("2026-12-08T10:00:00.000Z")}</span>
                    <span className="type-caption text-muted-foreground">{pluralize(12, "proposal")}</span>
                  </>
                }
                actions={
                  <>
                    <Button variant="outline">
                      <PencilIcon data-icon="inline-start" aria-hidden />
                      Edit job
                    </Button>
                    <Button>
                      <UserPlusIcon data-icon="inline-start" aria-hidden />
                      Invite freelancers
                    </Button>
                  </>
                }
                className="pb-0"
              />
            </Specimen>
            <Specimen label="StatGrid and StatCard" surface="page">
              <StatGrid>
                <StatCard label="Open jobs" value="5" icon={BriefcaseBusinessIcon} hint="1 closes tomorrow" />
                <StatCard
                  label="Proposals this week"
                  value="38"
                  icon={FileTextIcon}
                  trend={{ value: "18%", direction: "up", label: "vs last week" }}
                />
                <StatCard
                  label="Dispute rate"
                  value="1.2%"
                  icon={HandshakeIcon}
                  trend={{ value: "0.4 pts", direction: "down", sentiment: "positive", label: "vs November" }}
                />
                <StatCard
                  label="Payments recorded"
                  value={<Money amount={425_000_000} compact />}
                  icon={WalletIcon}
                  href={toRoute("/client/payments")}
                />
              </StatGrid>
            </Specimen>
            <div className="grid gap-4 lg:grid-cols-2">
              <Specimen label="Section, card variant" surface="page">
                <Section
                  variant="card"
                  title="Milestones"
                  description="2 of 3 paid"
                  actions={
                    <Button size="sm" variant="outline">
                      <PlusIcon data-icon="inline-start" aria-hidden />
                      Add milestone
                    </Button>
                  }
                >
                  <KeyValueList
                    items={[
                      { label: "Wireframes and user flows", value: <Money amount={2_500_000} /> },
                      { label: "Visual design", value: <Money amount={4_000_000} /> },
                      { label: "Developer handoff", value: <Money amount={2_000_000} />, hint: "Not paid yet" },
                    ]}
                  />
                </Section>
              </Specimen>
              <Specimen label="Section, plain variant" surface="page">
                <Section title="About the client" description="Member since March 2025">
                  <p className="text-pretty text-muted-foreground">
                    A small team in Pune selling handmade ceramics online. They have hired 6 freelancers on FORGE and paid every milestone on
                    time.
                  </p>
                </Section>
              </Specimen>
            </div>
          </GuideSection>

          {/* Tables */}
          <GuideSection id="tables" description="Lists are URL-driven: search, filters, sorting and the page number live in the query string, so the server renders the right rows and links can be shared. Try it on the sample proposals below, shown as an admin table: the demo marker and the Hide demo filter appear in the admin console only (§17).">
            <div className="space-y-3">
              <FilterBar
                search={{ placeholder: "Search freelancers or jobs", label: "Search sample proposals" }}
                filters={[
                  {
                    type: "select",
                    param: "status",
                    label: "Status",
                    allLabel: "All statuses",
                    options: PROPOSAL_STATUSES.map((status) => ({ value: status, label: PROPOSAL_STATUS_LABELS[status] })),
                  },
                  { type: "toggle", param: "hideDemo", label: "Hide demo" },
                ]}
              />
              <DataTable
                columns={PROPOSAL_COLUMNS}
                rows={rows}
                getRowKey={(row) => row.id}
                caption="Sample proposals (admin view)"
                mobile="cards"
                isRowHighlighted={(row) => row.status === "SHORTLISTED"}
                empty={
                  <EmptyState
                    icon={SearchXIcon}
                    title="No proposals match these filters"
                    description="Try another search, or clear the filters to see every sample proposal."
                    action={
                      <Button asChild variant="outline">
                        <Link href={toRoute(`${STYLE_GUIDE_PATH}#tables`)} scroll={false}>
                          Clear filters
                        </Link>
                      </Button>
                    }
                  />
                }
              />
              <Pagination page={page} totalPages={totalPages} total={total} pageSize={PAGE_SIZE} itemLabel="proposals" />
              <p className="type-caption text-muted-foreground">Shortlisted rows are highlighted with isRowHighlighted.</p>
            </div>
          </GuideSection>

          {/* Feedback */}
          <GuideSection id="feedback" description="Every list has an empty state with a next step, every region can fail on its own, and loading skeletons match the shape of what loads.">
            <div className="grid gap-4 lg:grid-cols-2">
              <Specimen label="Empty state" surface="page">
                <EmptyState
                  icon={InboxIcon}
                  title="No proposals yet"
                  description="Freelancers usually respond within a day. Invite a few to get started sooner."
                  action={
                    <Button>
                      <UserPlusIcon data-icon="inline-start" aria-hidden />
                      Invite freelancers
                    </Button>
                  }
                />
              </Specimen>
              <Specimen label="Empty state, compact" surface="page">
                <EmptyState
                  variant="plain"
                  size="compact"
                  icon={FileTextIcon}
                  title="No invoices"
                  description="Invoices appear here after your first payment."
                />
              </Specimen>
              <Specimen label="Error state" surface="page">
                <ErrorState
                  reference="d-7f3a91c2"
                  action={
                    <Button variant="outline" size="sm">
                      Try again
                    </Button>
                  }
                />
              </Specimen>
              <Specimen label="Unavailable and forbidden" surface="page">
                <div className="space-y-3">
                  <ErrorState kind="unavailable" variant="plain" />
                  <ErrorState kind="forbidden" variant="plain" />
                </div>
              </Specimen>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Specimen label="Alerts" surface="page">
                <div className="space-y-3">
                  <Alert variant="info">
                    <InfoIcon aria-hidden />
                    <AlertTitle>Membership checkout is not open yet</AlertTitle>
                    <AlertDescription>You can finish your profile now and come back here once payments open.</AlertDescription>
                  </Alert>
                  <Alert variant="success">
                    <CircleCheckIcon aria-hidden />
                    <AlertTitle>Payment recorded</AlertTitle>
                    <AlertDescription>Meera Nair has been asked to confirm she received it.</AlertDescription>
                  </Alert>
                  <Alert variant="warning">
                    <TriangleAlertIcon aria-hidden />
                    <AlertTitle>Your membership ends in 3 days</AlertTitle>
                    <AlertDescription>Renew to keep sending proposals. Nothing is charged automatically.</AlertDescription>
                  </Alert>
                  <Alert variant="destructive">
                    <TriangleAlertIcon aria-hidden />
                    <AlertTitle>Payment failed</AlertTitle>
                    <AlertDescription>The bank declined the payment. No money was taken.</AlertDescription>
                  </Alert>
                </div>
              </Specimen>
              <Specimen label="Loading" surface="page">
                <div className="space-y-4">
                  <StatsSkeleton count={2} className="xl:grid-cols-2" />
                  <TableSkeleton rows={3} columns={3} />
                  <div className="space-y-2">
                    <div className="flex items-center justify-between type-caption text-muted-foreground">
                      <span>Uploading portfolio.pdf</span>
                      <span className="type-figure">64%</span>
                    </div>
                    <Progress value={64} aria-label="Upload progress" />
                  </div>
                  <Row className="type-caption text-muted-foreground">
                    <Spinner aria-hidden />
                    Loading proposals
                  </Row>
                </div>
              </Specimen>
            </div>
          </GuideSection>

          {/* Overlays */}
          <GuideSection id="overlays" description="Confirm anything destructive or irreversible; irreversible bulk actions ask for a typed phrase. Toasts confirm results and never carry the only copy of an error.">
            <div className="grid gap-4 lg:grid-cols-2">
              <Specimen label="Confirm dialog">
                <ConfirmDialogDemo />
              </Specimen>
              <Specimen label="Toasts" note="Bottom right">
                <ToastDemo />
              </Specimen>
            </div>
          </GuideSection>

          {/* People and values */}
          <GuideSection id="people-and-values" description="Avatars fall back to initials on a stable tint. Money is stored in paise and shown in rupees with Indian digit grouping; dates show in India time.">
            <div className="grid gap-4 lg:grid-cols-2">
              <Specimen label="Avatars" note="xs to 2xl; square for companies">
                <Row className="items-end gap-4">
                  {AVATAR_SIZES.map((size, index) => (
                    <UserAvatar key={size} size={size} name={AVATAR_NAMES[index] ?? "FORGE member"} />
                  ))}
                  <UserAvatar size="xl" shape="square" name="Clay Studio Pune" />
                </Row>
              </Specimen>
              <Specimen label="Money">
                <KeyValueList
                  items={[
                    { label: "Fixed price", value: <Money amount={12_500_000} /> },
                    { label: "Compact", value: <Money amount={12_500_000} compact />, hint: "Exact amount in the tooltip" },
                    { label: "Hourly rate", value: <Money amount={150_000} per="hour" /> },
                    { label: "Budget range", value: <MoneyRange min={5_000_000} max={8_000_000} /> },
                  ]}
                />
              </Specimen>
              <Specimen label="Dates and times" note="India time">
                <KeyValueList
                  items={[
                    { label: "Date", value: formatDate("2026-12-11T09:30:00.000Z") },
                    { label: "Date and time", value: formatDateTime("2026-12-11T09:30:00.000Z") },
                    { label: "Relative (live)", value: <RelativeTime date="2026-12-10T09:30:00.000Z" /> },
                  ]}
                />
              </Specimen>
              <Specimen label="Copy button">
                <div className="space-y-3">
                  <Row className="gap-2">
                    <span className="type-figure">INV-2026-000184</span>
                    <CopyButton value="INV-2026-000184" label="Copy invoice number" />
                  </Row>
                  <CopyButton value={absoluteUrl("/jobs/checkout-redesign")} label="Copy job link" showLabel variant="outline" />
                </div>
              </Specimen>
            </div>
          </GuideSection>

          {/* Content */}
          <GuideSection id="content" description="User-written text is shown as plain text with paragraphs kept. Facts about a record use KeyValueList; history uses Timeline; multi-step flows use Stepper.">
            <div className="grid gap-4 lg:grid-cols-2">
              <Specimen label="Rich text display">
                <RichTextDisplay text={SAMPLE_RICH_TEXT} />
              </Specimen>
              <Specimen label="Clamped preview" note="clamp={3}">
                <RichTextDisplay text={SAMPLE_RICH_TEXT} clamp={3} />
              </Specimen>
              <Specimen label="Key-value list" note="grid layout">
                <KeyValueList
                  layout="grid"
                  columns={2}
                  items={[
                    { label: "Budget", value: <MoneyRange min={5_000_000} max={8_000_000} /> },
                    { label: "Duration", value: "1 to 3 months" },
                    { label: "Experience", value: "Intermediate" },
                    { label: "Location", value: "Remote, India" },
                    { label: "Posted", value: formatDate("2026-12-08T10:00:00.000Z") },
                    { label: "Deadline", value: null },
                  ]}
                />
              </Specimen>
              <Specimen label="Timeline">
                <Timeline
                  items={[
                    { id: "t1", title: "Contract started", description: "Arjun Mehta hired Meera Nair", time: "2026-12-01T05:30:00.000Z", icon: HandshakeIcon },
                    { id: "t2", title: "Milestone 1 started", description: <Money amount={2_500_000} />, time: "2026-12-01T06:10:00.000Z", icon: WalletIcon, tone: "info" },
                    { id: "t3", title: "Work submitted", description: "Wireframes and user flows", time: "2026-12-06T12:45:00.000Z", icon: SendIcon, tone: "accent" },
                    { id: "t4", title: "Milestone 1 approved", time: "2026-12-07T09:00:00.000Z", icon: CircleCheckIcon, tone: "success" },
                  ]}
                />
              </Specimen>
              <Specimen label="Stepper" note="horizontal" wide>
                <Stepper
                  label="Onboarding progress"
                  current={2}
                  steps={[
                    { id: "role", label: "Role" },
                    { id: "basics", label: "Basics" },
                    { id: "skills", label: "Skills", description: "Up to 15" },
                    { id: "rates", label: "Rates" },
                    { id: "review", label: "Review" },
                  ]}
                />
              </Specimen>
              <Specimen label="Stepper" note="vertical">
                <Stepper
                  orientation="vertical"
                  label="Milestone progress"
                  current={1}
                  steps={[
                    { id: "in-progress", label: "In progress", description: "The freelancer is working on it" },
                    { id: "submitted", label: "Work submitted", description: "Waiting for the client" },
                    { id: "approved", label: "Approved" },
                    { id: "paid", label: "Payment recorded", description: "Paid outside FORGE, confirmed by the freelancer" },
                  ]}
                />
              </Specimen>
            </div>
          </GuideSection>

          {/* Banners */}
          <GuideSection id="banners" description="Global banners sit above the page in this order: demo environment, support view, then email verification, membership and announcements inside each layout. Previews below use sample viewers and their buttons are inert.">
            <div className="space-y-4">
              <Specimen label="Simulated marketplace" note="While demo mode is on; hidden for the rest of the visit when dismissed" surface="bare" className="overflow-hidden rounded-lg border">
                <DemoEnvironmentBar preview />
              </Specimen>
              <Specimen label="Support view" note="Sample: an admin viewing Meera Nair" surface="bare" className="overflow-hidden rounded-lg">
                <SupportViewBar viewer={SAMPLE_SUPPORT_VIEWER} preview />
              </Specimen>
              <Specimen label="Email verification" note="Sample viewer with an unverified address" surface="bare" className="overflow-hidden rounded-lg border">
                <EmailVerificationBanner viewer={SAMPLE_UNVERIFIED_VIEWER} preview />
              </Specimen>
              {SAMPLE_MEMBERSHIP_STATES.map((state) => (
                <Specimen
                  key={state.label}
                  label={`Membership: ${state.label.toLowerCase()}`}
                  note="Freelancer and client areas (§18)"
                  surface="bare"
                  className="overflow-hidden rounded-lg border"
                >
                  <MembershipBanner
                    viewer={{ ...SAMPLE_NON_MEMBER_VIEWER, role: state.role, membership: state.membership }}
                    checkoutOpen
                    now={SAMPLE_NOW}
                  />
                </Specimen>
              ))}
              <Specimen label="Membership: checkout not open yet" note="No membership while checkout is closed (§21)" surface="bare" className="overflow-hidden rounded-lg border">
                <MembershipBanner viewer={SAMPLE_NON_MEMBER_VIEWER} checkoutOpen={false} now={SAMPLE_NOW} />
              </Specimen>
              <Specimen label="Announcements" note="Dismissible; dismissals are remembered in this browser" surface="bare" className="overflow-hidden rounded-lg border">
                <AnnouncementList
                  items={[
                    {
                      id: "styleguide-info",
                      title: "New:",
                      body: "Clients can now record several milestone payments at once.",
                      level: "INFO",
                    },
                    {
                      id: "styleguide-warning",
                      title: "Payouts delayed:",
                      body: "Bank holidays mean withdrawals requested after Friday 18:00 IST arrive on Tuesday.",
                      level: "WARNING",
                    },
                  ]}
                />
              </Specimen>
            </div>
          </GuideSection>

          {/* App shells */}
          <GuideSection id="app-shells" description="One AppShell serves the freelancer dashboard, the client area and the admin console: sidebar navigation, top bar with search, messages, notifications and the account menu. Each preview uses a clearly labelled sample viewer. The sidebar footer shows the viewer's membership; for viewers without one, member-only links carry a lock and lead to /membership.">
            <div className="space-y-10">
              {SHELL_AREAS.map((area) => (
                <figure key={area} className="space-y-2">
                  <figcaption className="flex flex-wrap items-baseline gap-x-2">
                    <span className="type-title-4 text-foreground">
                      {area === "freelancer" ? "Freelancer dashboard" : area === "client" ? "Client area" : "Admin console"}
                    </span>
                    <span className="font-mono type-caption text-muted-foreground">
                      {area === "freelancer" ? "/dashboard" : area === "client" ? "/client/dashboard" : "/admin"}
                    </span>
                  </figcaption>
                  <ShellPreview area={area} />
                </figure>
              ))}
              <figure className="space-y-2">
                <figcaption className="flex flex-wrap items-baseline gap-x-2">
                  <span className="type-title-4 text-foreground">Freelancer without a membership</span>
                  <span className="font-mono type-caption text-muted-foreground">/dashboard/profile</span>
                </figcaption>
                <ShellPreview area="freelancer" viewer={SAMPLE_NON_MEMBER_VIEWER} activePath="/dashboard/profile" />
              </figure>
            </div>
          </GuideSection>
        </Container>
      </main>
    </div>
  );
}
