import { unstable_rethrow } from "next/navigation";
import { EyeIcon } from "lucide-react";
import { RelativeTime } from "@/components/shared/relative-time";
import { EndSupportViewButton } from "@/components/layout/session-actions";
import { toClientViewer, type ClientViewer } from "@/components/layout/client-viewer";
import { ROLE_LABELS } from "@/lib/domain/enums";
import { getViewer } from "@/server/auth/viewer";
import { logger } from "@/server/logger";

/** The ink bar itself; exported for the style guide. */
export function SupportViewBar({ viewer, preview = false }: { viewer: ClientViewer; preview?: boolean }) {
  const support = viewer.supportView;
  if (!support) return null;
  return (
    <div role="region" aria-label="Support view" className="bg-inverse text-inverse-foreground" data-print-hidden>
      <div className="mx-auto flex max-w-7xl flex-col gap-2.5 px-4 py-2.5 sm:px-6 md:flex-row md:items-center md:gap-4 lg:px-8">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <EyeIcon className="mt-0.5 size-4 shrink-0 text-ember-bright" aria-hidden />
          <div className="min-w-0 space-y-0.5">
            <p>
              <span className="font-medium">Support view (read-only):</span> you are seeing FORGE as{" "}
              <span className="font-medium">{viewer.fullName}</span>
              {viewer.username ? <span className="text-inverse-muted"> @{viewer.username}</span> : null}
              {viewer.role ? <span className="text-inverse-muted"> · {ROLE_LABELS[viewer.role]}</span> : null}
            </p>
            <p className="type-caption text-inverse-muted">
              Opened by {support.adminName} ({ROLE_LABELS[support.adminRole]}) · Reason: <span className="break-words">{support.reason}</span> ·
              Ends <RelativeTime date={support.expiresAt} className="text-inverse-foreground" />
            </p>
          </div>
        </div>
        {preview ? null : <EndSupportViewButton className="shrink-0 self-start md:self-auto" />}
      </div>
    </div>
  );
}

/**
 * Shown on every page while an admin is in support view (§13): who is being
 * viewed, by whom, why, when it ends, and a way out.
 */
export async function SupportViewBanner() {
  let viewer: ClientViewer | null = null;
  try {
    viewer = toClientViewer(await getViewer());
  } catch (error) {
    unstable_rethrow(error);
    logger.warn("layout.support_banner_unavailable", { error });
    return null;
  }
  if (!viewer?.supportView) return null;
  return <SupportViewBar viewer={viewer} />;
}
