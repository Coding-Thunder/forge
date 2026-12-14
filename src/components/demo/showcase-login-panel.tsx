import { logger } from "@/server/logger";
import { showcaseAvailability, type ShowcaseAvailability } from "@/server/seed";
import { ShowcaseLoginButtons } from "./showcase-login-buttons";

/**
 * Sign-in to the two labelled sample (showcase) accounts, shown on /login
 * (F10, docs/ARCHITECTURE.md §17). Renders nothing unless
 * `features.showcaseLogins` is on and an account exists. The password stays
 * on the server (derived there, or DEMO_SHOWCASE_PASSWORD): the buttons only
 * name the account.
 */
export async function ShowcaseLoginPanel() {
  let availability: ShowcaseAvailability;
  try {
    availability = await showcaseAvailability();
  } catch (error) {
    // The panel is optional: the sign-in form must still render.
    logger.warn("demo.showcase_panel_unavailable", { error });
    return null;
  }
  if (!availability.enabled) return null;
  const accounts = availability.accounts.filter((entry) => entry.exists).map((entry) => entry.account);

  return (
    <section aria-labelledby="showcase-login-title" className="space-y-3 rounded-lg border border-dashed bg-muted/40 p-4">
      <div className="space-y-1">
        <h2 id="showcase-login-title" className="type-title-4 text-foreground">
          Explore with a sample account
        </h2>
        <p className="text-sm text-pretty text-muted-foreground">
          See how hiring and project work look from the inside. Sample accounts come with sample profiles, jobs, contracts and
          messages, and can act only on sample records.
        </p>
      </div>
      <ShowcaseLoginButtons accounts={accounts} />
    </section>
  );
}
