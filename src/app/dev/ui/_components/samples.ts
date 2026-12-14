import type { ClientMembership, ClientViewer } from "@/components/layout/client-viewer";
import type { AppArea } from "@/components/layout/nav";
import type { ProposalStatus } from "@/lib/domain/enums";

/**
 * Sample data for the development style guide only (the route 404s in
 * production). Every sample is labelled as such on the page; none of it is
 * stored or shown anywhere else.
 */

/** The style guide route (development only; not a §24 route). */
export const STYLE_GUIDE_PATH = "/dev/ui";

const SAMPLE_TIME = "2026-12-11T09:30:00.000Z";

const baseViewer: Omit<ClientViewer, "id" | "role" | "fullName" | "username" | "email" | "membership"> = {
  emailVerified: true,
  avatarUrl: null,
  status: "ACTIVE",
  isDemo: false,
  onboardingComplete: true,
  onboardingStep: 10,
  supportView: null,
};

const NO_SAMPLE_MEMBERSHIP: ClientMembership = {
  status: "NONE",
  hasAccess: false,
  plan: null,
  source: null,
  periodEnd: null,
  cancelAtPeriodEnd: false,
  renewalDueSoon: false,
  pendingTransactionId: null,
};

export const SAMPLE_VIEWERS: Record<AppArea, ClientViewer> = {
  freelancer: {
    ...baseViewer,
    id: "000000000000000000000001",
    role: "FREELANCER",
    fullName: "Meera Nair",
    username: "meera-nair",
    email: "meera.nair@styleguide.invalid",
    membership: {
      status: "ACTIVE",
      hasAccess: true,
      plan: "MONTHLY",
      source: "PAYMENT",
      periodEnd: "2027-01-10T18:30:00.000Z",
      cancelAtPeriodEnd: false,
      renewalDueSoon: false,
      pendingTransactionId: null,
    },
  },
  client: {
    ...baseViewer,
    id: "000000000000000000000002",
    role: "CLIENT",
    fullName: "Arjun Mehta",
    username: "arjun-mehta",
    email: "arjun.mehta@styleguide.invalid",
    membership: {
      status: "ACTIVE",
      hasAccess: true,
      plan: "ANNUAL",
      source: "PAYMENT",
      periodEnd: "2026-12-13T18:30:00.000Z",
      cancelAtPeriodEnd: false,
      renewalDueSoon: true,
      pendingTransactionId: null,
    },
  },
  admin: {
    ...baseViewer,
    id: "000000000000000000000003",
    role: "ADMIN",
    fullName: "Kavya Iyer",
    username: null,
    email: "kavya.iyer@styleguide.invalid",
    membership: { ...NO_SAMPLE_MEMBERSHIP, status: "STAFF", hasAccess: true },
  },
};

/** A freelancer who has not bought a membership yet: member-only links are locked (§18). */
export const SAMPLE_NON_MEMBER_VIEWER: ClientViewer = {
  ...baseViewer,
  id: "000000000000000000000004",
  role: "FREELANCER",
  fullName: "Rohan Desai",
  username: "rohan-desai",
  email: "rohan.desai@styleguide.invalid",
  membership: NO_SAMPLE_MEMBERSHIP,
};

export const SAMPLE_SUPPORT_VIEWER: ClientViewer = {
  ...SAMPLE_VIEWERS.freelancer,
  supportView: {
    sessionId: "000000000000000000000010",
    adminId: SAMPLE_VIEWERS.admin.id,
    adminName: SAMPLE_VIEWERS.admin.fullName,
    adminRole: "ADMIN",
    startedAt: SAMPLE_TIME,
    expiresAt: "2026-12-11T10:00:00.000Z",
    reason: "Checking why a proposal attachment does not open (ticket 4127).",
    canViewMessages: false,
  },
};

export const SAMPLE_UNVERIFIED_VIEWER: ClientViewer = { ...SAMPLE_VIEWERS.client, emailVerified: false };

/** "Today" for the membership banner samples, so their dates read consistently. */
export const SAMPLE_NOW = new Date("2026-12-11T09:30:00.000Z");

/** Every state of the shells' membership banner (§18), for the style guide. */
export const SAMPLE_MEMBERSHIP_STATES: { label: string; role: "CLIENT" | "FREELANCER"; membership: ClientMembership }[] = [
  { label: "No membership", role: "FREELANCER", membership: NO_SAMPLE_MEMBERSHIP },
  {
    label: "Payment pending",
    role: "CLIENT",
    membership: { ...NO_SAMPLE_MEMBERSHIP, status: "PENDING", pendingTransactionId: "000000000000000000000020" },
  },
  { label: "Payment failed", role: "FREELANCER", membership: { ...NO_SAMPLE_MEMBERSHIP, status: "FAILED" } },
  {
    label: "Membership ended",
    role: "CLIENT",
    membership: { ...NO_SAMPLE_MEMBERSHIP, status: "EXPIRED", plan: "MONTHLY", source: "PAYMENT", periodEnd: "2026-12-01T18:30:00.000Z" },
  },
  {
    label: "Ends within 3 days",
    role: "FREELANCER",
    membership: {
      ...NO_SAMPLE_MEMBERSHIP,
      status: "ACTIVE",
      hasAccess: true,
      plan: "MONTHLY",
      source: "PAYMENT",
      periodEnd: "2026-12-13T18:30:00.000Z",
      renewalDueSoon: true,
    },
  },
  {
    label: "Cancelled, active until the period ends",
    role: "CLIENT",
    membership: {
      ...NO_SAMPLE_MEMBERSHIP,
      status: "ACTIVE",
      hasAccess: true,
      plan: "ANNUAL",
      source: "PAYMENT",
      periodEnd: "2027-03-31T18:30:00.000Z",
      cancelAtPeriodEnd: true,
    },
  },
];

