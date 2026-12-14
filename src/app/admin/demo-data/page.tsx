import type { Metadata } from "next";
import Link from "next/link";
import { DatabaseIcon, HistoryIcon, LockIcon, ShieldAlertIcon } from "lucide-react";
import { DemoProgress } from "@/components/demo/demo-progress";
import { DemoBatchesTable, DemoCountsTable } from "@/components/demo/demo-tables";
import { GenerateDemoForm } from "@/components/demo/generate-demo-form";
import { ResetDemoButton } from "@/components/demo/reset-demo-button";
import { SeedDemoButton } from "@/components/demo/seed-demo-button";
import { ShowcaseAccountActions } from "@/components/demo/showcase-account-actions";
import { VerifyDemoPanel } from "@/components/demo/verify-demo-panel";
import { PATHS, toRoute } from "@/components/layout/nav";
import { DemoBadge } from "@/components/shared/demo-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { KeyValueList } from "@/components/shared/key-value-list";
import { PageHeader } from "@/components/shared/page-header";
import { Section } from "@/components/shared/section";
import { StatCard, StatGrid } from "@/components/shared/stat-card";
import { ToneBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { DEMO_BATCH_KIND_LABELS } from "@/lib/domain/enums";
import { formatNumber, pluralize } from "@/lib/format";
import { can } from "@/server/auth/rbac";
import { requirePermission } from "@/server/auth/viewer";
import { checkDestructiveOperationSafety } from "@/server/db/safety";
import { DEFAULT_SEED_QUANTITIES, getDemoDataOverview, type DemoDataOverview } from "@/server/seed";
import { getPlatformSettings } from "@/server/services/settings";

export const metadata: Metadata = { title: "Demo data" };

/** Seed and generate keep running after their action returns (`after()`); a full seed takes about a minute. */
export const maxDuration = 300;

function countOf(overview: DemoDataOverview, collection: string): number {
  return overview.counts.find((row) => row.collection === collection)?.count ?? 0;
}

function OnOff({ on }: { on: boolean }) {
  return <ToneBadge tone={on ? "success" : "neutral"}>{on ? "On" : "Off"}</ToneBadge>;
}

/** Admin demo-data tools (F10, docs/DEMO-DATA.md): counts, batches, seed, generate, verify and reset. */
export default async function AdminDemoDataPage() {
  const viewer = await requirePermission("admin.demo.manage");
  const [overview, safety, settings] = await Promise.all([getDemoDataOverview(), checkDestructiveOperationSafety(), getPlatformSettings()]);
  const readOnly = viewer.supportView !== null;
  const running = overview.running;
  const busy = running !== null && !running.stale;
  const { demoMode, showcaseLogins } = settings.features;
  // Sample sign-in is a super admin setting, so are the tools for the sample accounts.
  const managesShowcase = can(viewer.role, "admin.settings.manage");
  const showcaseExists = overview.showcase.accounts.some((account) => account.exists);

  return (
    <>
      <PageHeader
        title="Demo data"
        description="Sample accounts, jobs and activity for FORGE's simulated marketplace. Every demo record is labelled, kept apart from real records and can be removed in one step."
        meta={
          <>
            <DemoBadge label="Demo records" />
            <span className="text-sm text-muted-foreground">{pluralize(overview.total, "demo record")}</span>
            <ToneBadge tone={demoMode ? "info" : "neutral"}>{demoMode ? "Demo mode on" : "Demo mode off"}</ToneBadge>
          </>
        }
      />

      <div className="space-y-6">
        {readOnly ? (
          <Alert variant="info">
            <LockIcon aria-hidden />
            <AlertTitle>View only</AlertTitle>
            <AlertDescription>Support view is read-only. End the support view to seed, generate, verify or reset demo data.</AlertDescription>
          </Alert>
        ) : null}

        {safety.allowed ? null : (
          <Alert variant="warning">
            <ShieldAlertIcon aria-hidden />
            <AlertTitle>Demo data tools are disabled on this database: {safety.reason}</AlertTitle>
            <AlertDescription>
              Seeding, generating and resetting run only against the local development database. The integrity checks below still work
              because they only read.
            </AlertDescription>
          </Alert>
        )}

        {running ? (
          <Section variant="card" title="Running now" description={`Batch ${running.batchId}`}>
            <DemoProgress
              kindLabel={DEMO_BATCH_KIND_LABELS[running.kind]}
              stage={running.progress?.stage ?? "Queued"}
              completed={running.progress?.completed ?? 0}
              total={running.progress?.total ?? 0}
              startedAt={running.startedAt}
              stale={running.stale}
            />
          </Section>
        ) : null}

        <StatGrid>
          <StatCard label="Demo accounts" value={formatNumber(countOf(overview, "users"))} hint="Freelancers and clients" />
          <StatCard label="Demo jobs" value={formatNumber(countOf(overview, "jobs"))} hint={pluralize(countOf(overview, "proposals"), "proposal")} />
          <StatCard label="Demo contracts" value={formatNumber(countOf(overview, "contracts"))} hint={pluralize(countOf(overview, "reviews"), "review")} />
          <StatCard label="Demo messages" value={formatNumber(countOf(overview, "messages"))} hint={pluralize(countOf(overview, "conversations"), "conversation")} />
        </StatGrid>

        <div className="grid gap-6 lg:grid-cols-2">
          <Section
            variant="card"
            title="Initial seed"
            description="Creates the full demo marketplace from the configured seed, so every run produces the same records."
          >
            {!safety.allowed ? (
              <p className="text-sm text-muted-foreground">Seeding is not available on this database.</p>
            ) : overview.seeded ? (
              <p className="text-sm text-muted-foreground">
                The initial seed exists. Generate an additional batch below, or reset demo data before seeding again.
              </p>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  {formatNumber(DEFAULT_SEED_QUANTITIES.freelancers)} freelancers, {formatNumber(DEFAULT_SEED_QUANTITIES.clients)} clients,{" "}
                  {formatNumber(DEFAULT_SEED_QUANTITIES.jobs)} jobs and their proposals, contracts, reviews, messages and notifications.
                </p>
                <SeedDemoButton quantities={{ ...DEFAULT_SEED_QUANTITIES }} disabled={busy} />
              </div>
            )}
          </Section>

          <Section variant="card" title="Demo mode and sample accounts" description="How the simulated marketplace is presented to members.">
            <div className="space-y-4">
              <KeyValueList
                items={[
                  {
                    label: "Demo mode",
                    value: <OnOff on={demoMode} />,
                    hint: "While on, every page shows a short notice that FORGE shows a simulated marketplace.",
                  },
                  {
                    label: "Sample account sign-in",
                    value: <OnOff on={showcaseLogins} />,
                    hint: "Turning it off signs both sample accounts out at once.",
                  },
                  {
                    label: "Sample account password",
                    value: overview.showcase.passwordSource === "OVERRIDE" ? "Set by DEMO_SHOWCASE_PASSWORD" : "Derived on the server",
                    hint: "Never shown or stored in plain text. If sample sign-in stops working, for example after BETTER_AUTH_SECRET changes, repair the sample accounts.",
                  },
                  ...overview.showcase.accounts.map((account) => ({
                    label: account.role === "FREELANCER" ? "Sample freelancer" : "Sample client",
                    value: <span className="break-all">{account.email}</span>,
                    hint: account.exists ? "Created" : "Not created yet: every initial seed creates it",
                  })),
                ]}
              />
              {managesShowcase ? <ShowcaseAccountActions accountsExist={showcaseExists} /> : null}
              <p className="text-sm">
                <Link href={toRoute(PATHS.admin.settings)} className="font-medium text-primary underline-offset-4 hover:underline">
                  Change demo mode and sample sign-in in platform settings
                </Link>
              </p>
            </div>
          </Section>
        </div>

        {safety.allowed ? (
          <Section
            variant="card"
            title="Generate more"
            description="Adds new demo clients, freelancers and jobs, with proposals from new and existing demo freelancers. Each batch uses its own seed."
          >
            <GenerateDemoForm disabled={busy || readOnly} />
          </Section>
        ) : null}

        <Section variant="card" title="Integrity checks" description="Read-only checks of every demo record. Run them after seeding, generating or changing demo data.">
          <VerifyDemoPanel />
        </Section>

        <Section title="Demo records" description="What the demo batches created, by type.">
          {overview.total === 0 ? (
            <EmptyState
              icon={DatabaseIcon}
              title="No demo data yet"
              description={
                safety.allowed
                  ? "Use Seed demo data above to fill the marketplace with sample accounts, jobs and activity."
                  : "Demo data is created on the local development database with pnpm demo:seed."
              }
            />
          ) : (
            <DemoCountsTable counts={overview.counts} />
          )}
        </Section>

        <Section title="Batches" description="The 20 most recent seed and generate runs. Reset batches stay listed as history.">
          {overview.batches.length === 0 ? (
            <EmptyState
              icon={HistoryIcon}
              title="No batches yet"
              description="Each seed or generated batch appears here with its status and the records it created, starting with the initial seed."
            />
          ) : (
            <DemoBatchesTable batches={overview.batches} />
          )}
        </Section>

        {safety.allowed ? (
          <Section
            variant="card"
            title="Reset demo data"
            description="Deletes every demo record and real members' references to them. Real accounts and records are never touched."
          >
            <div className="flex flex-wrap items-center gap-3">
              <ResetDemoButton total={overview.total} disabled={busy || overview.total === 0} />
              {overview.total === 0 ? <span className="text-sm text-muted-foreground">There is no demo data to reset.</span> : null}
              {busy ? <span className="text-sm text-muted-foreground">Wait for the running batch to finish.</span> : null}
            </div>
          </Section>
        ) : null}
      </div>
    </>
  );
}
