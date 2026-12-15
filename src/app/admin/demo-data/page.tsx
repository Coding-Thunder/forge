import type { Metadata } from "next";
import Link from "next/link";
import { DatabaseIcon, HistoryIcon, LockIcon, ShieldAlertIcon } from "lucide-react";
import { DemoProgress } from "@/components/demo/demo-progress";
import { batchLabel, DemoBatchesTable, DemoCountsTable } from "@/components/demo/demo-tables";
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
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { DEMO_BATCH_KIND_LABELS } from "@/lib/domain/enums";
import { formatDateTime, formatNumber, pluralize } from "@/lib/format";
import { can } from "@/server/auth/rbac";
import { requirePermission } from "@/server/auth/viewer";
import { checkDestructiveOperationSafety, readDatabaseEnvironmentMarker } from "@/server/db/safety";
import { DEFAULT_SEED_QUANTITIES, getDemoDataOverview, type DemoBatchDTO, type DemoDataOverview } from "@/server/seed";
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

/** An email address that wraps after the "@" on narrow screens, never inside a word. */
function EmailAddress({ email }: { email: string }) {
  const at = email.lastIndexOf("@");
  if (at === -1) return email;
  return (
    <>
      {email.slice(0, at + 1)}
      <wbr />
      {email.slice(at + 1)}
    </>
  );
}

/** The command the operator runs on production (owner decision 2026-12-15); the page never runs it and names no flags. */
const PRODUCTION_SEED_COMMAND = "pnpm marketplace:seed-production";

/** Production: the batch of the production marketplace seed, its status and counts (read-only). */
function ProductionSeedStatus({ batch }: { batch: DemoBatchDTO | null }) {
  if (!batch) {
    return (
      <p className="text-sm text-muted-foreground">
        Not seeded yet. The operator adds the sample marketplace with {PRODUCTION_SEED_COMMAND}, which only inserts labelled sample records and
        never changes real ones, then turns on Show demo data in platform settings.
      </p>
    );
  }
  const finished = batch.status === "COMPLETE";
  // A run that still sends heartbeats is writing the batch; running the command again now only reports it busy.
  const writing = batch.status === "SEEDING" && !batch.stale;
  return (
    <div className="space-y-3">
      <KeyValueList
        items={[
          { label: "Batch", value: <span className="break-all">{batch.batchId}</span> },
          { label: "Status", value: <StatusBadge kind="demoBatch" status={batch.status} label={batch.stale ? "Stopped" : undefined} /> },
          { label: "Sample records", value: finished ? formatNumber(batch.total) : "Not finished" },
          { label: "Runs", value: formatNumber(batch.attempts) },
          { label: "Started", value: formatDateTime(batch.startedAt) },
          { label: "Finished", value: batch.finishedAt ? formatDateTime(batch.finishedAt) : "Not finished" },
        ]}
      />
      {batch.error ? <p className="text-sm break-words text-destructive">{batch.error}</p> : null}
      <p className="text-sm text-muted-foreground">
        {finished
          ? `Seeded with ${PRODUCTION_SEED_COMMAND}. Running it again changes nothing. Show demo data can be turned on in platform settings from a minute after it finished.`
          : writing
            ? `A run of ${PRODUCTION_SEED_COMMAND} is writing this batch now. It only inserts labelled sample records and deletes nothing.`
            : `The operator runs ${PRODUCTION_SEED_COMMAND} again to finish this batch: it inserts only the missing records and deletes nothing.`}
      </p>
    </div>
  );
}

