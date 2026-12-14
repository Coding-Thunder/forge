import { unstable_rethrow } from "next/navigation";
import type { ClientViewer } from "@/components/layout/client-viewer";
import { AnnouncementList, type AnnouncementItem } from "@/components/layout/announcement-list";
import { logger } from "@/server/logger";
import { announcementAudienceForRole, getActiveAnnouncements } from "@/server/services/announcements/read";

/**
 * Admin announcements for the viewer's audience (everyone, freelancers or
 * clients). Each one can be dismissed; dismissals are remembered in this
 * browser. Renders nothing if announcements cannot be loaded.
 */
export async function AnnouncementBanner({ viewer }: { viewer: Pick<ClientViewer, "role"> | null }) {
  let items: AnnouncementItem[];
  try {
    const announcements = await getActiveAnnouncements(announcementAudienceForRole(viewer?.role));
    items = announcements.map(({ id, title, body, level }) => ({ id, title, body, level }));
  } catch (error) {
    unstable_rethrow(error);
    logger.warn("layout.announcements_unavailable", { error });
    return null;
  }
  if (items.length === 0) return null;
  return <AnnouncementList items={items} />;
}