export interface SampleProposal {
  id: string;
  freelancer: string;
  job: string;
  bid: number;
  deliveryDays: number;
  status: ProposalStatus;
  submittedAt: string;
  isDemo: boolean;
}

export const SAMPLE_PROPOSALS: SampleProposal[] = [
  { id: "p01", freelancer: "Ananya Krishnan", job: "Checkout redesign for a D2C store", bid: 8_500_000, deliveryDays: 21, status: "SHORTLISTED", submittedAt: "2026-12-10T11:05:00.000Z", isDemo: false },
  { id: "p02", freelancer: "Rohan Desai", job: "Checkout redesign for a D2C store", bid: 6_200_000, deliveryDays: 30, status: "SUBMITTED", submittedAt: "2026-12-10T08:40:00.000Z", isDemo: false },
  { id: "p03", freelancer: "Fatima Sheikh", job: "Inventory dashboard in Next.js", bid: 12_000_000, deliveryDays: 45, status: "ACCEPTED", submittedAt: "2026-12-08T15:20:00.000Z", isDemo: false },
  { id: "p04", freelancer: "Vikram Joshi", job: "Brand identity for a café chain", bid: 4_500_000, deliveryDays: 14, status: "REJECTED", submittedAt: "2026-12-07T09:10:00.000Z", isDemo: true },
  { id: "p05", freelancer: "Sneha Pillai", job: "Inventory dashboard in Next.js", bid: 10_500_000, deliveryDays: 40, status: "WITHDRAWN", submittedAt: "2026-12-06T18:45:00.000Z", isDemo: false },
  { id: "p06", freelancer: "Karthik Rao", job: "Android app for clinic bookings", bid: 15_000_000, deliveryDays: 60, status: "SUBMITTED", submittedAt: "2026-12-06T07:30:00.000Z", isDemo: true },
  { id: "p07", freelancer: "Ishita Banerjee", job: "Hindi and Tamil product copy", bid: 1_800_000, deliveryDays: 7, status: "SHORTLISTED", submittedAt: "2026-12-05T13:15:00.000Z", isDemo: false },
  { id: "p08", freelancer: "Aditya Kulkarni", job: "Android app for clinic bookings", bid: 13_500_000, deliveryDays: 55, status: "SUBMITTED", submittedAt: "2026-12-04T10:00:00.000Z", isDemo: false },
  { id: "p09", freelancer: "Neha Gupta", job: "Hindi and Tamil product copy", bid: 2_100_000, deliveryDays: 10, status: "SUBMITTED", submittedAt: "2026-12-03T16:25:00.000Z", isDemo: true },
  { id: "p10", freelancer: "Siddharth Menon", job: "Brand identity for a café chain", bid: 5_000_000, deliveryDays: 18, status: "ACCEPTED", submittedAt: "2026-12-02T12:00:00.000Z", isDemo: false },
  { id: "p11", freelancer: "Pooja Verma", job: "Checkout redesign for a D2C store", bid: 7_400_000, deliveryDays: 25, status: "SUBMITTED", submittedAt: "2026-12-01T09:50:00.000Z", isDemo: false },
  { id: "p12", freelancer: "Rahul Bhatt", job: "Inventory dashboard in Next.js", bid: 11_000_000, deliveryDays: 35, status: "REJECTED", submittedAt: "2026-11-30T14:35:00.000Z", isDemo: false },
];

export const SAMPLE_SKILLS = [
  { value: "react", label: "React", group: "Web development" },
  { value: "nextjs", label: "Next.js", group: "Web development" },
  { value: "typescript", label: "TypeScript", group: "Web development" },
  { value: "node", label: "Node.js", group: "Web development" },
  { value: "figma", label: "Figma", group: "Design" },
  { value: "ui-design", label: "UI design", group: "Design" },
  { value: "brand-identity", label: "Brand identity", group: "Design" },
  { value: "copywriting", label: "Copywriting", group: "Writing" },
  { value: "translation-hindi", label: "Hindi translation", group: "Writing" },
  { value: "kotlin", label: "Kotlin", group: "Mobile" },
  { value: "flutter", label: "Flutter", group: "Mobile" },
] as const;

export const SAMPLE_CITIES = [
  { value: "bengaluru", label: "Bengaluru" },
  { value: "chennai", label: "Chennai" },
  { value: "delhi", label: "Delhi" },
  { value: "hyderabad", label: "Hyderabad" },
  { value: "kochi", label: "Kochi" },
  { value: "kolkata", label: "Kolkata" },
  { value: "mumbai", label: "Mumbai" },
  { value: "pune", label: "Pune" },
] as const;

export const SAMPLE_RICH_TEXT = `We run a small chain of four cafés in Pune and need a brand identity that works on cups, signage and Instagram.

What we need:
- a logo and a simple wordmark
- a colour palette and two typefaces
- templates for menu boards

Our budget is fixed. Please share two or three past identity projects with your proposal.`;
