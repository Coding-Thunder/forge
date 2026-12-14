import type { Route } from "next";
import {
  BadgeCheckIcon,
  BanknoteIcon,
  BellIcon,
  BookmarkIcon,
  BriefcaseBusinessIcon,
  ChartLineIcon,
  CompassIcon,
  CreditCardIcon,
  FileTextIcon,
  FlagIcon,
  FlaskConicalIcon,
  FolderKanbanIcon,
  GaugeIcon,
  GemIcon,
  HandshakeIcon,
  ImagesIcon,
  InboxIcon,
  LayoutDashboardIcon,
  MegaphoneIcon,
  MessagesSquareIcon,
  ScaleIcon,
  ScrollTextIcon,
  SearchIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  SquarePenIcon,
  StoreIcon,
  TagsIcon,
  UserRoundIcon,
  UsersRoundIcon,
  WalletIcon,
  type LucideIcon,
} from "lucide-react";
import type { MembershipStatus, Role } from "@/lib/domain/enums";

/**
 * Navigation for every shell, and the single place where app paths become
 * typed `Route`s.
 *
 * Payment Shield (§18): which links need a membership is decided by the
 * route policy (`src/server/access/policy.ts`), on the server: shells pass the
 * locked paths in (see `lockedNavPaths` in ./nav-locks), and member-only links
 * then show a lock and lead to /membership?next=<path> for signed-in viewers
 * without access.
 *
 * Feature pages are built after the shells, so Next's generated `Route` union
 * does not contain them yet. Paths are therefore written here as plain
 * strings from docs/ARCHITECTURE.md §24 and converted with `toRoute()`.
 * tests/unit/layout/nav.test.ts parses §24 and fails if any path here is not a
 * §24 route, or if an area's nav leaves out one of that area's §24 routes.
 */

/** Convert a §24 path (optionally with a query string or hash) to a typed route. */
export function toRoute(path: string): Route {
  return path as Route;
}

/** Every path the shells link to (checked against §24 by the nav test). */
export const PATHS = {
  home: "/",
  explore: "/explore",
  categories: "/categories",
  pricing: "/pricing",
  about: "/about",
  contact: "/contact",
  terms: "/terms",
  privacy: "/privacy",
  refundPolicy: "/refund-policy",
  shippingPolicy: "/shipping-policy",
  jobs: "/jobs",
  freelancers: "/freelancers",
  login: "/login",
  register: "/register",
  verifyEmail: "/verify-email",
  onboarding: "/onboarding",
  membership: "/membership",
  membershipStatus: "/membership/status",
  unauthorized: "/unauthorized",
  freelancer: {
    home: "/dashboard",
    findWork: "/dashboard/jobs",
    profile: "/dashboard/profile",
    settings: "/dashboard/settings",
    subscription: "/dashboard/subscription",
    messages: "/dashboard/messages",
    notifications: "/dashboard/notifications",
  },
  client: {
    home: "/client/dashboard",
    postJob: "/client/jobs/create",
    settings: "/client/settings",
    payments: "/client/payments",
    messages: "/client/messages",
    notifications: "/client/notifications",
  },
  admin: {
    home: "/admin",
    users: "/admin/users",
    settings: "/admin/settings",
    auditLogs: "/admin/audit-logs",
  },
} as const;

export type AppArea = "freelancer" | "client" | "admin";

export interface NavItem {
  title: string;
  href: Route;
  icon: LucideIcon;
  /** Only the exact path activates the item (area home pages). */
  exact?: boolean;
  /**
   * Further §24 routes that belong to this item (detail pages, forms). They
   * highlight the item and complete the area's route list.
   */
  routes?: readonly string[];
}

export interface NavGroup {
  /** Group heading; null for the ungrouped top entries. */
  label: string | null;
  items: readonly NavItem[];
}

export interface NavLink {
  title: string;
  href: Route;
  icon: LucideIcon;
}

export interface AreaNavConfig {
  area: AppArea;
  /** Short name of the area, shown under the logo. */
  label: string;
  home: Route;
  groups: readonly NavGroup[];
  /** One prominent call to action at the top of the sidebar. */
  primaryAction: NavLink | null;
  /** Global search in the top bar: submits `?q=` to `action`. */
  search: { action: Route; placeholder: string; label: string };
  messagesHref: Route | null;
  notificationsHref: Route | null;
  /** User menu: profile, settings and membership links for the area. */
  accountLinks: readonly NavLink[];
}

const r = toRoute;

