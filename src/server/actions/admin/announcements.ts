"use server";

import { revalidatePath } from "next/cache";
import {
  announcementIdSchema,
  createAnnouncementSchema,
  setAnnouncementActiveSchema,
  updateAnnouncementSchema,
} from "@/lib/validation/admin";
import { createAction } from "@/server/actions/_lib/action";
import {
  createAnnouncement,
  deleteAnnouncement,
  setAnnouncementActive,
  updateAnnouncement,
} from "@/server/services/announcements/admin";

/** Announcements (F8, admin.announcements.manage). Banners show in every layout, so all of them are refreshed. */

function revalidateAnnouncements(): void {
  revalidatePath("/admin/announcements");
  revalidatePath("/", "layout");
}

const RATE = { limit: 60, windowSec: 600 };

export const createAnnouncementAction = createAction({
  name: "admin.create_announcement",
  schema: createAnnouncementSchema,
  permission: "admin.announcements.manage",
  rateLimit: RATE,
  successMessage: "Announcement created.",
  handler: async (input, { actor }) => {
    const result = await createAnnouncement(actor, input);
    revalidateAnnouncements();
    return result;
  },
});

export const updateAnnouncementAction = createAction({
  name: "admin.update_announcement",
  schema: updateAnnouncementSchema,
  permission: "admin.announcements.manage",
  rateLimit: RATE,
  successMessage: "Announcement saved.",
  handler: async (input, { actor }) => {
    const result = await updateAnnouncement(actor, input);
    revalidateAnnouncements();
    return result;
  },
});

export const setAnnouncementActiveAction = createAction({
  name: "admin.set_announcement_active",
  schema: setAnnouncementActiveSchema,
  permission: "admin.announcements.manage",
  rateLimit: RATE,
  successMessage: (data: { isActive: boolean }) => (data.isActive ? "Announcement turned on." : "Announcement turned off."),
  handler: async (input, { actor }): Promise<{ isActive: boolean }> => {
    await setAnnouncementActive(actor, input);
    revalidateAnnouncements();
    return { isActive: input.isActive };
  },
});

export const deleteAnnouncementAction = createAction({
  name: "admin.delete_announcement",
  schema: announcementIdSchema,
  permission: "admin.announcements.manage",
  rateLimit: RATE,
  successMessage: "Announcement deleted.",
  handler: async (input, { actor }): Promise<{ deleted: true }> => {
    await deleteAnnouncement(actor, input.announcementId);
    revalidateAnnouncements();
    return { deleted: true };
  },
});
