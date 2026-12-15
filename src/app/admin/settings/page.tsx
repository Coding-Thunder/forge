import type { Metadata, Route } from "next";
import Link from "next/link";
import { CircleAlertIcon, CircleCheckIcon, CircleDashedIcon, LockIcon } from "lucide-react";
import { SettingsForm } from "@/components/admin/settings-form";
import { PageHeader } from "@/components/shared/page-header";
import { Section } from "@/components/shared/section";
import { ToneBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatDateTime, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { requireRole } from "@/server/auth/viewer";
import { getAdminSettings, type ReadinessItemDTO, type ReadinessState } from "@/server/services/admin/settings";

export const metadata: Metadata = { title: "Platform settings" };

type StateIcon = { icon: typeof CircleCheckIcon; className: string; label: string };

const STATE_ICONS: Record<ReadinessState, StateIcon> = {
  done: { icon: CircleCheckIcon, className: "text-success", label: "Done" },
  missing: { icon: CircleAlertIcon, className: "text-warning", label: "Missing" },
};

/** A missing optional item (GSTIN) is not a warning: neutral, and never counted as required. */
const OPTIONAL_MISSING: StateIcon = { icon: CircleDashedIcon, className: "text-muted-foreground", label: "Not added" };

/** Public pages Razorpay reviews (§28); they render what is entered below. */
const PUBLIC_PAGES: Array<{ href: string; label: string }> = [
  { href: "/", label: "Home" },
  { href: "/about", label: "About" },
  { href: "/pricing", label: "Pricing" },
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
  { href: "/refund-policy", label: "Refund policy" },
  { href: "/shipping-policy", label: "Shipping policy" },
  { href: "/contact", label: "Contact" },
];

function ReadinessRow({ item }: { item: ReadinessItemDTO }) {
  const state = item.optional && item.state === "missing" ? OPTIONAL_MISSING : STATE_ICONS[item.state];
  const Icon = state.icon;
  return (
    <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
      <Icon className={cn("mt-0.5 size-4 shrink-0", state.className)} aria-hidden />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
          {item.label}
          <span className="sr-only">: {state.label}</span>
          {item.optional ? (
            <ToneBadge tone="neutral" hideDot>
              Optional
            </ToneBadge>
          ) : null}
        </p>
        <p className="text-sm text-muted-foreground">{item.detail}</p>
      </div>
    </li>
  );
}

export default async function AdminSettingsPage() {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const { settings, canEdit, readiness } = await getAdminSettings(viewer);
  const missing = readiness.filter((item) => item.state !== "done" && !item.optional).length;
  const { version, updatedAt } = settings;

  return (
    <>
      <PageHeader
        title="Platform settings"
        description="Membership prices, plan limits, feature switches, billing details and support contacts. Changes apply across FORGE within a minute and are recorded in the audit log."
        meta={
          <span className="text-sm text-muted-foreground">
            Version {formatNumber(version)}
            {updatedAt ? ` · last changed ${formatDateTime(updatedAt)}` : ""}
          </span>
        }
      />
      <div className="space-y-6">
        {canEdit ? null : (
          <Alert variant="info">
            <LockIcon aria-hidden />
            <AlertTitle>View only</AlertTitle>
            <AlertDescription>Only super admins can change platform settings.</AlertDescription>
          </Alert>
        )}

        <Section
          variant="card"
          title="Website verification readiness"
          description={
            missing === 0
              ? "The business details Razorpay reviews are filled in and the legal pages are reviewed. Public pages show exactly what is entered here."
              : `${formatNumber(missing)} required ${missing === 1 ? "item is" : "items are"} missing. Public pages show only what is entered here and leave out anything missing.`
          }
        >
          <div className="space-y-4">
            <ul className="divide-y">
              {readiness.map((item) => (
                <ReadinessRow key={item.key} item={item} />
              ))}
            </ul>
            <div className="space-y-1.5 border-t pt-4">
              <p className="text-sm text-muted-foreground">Pages to check before applying, each linked from the site footer:</p>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {PUBLIC_PAGES.map((page) => (
                  <li key={page.href}>
                    <Link href={page.href as Route} target="_blank" className="font-medium text-primary-strong hover:underline">
                      {page.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Section>

        <SettingsForm settings={settings} version={version} canEdit={canEdit} />
      </div>
    </>
  );
}
