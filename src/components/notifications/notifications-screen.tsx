import "server-only";
import type { Route } from "next";
import Link from "next/link";
import { BellIcon, BellOffIcon } from "lucide-react";
import { dayKey, dayLabel } from "@/components/messages/thread-layout";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { Button } from "@/components/ui/button";
import { parsePageParams } from "@/lib/pagination";
import { cn } from "@/lib/utils";
import type { Viewer } from "@/server/auth/viewer";
import { getNotificationSummary, listNotifications, type NotificationDTO } from "@/server/notifications";
import { MarkAllReadButton } from "./mark-all-read-button";
import { NotificationList, type NotificationDayGroup } from "./notification-list";

export type NotificationsPath = "/dashboard/notifications" | "/client/notifications";
type SearchParams = Record<string, string | string[] | undefined>;
type Filter = "all" | "unread";

const PAGE_SIZE = 20;

const NEXT_STEP: Record<NotificationsPath, { label: string; href: Route; description: string }> = {
  "/dashboard/notifications": {
    label: "Browse jobs",
    href: "/jobs",
    description: "Updates about invitations, proposals, projects, payments and messages appear here.",
  },
  "/client/notifications": {
    label: "Post a job",
    href: "/client/jobs/create",
    description: "Updates about proposals, contracts, payments and messages appear here.",
  },
};

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function groupByDay(items: readonly NotificationDTO[]): NotificationDayGroup[] {
  const groups: NotificationDayGroup[] = [];
  for (const item of items) {
    const key = dayKey(item.createdAt);
    const current = groups.at(-1);
    if (current && current.key === key) current.items.push(item);
    else groups.push({ key, label: dayLabel(item.createdAt), items: [item] });
  }
  return groups;
}

function FilterTabs({ basePath, active, unreadCount }: { basePath: NotificationsPath; active: Filter; unreadCount: number }) {
  const tabs: { key: Filter; label: string; href: Route; count?: number }[] = [
    { key: "all", label: "All", href: basePath },
    { key: "unread", label: "Unread", href: `${basePath}?filter=unread` as Route, count: unreadCount },
  ];
  return (
    <nav aria-label="Filter notifications" className="mb-5 overflow-x-auto border-b">
      <ul className="flex min-w-max gap-1">
        {tabs.map((tab) => {
          const selected = tab.key === active;
          return (
            <li key={tab.key}>
              <Link
                href={tab.href}
                scroll={false}
                aria-current={selected ? "page" : undefined}
                className={cn(
                  "-mb-px inline-flex h-10 items-center gap-1.5 border-b-2 px-3 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  selected ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
                {tab.count !== undefined && tab.count > 0 ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-xs tabular-nums",
                      selected ? "bg-primary-soft text-primary-strong" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {tab.count}
                    <span className="sr-only"> unread</span>
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * The notifications page shared by /dashboard/notifications and
 * /client/notifications (docs/ARCHITECTURE.md §19, §24): all or unread
 * notifications, newest first and grouped by day, 20 per page. Reading the
 * page marks nothing read; opening an item or "Mark as read" does, never in
 * a support view.
 */
export async function NotificationsScreen({
  viewer,
  basePath,
  searchParams,
}: {
  viewer: Viewer;
  basePath: NotificationsPath;
  searchParams: SearchParams;
}) {
  const filter: Filter = firstValue(searchParams.filter) === "unread" ? "unread" : "all";
  const params = parsePageParams(searchParams, { pageSize: PAGE_SIZE });
  const [page, summary] = await Promise.all([
    listNotifications(viewer, { ...params, unreadOnly: filter === "unread" }),
    getNotificationSummary(viewer),
  ]);
  const nextStep = NEXT_STEP[basePath];

  return (
    <>
      <PageHeader
        title="Notifications"
        description={
          viewer.supportView
            ? `Read-only view of ${viewer.fullName}'s notifications. Nothing is marked read.`
            : "What happened on your jobs, proposals, contracts, payments and messages."
        }
        actions={<MarkAllReadButton unreadCount={summary.unreadCount} />}
      />
      <FilterTabs basePath={basePath} active={filter} unreadCount={summary.unreadCount} />

      {page.items.length === 0 ? (
        page.total > 0 ? (
          <EmptyState
            icon={BellIcon}
            title="This page is empty"
            description="There are fewer notifications now. Go back to the first page."
            action={
              <Button asChild variant="outline">
                <Link href={filter === "unread" ? (`${basePath}?filter=unread` as Route) : basePath}>First page</Link>
              </Button>
            }
          />
        ) : filter === "unread" ? (
          <EmptyState
            icon={BellOffIcon}
            title="No unread notifications"
            description="You have read everything. Earlier notifications stay under All."
            action={
              <Button asChild variant="outline">
                <Link href={basePath}>Show all notifications</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={BellIcon}
            title="No notifications yet"
            description={nextStep.description}
            action={
              viewer.supportView ? undefined : (
                <Button asChild>
                  <Link href={nextStep.href}>{nextStep.label}</Link>
                </Button>
              )
            }
          />
        )
      ) : (
        <div className="space-y-6">
          <NotificationList groups={groupByDay(page.items)} />
          <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="notifications" />
        </div>
      )}
    </>
  );
}