export const FREELANCER_NAV: AreaNavConfig = {
  area: "freelancer",
  label: "Freelancer",
  home: r(PATHS.freelancer.home),
  primaryAction: null,
  groups: [
    {
      label: null,
      items: [{ title: "Dashboard", href: r("/dashboard"), icon: LayoutDashboardIcon, exact: true }],
    },
    {
      label: "Find work",
      items: [
        { title: "Find jobs", href: r("/dashboard/jobs"), icon: SearchIcon },
        { title: "Saved jobs", href: r("/dashboard/saved-jobs"), icon: BookmarkIcon },
        { title: "Invitations", href: r("/dashboard/invitations"), icon: InboxIcon },
      ],
    },
    {
      label: "My work",
      items: [
        {
          title: "Proposals",
          href: r("/dashboard/applications"),
          icon: FileTextIcon,
          routes: ["/dashboard/applications/[id]"],
        },
        {
          title: "Projects",
          href: r("/dashboard/projects"),
          icon: FolderKanbanIcon,
          routes: ["/dashboard/projects/[id]"],
        },
        { title: "Earnings", href: r("/dashboard/earnings"), icon: WalletIcon },
      ],
    },
    {
      label: "Inbox",
      items: [
        { title: "Messages", href: r("/dashboard/messages"), icon: MessagesSquareIcon },
        { title: "Notifications", href: r("/dashboard/notifications"), icon: BellIcon },
      ],
    },
    {
      label: "Account",
      items: [
        { title: "Profile", href: r("/dashboard/profile"), icon: UserRoundIcon },
        { title: "Portfolio", href: r("/dashboard/portfolio"), icon: ImagesIcon },
        { title: "Membership", href: r("/dashboard/subscription"), icon: GemIcon },
        { title: "Settings", href: r("/dashboard/settings"), icon: SettingsIcon },
      ],
    },
  ],
  search: { action: r(PATHS.jobs), placeholder: "Search jobs", label: "Search jobs" },
  messagesHref: r(PATHS.freelancer.messages),
  notificationsHref: r(PATHS.freelancer.notifications),
  accountLinks: [
    { title: "Profile", href: r(PATHS.freelancer.profile), icon: UserRoundIcon },
    { title: "Settings", href: r(PATHS.freelancer.settings), icon: SettingsIcon },
    { title: "Membership and billing", href: r(PATHS.freelancer.subscription), icon: GemIcon },
  ],
};

export const CLIENT_NAV: AreaNavConfig = {
  area: "client",
  label: "Client",
  home: r(PATHS.client.home),
  primaryAction: { title: "Post a job", href: r(PATHS.client.postJob), icon: SquarePenIcon },
  groups: [
    {
      label: null,
      items: [{ title: "Dashboard", href: r("/client/dashboard"), icon: LayoutDashboardIcon, exact: true }],
    },
    {
      label: "Hiring",
      items: [
        {
          title: "Jobs",
          href: r("/client/jobs"),
          icon: BriefcaseBusinessIcon,
          routes: ["/client/jobs/create", "/client/jobs/[id]", "/client/jobs/[id]/edit"],
        },
        { title: "Applicants", href: r("/client/applications"), icon: UsersRoundIcon },
      ],
    },
    {
      label: "Work",
      items: [
        {
          title: "Contracts",
          href: r("/client/contracts"),
          icon: HandshakeIcon,
          routes: ["/client/contracts/new", "/client/contracts/[id]"],
        },
        { title: "Payments", href: r("/client/payments"), icon: CreditCardIcon },
      ],
    },
    {
      label: "Inbox",
      items: [
        { title: "Messages", href: r("/client/messages"), icon: MessagesSquareIcon },
        { title: "Notifications", href: r("/client/notifications"), icon: BellIcon },
      ],
    },
    {
      label: "Account",
      items: [{ title: "Settings", href: r("/client/settings"), icon: SettingsIcon }],
    },
  ],
  search: { action: r(PATHS.freelancers), placeholder: "Search freelancers", label: "Search freelancers" },
  messagesHref: r(PATHS.client.messages),
  notificationsHref: r(PATHS.client.notifications),
  accountLinks: [
    { title: "Company profile and settings", href: r(PATHS.client.settings), icon: SettingsIcon },
    { title: "Membership and payments", href: r(PATHS.client.payments), icon: GemIcon },
  ],
};

