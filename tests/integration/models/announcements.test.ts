import { describe, expect, it } from "vitest";
import { AnnouncementModel } from "@/server/models/announcement";
import {
  announcementAudienceForRole,
  getActiveAnnouncements,
  invalidateAnnouncementsCache,
} from "@/server/services/announcements/read";
import { createAdminUser, createAnnouncement } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";

setupTestDatabase();

const MINUTE = 60_000;
const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * MINUTE);

describe("getActiveAnnouncements", () => {
  it("shows announcements for everyone plus the viewer's audience", async () => {
    const admin = await createAdminUser();
    await createAnnouncement({ title: "For everyone", audience: "ALL", createdBy: admin._id });
    await createAnnouncement({ title: "For freelancers", audience: "FREELANCERS", createdBy: admin._id });
    await createAnnouncement({ title: "For clients", audience: "CLIENTS", createdBy: admin._id });

    const titles = async (audience: Parameters<typeof getActiveAnnouncements>[0]) =>
      (await getActiveAnnouncements(audience)).map((item) => item.title).sort();

    expect(await titles("ALL")).toEqual(["For everyone"]);
    expect(await titles("FREELANCERS")).toEqual(["For everyone", "For freelancers"]);
    expect(await titles("CLIENTS")).toEqual(["For clients", "For everyone"]);
  });

  it("respects the schedule and the active flag", async () => {
    const admin = await createAdminUser();
    await createAnnouncement({ title: "Running", createdBy: admin._id });
    await createAnnouncement({ title: "Scheduled", startsAt: minutesFromNow(30), createdBy: admin._id });
    await createAnnouncement({
      title: "Ended",
      startsAt: minutesFromNow(-120),
      endsAt: minutesFromNow(-60),
      createdBy: admin._id,
    });
    await createAnnouncement({ title: "Switched off", isActive: false, createdBy: admin._id });

    expect((await getActiveAnnouncements("ALL")).map((item) => item.title)).toEqual(["Running"]);
    // The scheduled one appears once its start time passes, without a cache refresh.
    const later = minutesFromNow(31);
    expect((await getActiveAnnouncements("ALL", later)).map((item) => item.title).sort()).toEqual([
      "Running",
      "Scheduled",
    ]);
  });

  it("puts warnings first, then the most recent", async () => {
    const admin = await createAdminUser();
    await createAnnouncement({ title: "Older info", startsAt: minutesFromNow(-30), createdBy: admin._id });
    await createAnnouncement({ title: "Newer info", startsAt: minutesFromNow(-5), createdBy: admin._id });
    await createAnnouncement({ title: "Warning", level: "WARNING", startsAt: minutesFromNow(-60), createdBy: admin._id });
    expect((await getActiveAnnouncements("ALL")).map((item) => item.title)).toEqual(["Warning", "Newer info", "Older info"]);
  });

  it("returns plain DTOs and caches until invalidated", async () => {
    const created = await createAnnouncement({ title: "Cached" });
    const [item] = await getActiveAnnouncements("ALL");
    expect(item).toEqual({
      id: created._id.toHexString(),
      title: "Cached",
      body: created.body,
      audience: "ALL",
      level: "INFO",
      startsAt: created.startsAt.toISOString(),
      endsAt: null,
    });

    await AnnouncementModel.updateOne({ _id: created._id }, { $set: { isActive: false } });
    expect(await getActiveAnnouncements("ALL")).toHaveLength(1);
    invalidateAnnouncementsCache();
    expect(await getActiveAnnouncements("ALL")).toHaveLength(0);
  });
});

describe("announcementAudienceForRole", () => {
  it("maps roles to audiences", () => {
    expect(announcementAudienceForRole("FREELANCER")).toBe("FREELANCERS");
    expect(announcementAudienceForRole("CLIENT")).toBe("CLIENTS");
    expect(announcementAudienceForRole("ADMIN")).toBe("ALL");
    expect(announcementAudienceForRole(null)).toBe("ALL");
  });
});
