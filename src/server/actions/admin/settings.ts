"use server";

import { revalidatePath } from "next/cache";
import { adminSettingsFormSchema } from "@/lib/validation/admin";
import { createAction } from "@/server/actions/_lib/action";
import { saveAdminSettings } from "@/server/services/admin/settings";

/** Platform settings (F8): SUPER_ADMIN only, optimistic concurrency on the loaded version. */

export const updatePlatformSettingsAction = createAction({
  name: "admin.update_settings",
  schema: adminSettingsFormSchema,
  permission: "admin.settings.manage",
  rateLimit: { limit: 30, windowSec: 600 },
  successMessage: "Settings saved.",
  handler: async (input, { actor }): Promise<{ version: number }> => {
    const settings = await saveAdminSettings(actor, input);
    // Prices, limits, features and legal details appear across the site.
    revalidatePath("/", "layout");
    return { version: settings.version };
  },
});