export const ADMIN_NAV: AreaNavConfig = {
  area: "admin",
  label: "Admin console",
  home: r(PATHS.admin.home),
  primaryAction: null,
  groups: [
    {
      label: null,
      items: [
        { title: "Overview", href: r("/admin"), icon: GaugeIcon, exact: true },
        { title: "Analytics", href: r("/admin/analytics"), icon: ChartLineIcon },
      ],
    },
    {
      label: "Marketplace",
      items: [
        { title: "Users", href: r("/admin/users"), icon: UsersRoundIcon, routes: ["/admin/users/[id]"] },
        { title: "Jobs", href: r("/admin/jobs"), icon: BriefcaseBusinessIcon },
        { title: "Applications", href: r("/admin/applications"), icon: FileTextIcon },
        { title: "Contracts", href: r("/admin/contracts"), icon: HandshakeIcon },
        { title: "Categories", href: r("/admin/categories"), icon: TagsIcon },
      ],
    },
    {
      label: "Trust and safety",
      items: [
        { title: "Disputes", href: r("/admin/disputes"), icon: ScaleIcon, routes: ["/admin/disputes/[id]"] },
        { title: "Reports", href: r("/admin/reports"), icon: FlagIcon },
      ],
    },
    {
      label: "Revenue",
      items: [
        { title: "Payments", href: r("/admin/payments"), icon: BanknoteIcon },
        { title: "Subscriptions", href: r("/admin/subscriptions"), icon: BadgeCheckIcon },
      ],
    },
    {
      label: "Platform",
      items: [
        { title: "Announcements", href: r("/admin/announcements"), icon: MegaphoneIcon },
        { title: "Demo data", href: r("/admin/demo-data"), icon: FlaskConicalIcon },
        { title: "Audit log", href: r("/admin/audit-logs"), icon: ScrollTextIcon },
        { title: "Settings", href: r("/admin/settings"), icon: SlidersHorizontalIcon },
      ],
    },
  ],
  search: { action: r(PATHS.admin.users), placeholder: "Search users", label: "Search users" },
  messagesHref: null,
  notificationsHref: null,
  accountLinks: [
    { title: "Overview", href: r(PATHS.admin.home), icon: GaugeIcon },
    { title: "Platform settings", href: r(PATHS.admin.settings), icon: SlidersHorizontalIcon },
    { title: "View marketplace", href: r(PATHS.home), icon: StoreIcon },
  ],
};

export const AREA_NAV: Record<AppArea, AreaNavConfig> = {
  freelancer: FREELANCER_NAV,
  client: CLIENT_NAV,
  admin: ADMIN_NAV,
};

/** Roles allowed in each area (layouts pass these to requireRole). */
export const AREA_ROLES: Record<AppArea, readonly Role[]> = {
  freelancer: ["FREELANCER"],
  client: ["CLIENT"],
  admin: ["ADMIN", "SUPER_ADMIN"],
};

export interface PublicNavLink {
  title: string;
  href: Route;
}

export const PUBLIC_NAV = {
  header: [
    { title: "Find work", href: r(PATHS.jobs) },
    { title: "Find talent", href: r(PATHS.freelancers) },
    { title: "Explore", href: r(PATHS.explore) },
    { title: "Pricing", href: r(PATHS.pricing) },
  ],
  footer: [
    {
      title: "Marketplace",
      links: [
        { title: "Jobs", href: r(PATHS.jobs) },
        { title: "Freelancers", href: r(PATHS.freelancers) },
        { title: "Categories", href: r(PATHS.categories) },
        { title: "Explore", href: r(PATHS.explore) },
      ],
    },
    {
      title: "Company",
      links: [
        { title: "About", href: r(PATHS.about) },
        { title: "Pricing", href: r(PATHS.pricing) },
        { title: "Contact", href: r(PATHS.contact) },
      ],
    },
    {
      title: "Legal",
      links: [
        { title: "Terms", href: r(PATHS.terms) },
        { title: "Privacy", href: r(PATHS.privacy) },
        { title: "Refund policy", href: r(PATHS.refundPolicy) },
        { title: "Shipping and delivery", href: r(PATHS.shippingPolicy) },
      ],
    },
  ],
  login: r(PATHS.login),
  register: r(PATHS.register),
} as const satisfies {
  header: readonly PublicNavLink[];
  footer: readonly { title: string; links: readonly PublicNavLink[] }[];
  login: Route;
  register: Route;
};

export interface DashboardSubject {
  role: Role | null;
  onboardingComplete: boolean;
  membership: { status: MembershipStatus; hasAccess: boolean };
}

/**
 * Where "Go to dashboard" leads for a signed-in viewer, mirroring
 * `postAuthRedirect` (§18): unfinished onboarding → /onboarding; a CLIENT or
 * FREELANCER without membership access → /membership; otherwise the area home.
 */
export function dashboardHrefFor(viewer: DashboardSubject): Route {
  if (!viewer.onboardingComplete || viewer.role === null) return r(PATHS.onboarding);
  switch (viewer.role) {
    case "FREELANCER":
      return viewer.membership.hasAccess ? r(PATHS.freelancer.home) : r(PATHS.membership);
    case "CLIENT":
      return viewer.membership.hasAccess ? r(PATHS.client.home) : r(PATHS.membership);
    case "ADMIN":
    case "SUPER_ADMIN":
      return r(PATHS.admin.home);
  }
}

