"use server";

import { revalidatePath } from "next/cache";
import { CONTACT_RATE_LIMIT, contactMessageSchema } from "@/lib/validation/contact";
import { submitContactMessage } from "@/server/services/contact";
import { createPublicAction } from "./_lib/action";

/**
 * The public contact form (F1). Anyone may send it, signed in or not, with or
 * without a membership (§18 lists `contact.*` as public); it is rate-limited
 * per client IP and refused during a support view.
 */
export const sendContactMessageAction = createPublicAction({
  name: "contact.send",
  schema: contactMessageSchema,
  rateLimit: CONTACT_RATE_LIMIT,
  successMessage: "Message sent. We reply by email.",
  handler: async (input, context) => {
    const result = await submitContactMessage(input, context);
    revalidatePath("/admin/reports");
    return result;
  },
});
