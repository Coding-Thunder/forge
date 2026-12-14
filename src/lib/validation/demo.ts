import { z } from "zod";

/**
 * Demo data schemas (F10), shared by the admin demo-data forms, the showcase
 * sign-in buttons and their server actions (src/server/actions/demo.ts).
 * Isomorphic: no server imports.
 */

/** Typed into the reset dialog before demo data can be deleted. */
export const RESET_CONFIRMATION_TEXT = "RESET DEMO DATA";

/** Upper limits for one batch generated from the admin page (larger batches: `pnpm demo:generate`). */
export const DEMO_GENERATE_LIMITS = { jobs: 2_000, freelancers: 1_000, clients: 500 } as const;

/** A whole number typed into a text field (empty is rejected, not read as 0). */
function wholeNumber(max: number) {
  return z.union([z.string(), z.number()]).transform((value, ctx) => {
    const text = typeof value === "number" ? String(value) : value.trim().replace(/,/g, "");
    if (!/^\d+$/.test(text)) {
      ctx.addIssue({ code: "custom", message: "Enter a whole number (0 for none)." });
      return z.NEVER;
    }
    const parsed = Number(text);
    if (parsed > max) {
      ctx.addIssue({ code: "custom", message: `Use a number from 0 to ${max.toLocaleString("en-IN")}.` });
      return z.NEVER;
    }
    return parsed;
  });
}

/** Starts the initial seed with the documented default quantities. */
export const demoSeedSchema = z.object({});

export const demoGenerateSchema = z
  .object({
    jobs: wholeNumber(DEMO_GENERATE_LIMITS.jobs),
    freelancers: wholeNumber(DEMO_GENERATE_LIMITS.freelancers),
    clients: wholeNumber(DEMO_GENERATE_LIMITS.clients),
  })
  .superRefine((value, ctx) => {
    if (value.jobs + value.freelancers + value.clients === 0) {
      ctx.addIssue({ code: "custom", path: ["jobs"], message: "Add at least one job, freelancer or client." });
    }
  });
export type DemoGenerateInput = z.input<typeof demoGenerateSchema>;
export type DemoGenerateValues = z.output<typeof demoGenerateSchema>;

export const demoVerifySchema = z.object({});

export const demoResetSchema = z.object({
  confirmation: z
    .string()
    .trim()
    .refine((value) => value === RESET_CONFIRMATION_TEXT, `Type ${RESET_CONFIRMATION_TEXT} to confirm.`),
});
export type DemoResetInput = z.input<typeof demoResetSchema>;

export const SHOWCASE_ACCOUNT_KINDS = ["FREELANCER", "CLIENT"] as const;
export type ShowcaseAccountKind = (typeof SHOWCASE_ACCOUNT_KINDS)[number];

/** Re-hashes the sample accounts' password on the server (admin page, SUPER_ADMIN). */
export const showcaseRepairSchema = z.object({});

/** Ends every session of the sample accounts (admin page, SUPER_ADMIN). */
export const showcaseSignOutSchema = z.object({});

export const showcaseSignInSchema = z.object({
  account: z.enum(SHOWCASE_ACCOUNT_KINDS, "Choose the freelancer or the client account."),
});
export type ShowcaseSignInInput = z.input<typeof showcaseSignInSchema>;