/**
 * Label for the `dashboardHrefFor` link. While checkout is closed (§21,
 * `isPaymentsConfigured()` false) a viewer without access is never asked to
 * join or renew: the link reads "About membership" and the membership page
 * explains that checkout is not open yet.
 */
export function dashboardLabelFor(viewer: DashboardSubject, { checkoutOpen }: { checkoutOpen: boolean }): string {
  if (!viewer.onboardingComplete || viewer.role === null) return "Continue setup";
  if ((viewer.role === "CLIENT" || viewer.role === "FREELANCER") && !viewer.membership.hasAccess) {
    if (!checkoutOpen) return "About membership";
    return viewer.membership.status === "EXPIRED" ? "Renew membership" : "Become a member";
  }
  return "Go to dashboard";
}

/** `/membership?next=<path>`: where a member-only link leads for a signed-in viewer without access (§18). */
export function membershipHref(next: string): Route {
  return r(`${PATHS.membership}?next=${encodeURIComponent(next)}`);
}

/** A link resolved for one viewer: member-only links are locked for viewers without access (§18). */
export interface ResolvedNavLink {
  title: string;
  /** Where the link goes: the page itself, or /membership?next=<page> when locked for a signed-in viewer. */
  href: Route;
  /** The page the link stands for (used to highlight the current section). */
  path: string;
  /** Member-only and the viewer has no access: the link shows a lock. */
  locked: boolean;
}

/**
 * Resolves links against the locked paths from `lockedNavPaths()`. Signed-out
 * visitors keep the real path (the page sends them to /login?next=); signed-in
 * viewers without access go to /membership?next=<path>.
 */
export function resolveNavLinks(
  links: readonly { title: string; href: Route }[],
  lockedPaths: readonly string[],
  signedIn: boolean,
): ResolvedNavLink[] {
  const locked = new Set(lockedPaths);
  return links.map((link) => {
    const path = String(link.href);
    const isLocked = locked.has(path);
    return { title: link.title, path, locked: isLocked, href: isLocked && signedIn ? membershipHref(path) : link.href };
  });
}

/** Every path an area's sidebar links to (items and primary action). */
export function navPathsOf(config: AreaNavConfig): string[] {
  const paths = navItemsOf(config).map((item) => String(item.href));
  if (config.primaryAction) paths.push(String(config.primaryAction.href));
  return paths;
}

/**
 * The account links of the user menu for a viewer: "Continue account setup"
 * before onboarding is finished, otherwise the area's account links plus a
 * freelancer's public profile (a member-only page, §18). Shells lock the
 * member-only ones with `lockedNavPaths()` like any other link.
 */
export function userMenuLinks(viewer: { role: Role | null; username: string | null; onboardingComplete: boolean }): NavLink[] {
  const area = areaForRole(viewer.role);
  if (!area || !viewer.onboardingComplete) {
    return [{ title: "Continue account setup", href: r(PATHS.onboarding), icon: CompassIcon }];
  }
  const links = [...AREA_NAV[area].accountLinks];
  if (area === "freelancer" && viewer.username) {
    links.splice(1, 0, { title: "Public profile", href: r(`${PATHS.freelancers}/${encodeURIComponent(viewer.username)}`), icon: UserRoundIcon });
  }
  return links;
}

/** The shell area a role belongs to, or null (no role yet). */
export function areaForRole(role: Role | null): AppArea | null {
  if (role === "FREELANCER") return "freelancer";
  if (role === "CLIENT") return "client";
  if (role === "ADMIN" || role === "SUPER_ADMIN") return "admin";
  return null;
}

function patternToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .split("/")
    .map((segment) => (/^\[.+\]$/.test(segment) ? "[^/]+" : segment.replace(/[.*+?^${}()|\\]/g, "\\$&")))
    .join("/");
  return new RegExp(`^${escaped}/?$`);
}

/** Whether a nav item should be highlighted for the current pathname. */
export function isNavItemActive(item: Pick<NavItem, "href" | "exact" | "routes">, pathname: string): boolean {
  const href = String(item.href);
  if (pathname === href) return true;
  if (item.exact) return false;
  if (pathname.startsWith(`${href}/`)) return true;
  return (item.routes ?? []).some((pattern) => patternToRegExp(pattern).test(pathname));
}

/** Every nav item of an area, flattened in display order. */
export function navItemsOf(config: AreaNavConfig): NavItem[] {
  return config.groups.flatMap((group) => [...group.items]);
}
