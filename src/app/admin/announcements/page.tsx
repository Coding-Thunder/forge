import type { Metadata } from "next";
import { MegaphoneIcon, PlusIcon } from "lucide-react";
import { AnnouncementDialog, AnnouncementRowActions } from "@/components/admin/announcement-actions";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { ToneBadge, type StatusTone } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { ANNOUNCEMENT_AUDIENCE_LABELS, ANNOUNCEMENT_LEVEL_LABELS } from "@/lib/domain/enums";
import { formatDateTime } from "@/lib/format";
import { parsePageParams } from "@/lib/pagination";
import { requireRole } from "@/server/auth/viewer";
import { listAdminAnnouncements, type AdminAnnouncementDTO, type AnnouncementState } from "@/server/services/announcements/admin";

export const metadata: Metadata = { title: "Announcements" };

const STATE_BADGES: Record<AnnouncementState, { label: string; tone: StatusTone }> = {
  live: { label: "Showing now", tone: "success" },
  scheduled: { label: "Scheduled", tone: "info" },
  ended: { label: "Ended", tone: "neutral" },
  inactive: { label: "Turned off", tone: "neutral" },
};

const COLUMNS: DataTableColumn<AdminAnnouncementDTO>[] = [
  {
    id: "title",
    header: "Announcement",
    mobile: "title",
    className: "min-w-64",
    cell: (announcement) => (
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium text-foreground">{announcement.title}</p>
        <p className="line-clamp-2 text-xs text-muted-foreground">{announcement.body}</p>
      </div>
    ),
  },
  { id: "audience", header: "Shown to", cell: (announcement) => ANNOUNCEMENT_AUDIENCE_LABELS[announcement.audience] },
  {
    id: "level",
    header: "Style",
    cell: (announcement) => (
      <ToneBadge tone={announcement.level === "WARNING" ? "warning" : "info"} hideDot>
        {ANNOUNCEMENT_LEVEL_LABELS[announcement.level]}
      </ToneBadge>
    ),
  },
  {
    id: "schedule",
    header: "Schedule",
    cell: (announcement) => (
      <div className="text-sm">
        <p>From {formatDateTime(announcement.startsAt)}</p>
        <p className="type-caption text-muted-foreground">
          {announcement.endsAt ? `Until ${formatDateTime(announcement.endsAt)}` : "No end date"}
        </p>
      </div>
    ),
  },
  {
    id: "state",
    header: "State",
    cell: (announcement) => <ToneBadge tone={STATE_BADGES[announcement.state].tone}>{STATE_BADGES[announcement.state].label}</ToneBadge>,
  },
];

export default async function AdminAnnouncementsPage({ searchParams }: PageProps<"/admin/announcements">) {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const query = await searchParams;
  const page = await listAdminAnnouncements(viewer, parsePageParams(query));
  const createButton = (
    <AnnouncementDialog
      announcement={null}
      trigger={
        <Button size="sm">
          <PlusIcon data-icon="inline-start" aria-hidden />
          New announcement
        </Button>
      }
    />
  );

  return (
    <>
      <PageHeader
        title="Announcements"
        description="Short notices shown at the top of FORGE pages between the dates you choose, India time. Announcements for everyone also appear on public pages."
        actions={createButton}
      />
      <div className="space-y-4">
        <DataTable
          columns={COLUMNS}
          rows={page.items}
          getRowKey={(announcement) => announcement.id}
          caption="Announcements"
          mobile="cards"
          rowActions={(announcement) => (
            <AnnouncementRowActions
              announcement={{
                id: announcement.id,
                title: announcement.title,
                body: announcement.body,
                audience: announcement.audience,
                level: announcement.level,
                startsAt: announcement.startsAt,
                endsAt: announcement.endsAt,
                isActive: announcement.isActive,
              }}
            />
          )}
          empty={
            <EmptyState
              icon={MegaphoneIcon}
              title="No announcements yet"
              description="Post one to tell members about maintenance, new features or policy changes."
              action={createButton}
            />
          }
        />
        <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="announcements" />
      </div>
    </>
  );
}