/** Admin demo-data tools (F10, docs/DEMO-DATA.md): counts, batches, seed, generate, verify and reset. */
export default async function AdminDemoDataPage() {
  const viewer = await requirePermission("admin.demo.manage");
  const [overview, safety, settings, marker] = await Promise.all([
    getDemoDataOverview(),
    checkDestructiveOperationSafety(),
    getPlatformSettings(),
    readDatabaseEnvironmentMarker(),
  ]);
  // The production database: the sample marketplace comes only from the operator's production seed; the page only reads.
  const onProduction = marker === "production";
  const readOnly = viewer.supportView !== null;
  const running = overview.running;
  const busy = running !== null && !running.stale;
  const { demoMode, showcaseLogins } = settings.features;
  // Sample sign-in is a super admin setting, so are the tools for the sample accounts.
  const managesShowcase = can(viewer.role, "admin.settings.manage") && !onProduction;
  const showcaseExists = overview.showcase.accounts.some((account) => account.exists);

  return (
    <>
      <PageHeader
        title="Demo data"
        description={
          onProduction
            ? "The sample marketplace on this production database: labelled sample accounts, jobs and activity, kept apart from real records. Turning Show demo data off hides all of them at once."
            : "Sample accounts, jobs and activity for FORGE's simulated marketplace. Every demo record is labelled, kept apart from real records and can be removed in one step."
        }
        meta={
          <>
            <DemoBadge label="Demo records" />
            <span className="text-sm text-muted-foreground">{pluralize(overview.total, "demo record")}</span>
            <ToneBadge tone={demoMode ? "info" : "neutral"}>{demoMode ? "Show demo data: on" : "Show demo data: off"}</ToneBadge>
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
              {onProduction
                ? `Seeding, generating and resetting from this page run only against the local development database. On this production database the operator adds the sample marketplace with ${PRODUCTION_SEED_COMMAND}, which only inserts labelled sample records and never changes real ones; it creates no sample sign-in accounts. The integrity checks below still work because they only read.`
                : "Seeding, generating and resetting run only against the local development database. The integrity checks below still work because they only read."}
            </AlertDescription>
          </Alert>
        )}

        {running ? (
          <Section variant="card" title="Running now" description={`Batch ${running.batchId}`}>
            <DemoProgress
              kindLabel={running.profile === "PRODUCTION" ? batchLabel(running) : DEMO_BATCH_KIND_LABELS[running.kind]}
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
            title={onProduction ? "Sample marketplace" : "Initial seed"}
            description={
              onProduction
                ? `Added by the operator with ${PRODUCTION_SEED_COMMAND}. Real records are never changed.`
                : "Creates the full demo marketplace from the configured seed, so every run produces the same records."
            }
          >
            {onProduction ? (
              <ProductionSeedStatus batch={overview.production} />
            ) : !safety.allowed ? (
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
                    label: "Show demo data",
                    value: <OnOff on={demoMode} />,
                    hint: "While on, sample listings and profiles appear in the marketplace with their “Sample” labels, and every page shows a short notice that most or some listings are samples.",
                  },
                  {
                    label: "Showcase sign-ins",
                    value: <OnOff on={showcaseLogins} />,
                    hint: onProduction
                      ? "Keep it off: the production seed creates no sample sign-in accounts, so no sample account can sign in."
                      : "Turning it off signs both sample accounts out at once.",
                  },
                  ...(onProduction
                    ? []
                    : [
                        {
                          label: "Sample account password",
                          value: overview.showcase.passwordSource === "OVERRIDE" ? "Set by DEMO_SHOWCASE_PASSWORD" : "Derived on the server",
                          hint: "Never shown or stored in plain text. If sample sign-in stops working, for example after BETTER_AUTH_SECRET changes, repair the sample accounts.",
                        },
                      ]),
                  ...overview.showcase.accounts.map((account) => ({
                    label: account.role === "FREELANCER" ? "Sample freelancer" : "Sample client",
                    value: <EmailAddress email={account.email} />,
                    hint: onProduction
                      ? "Not created on production: sample sign-in accounts exist only on development databases"
                      : account.exists
                        ? "Created"
                        : "Not created yet: every initial seed creates it",
                  })),
                ]}
              />
              {managesShowcase ? <ShowcaseAccountActions accountsExist={showcaseExists} /> : null}
              <p className="text-sm">
                <Link href={toRoute(PATHS.admin.settings)} className="font-medium text-primary underline-offset-4 hover:underline">
                  Change Show demo data and Showcase sign-ins in platform settings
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
          <VerifyDemoPanel production={onProduction} />
        </Section>

        <Section title="Demo records" description="What the demo batches created, by type.">
          {overview.total === 0 ? (
            <EmptyState
              icon={DatabaseIcon}
              title="No demo data yet"
              description={
                safety.allowed
                  ? "Use Seed demo data above to fill the marketplace with sample accounts, jobs and activity."
                  : onProduction
                    ? `The operator adds the sample marketplace with ${PRODUCTION_SEED_COMMAND}.`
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
