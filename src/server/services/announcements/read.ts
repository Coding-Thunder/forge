import "server-only";
import type { AnnouncementAudience, AnnouncementLevel, Role } from "@/lib/domain/enums";
import { invalidateCache, memoizeWithTtl } from "@/server/cache";
import { connectDB } from "@/server/db/connect";
import { toId, toIso, toIsoOrNull } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { AnnouncementModel, type AnnouncementAttrs } from "@/server/models/announcement";

/**
 * Announcements read side (banners). Admin writes live in `./admin.ts` (F8),
 * which calls `invalidateAnnouncementsCache()`.
 *
 * The active set is cached for 30 seconds per server instance under
 * "announcements:*". Start and end times are checked on every call, so a
 * scheduled announcement appears and expires on time even between refreshes.
 */

const CACHE_KEY = "announcements:active";
const CACHE_TTL_MS = 30_000;
const MAX_CACHED = 50;

export interface AnnouncementDTO {
  id: string;
  title: string;
  body: string;
  audience: AnnouncementAudience;
  level: AnnouncementLevel;
  startsAt: string;
  endsAt: string | null;
}

interface CachedAnnouncement {
  dto: AnnouncementDTO;
  startsAt: number;
  endsAt: number | null;
}

function toCachedAnnouncement(doc: LeanDocument<AnnouncementAttrs>): CachedAnnouncement {
  const dto: AnnouncementDTO = Object.freeze({
    id: toId(doc._id),
    title: doc.title,
    body: doc.body,
    audience: doc.audience,
    level: doc.level,
    startsAt: toIso(doc.startsAt),
    endsAt: toIsoOrNull(doc.endsAt),
  });
  return { dto, startsAt: doc.startsAt.getTime(), endsAt: doc.endsAt ? doc.endsAt.getTime() : null };
}

/** Active announcements that have not ended yet, including scheduled ones. */
function activeAnnouncements(): Promise<readonly CachedAnnouncement[]> {
  return memoizeWithTtl(CACHE_KEY, CACHE_TTL_MS, async () => {
    await connectDB();
    const docs = await AnnouncementModel.find({
      isActive: true,
      $or: [{ endsAt: null }, { endsAt: { $gt: new Date() } }],
    })
      .sort({ startsAt: -1, _id: -1 })
      .limit(MAX_CACHED)
      .lean<LeanDocument<AnnouncementAttrs>[]>();
    return docs.map(toCachedAnnouncement);
  });
}

/** Clear the cached announcements on this server instance (call after any announcement write). */
export function invalidateAnnouncementsCache(): void {
  invalidateCache("announcements:*");
}

/** The announcement audience a signed-in role belongs to; visitors and admins see "ALL" announcements only. */
export function announcementAudienceForRole(role: Role | null | undefined): AnnouncementAudience {
  if (role === "FREELANCER") return "FREELANCERS";
  if (role === "CLIENT") return "CLIENTS";
  return "ALL";
}

const LEVEL_PRIORITY: Record<AnnouncementLevel, number> = { WARNING: 0, INFO: 1 };

/**
 * Announcements to show right now to `audience`: those for everyone plus
 * those for that audience ("ALL" gets only the ones for everyone). Warnings
 * first, then the most recently started.
 */
export async function getActiveAnnouncements(
  audience: AnnouncementAudience,
  now: Date = new Date(),
): Promise<AnnouncementDTO[]> {
  const at = now.getTime();
  const announcements = await activeAnnouncements();
  return announcements
    .filter(
      (item) =>
        (item.dto.audience === "ALL" || item.dto.audience === audience) &&
        item.startsAt <= at &&
        (item.endsAt === null || item.endsAt > at),
    )
    .sort((a, b) => LEVEL_PRIORITY[a.dto.level] - LEVEL_PRIORITY[b.dto.level] || b.startsAt - a.startsAt)
    .map((item) => item.dto);
}
