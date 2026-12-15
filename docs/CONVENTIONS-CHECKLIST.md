# FORGE conventions checklist (wave 2)

For the ten wave-2 agents. `docs/ARCHITECTURE.md` is the contract and wins over this file; this file shows how the foundation APIs fit together. Every code block below was compiled (`next typegen` + `tsc`) and linted against the real foundation, and the test was run, on 2026-12-11. The examples use F2, F4, F6 and F8 paths: copy the shape, not the file, and create only files you own (§5).

## Before you start

- Own only your files (§5). Changes anyone else must make go in your final report as requests.
- Every page and route handler you add must be in §24 **and** in `ROUTE_ACCESS` in `src/server/access/policy.ts`. `tests/unit/access/policy.test.ts` fails for any `page.tsx` or `route.ts` that is not listed. Do not edit `policy.ts`; ask for changes in your report.
- Payment Shield (§18): every guard and every `createAction` requires membership unless told otherwise. Pass `membership: "exempt"` only where `policy.ts` says exempt:
  - pages: the public pages, `/onboarding`, `/membership`, `/membership/status`, `/dashboard/{profile,portfolio,settings,notifications,subscription}`, `/client/{notifications,payments,settings}`, `/invoices/[id]`;
  - actions whose `name` starts with `auth.`, `notifications.`, `onboarding.`, `profile.`, `portfolio.`, `account.`, `settings.`, `membership.` or `contact.` (`MEMBERSHIP_EXEMPT_ACTIONS`; F7: name the membership actions `membership.<verb>`, e.g. `membership.create_order`, `membership.verify_payment`, `membership.report_failure`, `membership.cancel`, `membership.resume`);
  - route handlers marked exempt in `ROUTE_ACCESS` (`MEMBERSHIP_EXEMPT_API_ROUTES`).

  See "Payment Shield" below for what the policy test checks.
- Server modules start with `import "server-only";`. Client components import isomorphic code (`@/lib/**` except the server-only `@/lib/env`, `@/components/**`), server actions from `@/server/actions/*` and types (`import type`); never runtime code from any other `@/server/**` module.
- Not allowed: `any`, `@ts-ignore`, TODO/FIXME, `console.*` (use `logger.info("domain.event", { ... })` from `@/server/logger`), commented-out code, placeholder text, `"use cache"`, `cacheLife`, `cacheTag`, `updateTag`, `export const instant` (Cache Components is off).
- Money is integer paise; show it with `<Money>` or `<MoneyRange>`. DTOs carry ids as strings (`toId`) and dates as ISO strings (`toIso`).
- Samples (§17): production holds labelled sample records (`isDemo: true`) next to genuine ones. Public listings and searches spread `demoFilter(demoMode)` and sort with `genuineFirst`; every mutation calls `assertSameDataRealm(actor, entity)`; members and visitors read the word "sample", with a `<SampleBadge />` next to each sample. See "Samples" below.
- Databases: tests use the Vitest memory replica set only. Never open `.env.prod` or `.env.local`, never touch port 27017, and never weaken, bypass or mock the production-data guards (§27).

## Payment Shield

Membership is worked out on every request (`getMembership`, exposed as `viewer.membership`). It is never cached between requests or stored on the user.

- Without membership access:
  - pages (`requireViewer`, `requireRole`, `requirePermission`) redirect to `/membership?next=<current path>`, after the sign-in, onboarding and role or permission checks;
  - actions (`createAction`) and route handlers (`requireActor`, `requireApiViewer`) fail with `MembershipRequiredError`: 402, code `MEMBERSHIP_REQUIRED`. `requireActor` checks, in order: signed in, support view (read only), onboarding, role, permission, membership, verified email;
  - services that count usage call `assertCanSubmitProposal(actor)` or `assertCanOpenJob(actor)` from `@/server/billing/entitlements`. They throw `MembershipRequiredError` first, then `PlanLimitError`, and read the database themselves, so an old or forged actor cannot get through.
- The area layouts (`/dashboard`, `/client`) check only the role, so every page calls its own guard.
- Do not build membership prompts.
  - The app shell already shows `MembershipBanner` (no membership, payment being confirmed, payment failed, ended, ending soon, cancelled) and locks member-only navigation.
  - `handleActionResult` and `<FormRootError />` add a "Choose a plan" link to `/membership` for `MEMBERSHIP_REQUIRED`. For your own error UI, use `actionErrorLink(error, next?)` from `@/lib/forms`.
  - A link to a member-only page shown to someone without access uses `membershipHref(path)` (§11).
- `tests/unit/access/policy.test.ts` checks all of `src`:
  - every `page.tsx` and `route.ts` is in `ROUTE_ACCESS`, which must match §24 and the §18 allowlist;
  - every page that needs a signed-in account calls `requireViewer`, `requireRole` or `requirePermission` itself. A layout's guard does not count;
  - mutating route handlers call `requireActor` and `assertSameOrigin`. Member-only route handlers call `requireApiViewer` or `requireActor`;
  - an `"exempt"` string, in any quote style, appears only as the `membership` option of a guard call or a `createAction` config, and only where the policy allows it;
  - `membership` and the action `name` are literals written in the call: no variables, spreads, conditionals or values built at runtime. Only the exact value `"exempt"` skips the check; anything else counts as required;
  - `createPublicAction` is only for `PUBLIC_ACTIONS` (`auth.*`, `contact.*`, `support_view.end`, `demo.showcase_sign_in`).
- Tests: factory users are members (§8). To test the shield, create the user with `membership: "none"` (or `"pending"`, `"failed"`, `"expired"`, `"refunded"`, `"revoked"`). Pages should then redirect to `/membership?next=...` and actions should return `MEMBERSHIP_REQUIRED`.

## Samples

Owner decision 2026-12-15 (§17): production launches with a marketplace of labelled sample records next to genuine activity. A sample is any record with `isDemo: true`. Real members can browse samples but never act on them.

- **Wording.** Members and visitors read "sample" ("Sample", "Sample listing", "Sample profile", "Sample account"), never "demo", "showcase", "simulated", "seed", "batch" or "fake". `tests/integration/public/samples.test.ts` fails on those words in the pages it renders. `<DemoBadge />` is for admin pages only.
- **Labels.** `<SampleBadge />` (`@/components/shared/sample-badge`) marks each sample job, profile, client, review and amount.
  - Render it from the record's own `isDemo`, never from the disclosure setting.
  - Put it next to the heading or link, never inside it, so names stay exactly the person's or the job's. On a card whose whole surface is a link, lift it above the link (`relative z-10`, as `JobCard` does).
  - Its text comes from `@/components/marketplace/sample-copy` (`SAMPLE_LABEL`, `SAMPLE_LISTING`, `SAMPLE_PROFILE`, `SAMPLE_CLIENT`, `SAMPLE_REVIEW`). A group of sample amounts also carries `SAMPLE_AMOUNTS_NOTE` ("Sample amounts. No money moved."); where every amount is a link, that caption replaces the badges.
- **Disclosure copy** comes only from `sample-copy.ts` and follows `getSampleDisclosure()` (`@/server/services/public`, server-only: pass the share to client components). It returns `"most"`, `"some"` or `null` (say nothing). Use `SAMPLE_SITE_NOTICE[share]` and `sampleMarketplaceNotice(share)`; never write a disclosure sentence inline or work out the share yourself. Link explanations to `/about#sample-content` (`SAMPLE_CONTENT_ANCHOR`). Where a real account can't act on a sample, show `SAMPLE_JOB_NOTE` or `SAMPLE_PROFILE_NOTE` instead of the action.
- **Nothing invented, nothing technical.** A sample profile or client shows no "Member since", last activity, education or certifications, and no sample carries a verified or earnings claim. Sample reviews are never testimonials, and marketing pages use no sample as evidence. Public and member pages never show `isDemo`, `demoBatchId`, a batch id, a seed or any other seed metadata.
- **Genuine first.** Every public listing query sorts with `genuineFirst(sort)` (`@/server/services/marketplace/listing`): genuine records before samples, then the listing's own order, ending with `_id`. Count listings by realm with `countListedJobsByRealm()` and `countListedFreelancersByRealm()` (`@/server/services/marketplace/realm`), and never add the genuine and sample numbers together.
- **Realm guards** (`@/server/security/demo-guard`) in every new action on a record that can be a sample:
  - `assertSameDataRealm(actor, entity)` in every mutation. Real accounts never apply to, hire, message, invite, save, review or pay a sample; sample accounts act only on samples. A refusal is a `DemoRestrictedError`, by default "This is a sample that shows how FORGE works. You can browse it, but you can't act on it."
  - `assertCanModerate(actor, entity)` only in staff moderation: a real ADMIN or SUPER_ADMIN may moderate samples as well. Never use it for payments, refunds, withdrawals, memberships, disputes, roles, sessions, sign-out or support view. `tests/unit/security/demo-guard.test.ts` lists its four callers (job, review, member status and portfolio moderation) and fails on any other. Moderation changes a sample in place and never deletes it, notifies nobody about a sample, and records `targetIsDemo` in the audit entry.
  - `assertNotSampleAccount(actor, refusal)` wherever a sample account would put new text on a public page (`SAMPLE_ACCOUNT_REFUSALS`: publishing a job, editing a listed job, a review comment, a contract title).
- **Analytics.** Genuine figures go through `@/server/services/analytics/genuine` (`countGenuine`, `countScoped`, `scopedStages`) with the record's references (`JOB_REFERENCES`, `PROPOSAL_REFERENCES`, `CONTRACT_REFERENCES`, `SUBSCRIPTION_REFERENCES`): a record is genuine only when it and every account and job it references have `isDemo: false`.
  - Money follows each record's own flag, so a sample is never money. The "Sample data" scope computes no money or membership figures (`null`, shown as "Not applicable to sample data").
  - Test-mode figures show only while `isTestModeVisible(testRows)` (`@/server/services/analytics/shared`) and are never added to live ones.
  - The marketplace inventory (`getMarketplaceInventory`) is the only view with both realms, side by side and never summed.
  - `tests/integration/admin/metrics-realm.test.ts` fails when a genuine figure moves because of samples.
- **The production seed** (`src/server/seed/production.ts`) is never imported by the app and is not exported from `@/server/seed`; it runs only through `pnpm marketplace:seed-production` (`tests/unit/demo/production-isolation.test.ts`).

## 1. Protected page with loading and empty states

`src/app/dashboard/saved-jobs/page.tsx`

```tsx
import type { Metadata } from "next";
import Link from "next/link";
import { BookmarkIcon } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { MoneyRange } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { RelativeTime } from "@/components/shared/relative-time";
import { Button } from "@/components/ui/button";
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item";
import { parsePageParams } from "@/lib/pagination";
import { requireRole } from "@/server/auth/viewer";
import { listSavedJobs } from "@/server/services/marketplace/saved-jobs";

export const metadata: Metadata = { title: "Saved jobs" };

export default async function SavedJobsPage({ searchParams }: PageProps<"/dashboard/saved-jobs">) {
  // Signed out → /login, wrong role → /unauthorized, no membership → /membership?next=… (§18).
  const viewer = await requireRole("FREELANCER");
  const page = await listSavedJobs(viewer, parsePageParams(await searchParams));

  return (
    <>
      <PageHeader title="Saved jobs" description="Jobs you bookmarked to come back to." />
      {page.total === 0 ? (
        <EmptyState
          icon={BookmarkIcon}
          title="No saved jobs yet"
          description="Save jobs while you browse and they appear here."
          action={
            <Button asChild>
              <Link href="/jobs">Browse jobs</Link>
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          <ItemGroup className="gap-3">
            {page.items.map(({ id, job, savedAt }) => (
              <Item key={id} variant="outline">
                <ItemContent>
                  <ItemTitle>
                    {job ? <Link href={`/jobs/${job.slug}`}>{job.title}</Link> : "This job is no longer available"}
                  </ItemTitle>
                  <ItemDescription>
                    {job ? <MoneyRange min={job.budgetMin} max={job.budgetMax} per={job.budgetType === "HOURLY" ? "hour" : undefined} /> : null}{" "}
                    Saved <RelativeTime date={savedAt} />
                  </ItemDescription>
                </ItemContent>
              </Item>
            ))}
          </ItemGroup>
          <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="saved jobs" />
        </div>
      )}
    </>
  );
}
```

`src/app/dashboard/saved-jobs/loading.tsx`

```tsx
import { LoadingSkeleton } from "@/components/shared/loading-skeleton";

export default function SavedJobsLoading() {
  return <LoadingSkeleton variant="page" />;
}
```

- Call the guard at the top of every protected page, even inside a guarded layout (the area layouts check only the role). `requireRole`, `requireViewer` and `requirePermission` redirect; on an exempt page pass `{ membership: "exempt" }`.
- `params` and `searchParams` are promises. Type them with the global `PageProps<"/route">` (also `LayoutProps<"/route">` and `RouteContext<"/api/route">`), generated by `next typegen`.
- One `PageHeader` per page (it renders the only `<h1>`). The area shell already provides the max-width container; do not add another `Container`. Pages under `(public)` wrap their content in `<Container>` (`@/components/shared/container`) themselves.
- Every list has an `EmptyState` with a next step, and every route with async data has a `loading.tsx`. Error boundaries already exist for `dashboard`, `client`, `admin` and `(public)`. Detail pages call `notFound()` when the entity is missing or not visible to the viewer.
- `Pagination` is URL-driven (`?page=`): read the params with `parsePageParams(await searchParams)`.
- Public pages that only adapt to the visitor call `getViewer()`, which returns `null` for visitors instead of redirecting.

## 2. Read service with demo visibility and pagination

`src/server/services/marketplace/saved-jobs.ts`

```ts
import "server-only";
import type { BudgetType, JobStatus } from "@/lib/domain/enums";
import type { PageParams, Paginated } from "@/lib/pagination";
import type { Viewer } from "@/server/auth/viewer";
import { toId, toIso, toObjectId } from "@/server/db/dto";
import { paginateModel } from "@/server/db/pagination";
import { JobModel } from "@/server/models/job";
import { SavedJobModel } from "@/server/models/saved-job";
import { demoFilter, getDemoVisibility } from "@/server/services/settings/demo";

export interface SavedJobDTO {
  id: string;
  savedAt: string;
  /** null when the job was removed after it was saved. */
  job: {
    id: string;
    slug: string;
    title: string;
    status: JobStatus;
    budgetType: BudgetType;
    budgetMin: number;
    budgetMax: number;
    isDemo: boolean;
  } | null;
}

/** The viewer's saved jobs, newest first. Reads take a Viewer, so a support view can show them. */
export async function listSavedJobs(viewer: Viewer, params: PageParams): Promise<Paginated<SavedJobDTO>> {
  const { demoMode } = await getDemoVisibility();
  const page = await paginateModel(
    SavedJobModel,
    { user: toObjectId(viewer.id), ...demoFilter(demoMode) },
    {
      params,
      sort: { createdAt: -1 },
      map: (doc) => ({ id: toId(doc._id), jobId: toId(doc.job), savedAt: toIso(doc.createdAt) }),
    },
  );

  const jobs = await JobModel.find({ _id: { $in: page.items.map((item) => toObjectId(item.jobId)) }, deletedAt: null })
    .select({ slug: 1, title: 1, status: 1, budgetType: 1, budgetMin: 1, budgetMax: 1, isDemo: 1 })
    .lean();
  const byId = new Map(jobs.map((job) => [job._id.toHexString(), job]));

  return {
    ...page,
    items: page.items.map(({ id, jobId, savedAt }) => {
      const job = byId.get(jobId);
      return {
        id,
        savedAt,
        job: job
          ? {
              id: jobId,
              slug: job.slug,
              title: job.title,
              status: job.status,
              budgetType: job.budgetType,
              budgetMin: job.budgetMin,
              budgetMax: job.budgetMax,
              isDemo: job.isDemo,
            }
          : null,
      };
    }),
  };
}
```

- Reads take a `Viewer` (or `Viewer | null` for public data), so they also work during a support view.
- `paginateModel(model, filter, { params, sort, projection?, map })` counts and reads in parallel, adds an `_id` tie-breaker and returns `Paginated<DTO>`; `map` receives lean documents.
- Public listings and searches: `const { demoMode } = await getDemoVisibility();` then `{ status: "OPEN", ...demoFilter(demoMode) }`, sorted with `genuineFirst(sort)` (see "Samples").
- DTOs list their fields explicitly. Never return a whole document, another user's email, `clientNote` to a freelancer, or payout details.

## 3. Shared Zod schema

`src/lib/validation/proposals.ts`

```ts
import { z } from "zod";
import { objectIdSchema, optionalTrimmedString } from "@/lib/validation/common";

/** One schema for the form (zodResolver) and the action (the server re-checks). */
export const withdrawProposalSchema = z.object({
  proposalId: objectIdSchema,
  reason: optionalTrimmedString(500),
});

export type WithdrawProposalInput = z.output<typeof withdrawProposalSchema>;
```

- Isomorphic: no server imports. Building blocks in `@/lib/validation/common`: `objectIdSchema`, `trimmedString(min, max)`, `optionalTrimmedString(max)` (empty becomes `null`), `httpUrlSchema`, `emailSchema`, `usernameSchema` and the `searchParam*` readers. Money typed in rupees: `moneyRupees({ min })` from `@/lib/money` (validates the text, outputs paise).

## 4. Mutating service: actor, ownership, realm and state transition

`src/server/services/proposals/service.ts`

```ts
import "server-only";
import type { ProposalStatus } from "@/lib/domain/enums";
import type { WithdrawProposalInput } from "@/lib/validation/proposals";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { toObjectId } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, NotFoundError } from "@/server/errors";
import { JobModel } from "@/server/models/job";
import { ProposalModel } from "@/server/models/proposal";
import { notify } from "@/server/notifications";
import { assertSameDataRealm } from "@/server/security/demo-guard";

const WITHDRAWABLE: ProposalStatus[] = ["SUBMITTED", "SHORTLISTED"];

/** The freelancer withdraws their own proposal (SUBMITTED or SHORTLISTED → WITHDRAWN); the client is notified. */
export async function withdrawProposal(actor: Actor, input: WithdrawProposalInput): Promise<{ proposalId: string }> {
  await connectDB();
  const proposal = await ProposalModel.findById(input.proposalId)
    .select({ job: 1, freelancer: 1, client: 1, status: 1, isDemo: 1 })
    .lean();
  // Missing and "not yours" give the same 404, so ids cannot be probed.
  if (!proposal || !proposal.freelancer.equals(actor.id)) throw new NotFoundError("Proposal not found.");
  assertSameDataRealm(actor, proposal);
  if (!WITHDRAWABLE.includes(proposal.status)) {
    throw new ConflictError("Only submitted or shortlisted proposals can be withdrawn.");
  }
  const job = await JobModel.findById(proposal.job).select({ title: 1 }).lean();

  return withTransaction(async (session) => {
    // The status precondition makes the transition atomic: if the client
    // accepted the proposal a moment ago, nothing matches.
    const updated = await ProposalModel.findOneAndUpdate(
      { _id: proposal._id, freelancer: proposal.freelancer, status: { $in: WITHDRAWABLE } },
      {
        $set: { status: "WITHDRAWN" },
        $push: { statusHistory: { status: "WITHDRAWN", at: new Date(), by: toObjectId(actor.id) } },
      },
      { returnDocument: "after", runValidators: true, session },
    ).lean();
    if (!updated) throw new ConflictError("This proposal changed a moment ago. Refresh and try again.");

    await notify({
      userId: proposal.client.toHexString(),
      type: "PROPOSAL_WITHDRAWN",
      title: "A proposal was withdrawn",
      body: `${actor.fullName} withdrew their proposal for "${job?.title ?? "your job"}".${input.reason ? ` Reason: ${input.reason}` : ""}`,
      link: `/client/applications?job=${proposal.job.toHexString()}`,
      isDemo: proposal.isDemo,
      email: { subject: "A proposal was withdrawn", category: "PROPOSALS" },
      session,
    });
    return { proposalId: proposal._id.toHexString() };
  });
}
```

- Order: load, check ownership (a 404 for "not yours" as well as "missing"), `assertSameDataRealm`, check the state (`ConflictError`), then a conditional write whose filter repeats the precondition, then side effects.
- Services take the `Actor` first. `createAction` checks role and permission; the service checks ownership. Both are mandatory (§11).
- Multi-document writes go in `withTransaction(async (session) => ...)`. Pass `session` to every write, to `notify` and to `recordAudit`. `session` is `null` on a standalone server, so each write must stay safe on its own (conditional updates, unique indexes). No emails or payment calls inside the callback; `notify({ session })` queues its email until the commit.
- Errors from `@/server/errors`: `NotFoundError` (404), `ForbiddenError` (403), `ConflictError` (409), `ValidationError(message?, { field: ["..."] })` (422), `PlanLimitError` (402), `DemoRestrictedError` (403). Field keys must match the form's field names so `applyActionError` can place them.
- `notify({ userId, type, title, body, link?, data?, isDemo?, email?, session? })`: `type` comes from `NOTIFICATION_TYPES`; `link` must be an internal path (anything else is dropped); `email: { subject, category }` also sends an email (MESSAGES, PROPOSALS and CONTRACTS follow the user's preferences; demo users are never emailed). Pass the entity's `isDemo`.

## 5. Server action

`src/server/actions/proposals.ts`

```ts
"use server";

import { revalidatePath } from "next/cache";
import { withdrawProposalSchema } from "@/lib/validation/proposals";
import { withdrawProposal } from "@/server/services/proposals/service";
import { createAction } from "./_lib/action";

export const withdrawProposalAction = createAction({
  name: "proposals.withdraw",
  schema: withdrawProposalSchema,
  roles: ["FREELANCER"],
  rateLimit: { limit: 30, windowSec: 3600 },
  successMessage: "Proposal withdrawn",
  handler: async (input, { actor }) => {
    const result = await withdrawProposal(actor, input);
    revalidatePath("/dashboard/applications");
    return result;
  },
});
```

- A `"use server"` file exports only actions. Names are `<domain>.<verb>` in snake_case (`proposals.withdraw`, `jobs.close`).
- Options: `roles`, `permission`, `requireVerifiedEmail`, `allowIncompleteOnboarding`, `membership` (see "Payment Shield"), `rateLimit` (per actor), `successMessage`. Rate-limit proposals, messages, invitations, reports and payment orders.
- The handler calls services, then `revalidatePath(...)` for the pages that changed; no data logic in the action. Signed-out callers, support views and wrong roles never reach the handler.
- Forms for signed-out visitors (contact) use `createPublicAction({ name, schema, rateLimit, handler: (input, { viewer, ip }) => ... })`. It skips every account check, so only the names in `PUBLIC_ACTIONS` may use it.

## 6. Client form

`src/components/proposals/withdraw-proposal-form.tsx`

```tsx
"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";
import { TextareaField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { FieldGroup } from "@/components/ui/field";
import { applyActionError } from "@/lib/forms";
import { withdrawProposalSchema } from "@/lib/validation/proposals";
import { withdrawProposalAction } from "@/server/actions/proposals";

type FormInput = z.input<typeof withdrawProposalSchema>;
type FormOutput = z.output<typeof withdrawProposalSchema>;

export function WithdrawProposalForm({ proposalId }: { proposalId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(withdrawProposalSchema),
    defaultValues: { proposalId, reason: "" },
  });

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await withdrawProposalAction(values);
      if (!result.ok) {
        toast.error(applyActionError(form, result.error).message);
        return;
      }
      toast.success(result.message ?? "Proposal withdrawn");
      router.refresh();
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <FieldGroup>
        <TextareaField
          control={form.control}
          name="reason"
          label="Reason"
          optional
          rows={3}
          maxLength={500}
          description="The client sees this in the notification."
        />
      </FieldGroup>
      <FormRootError control={form.control} />
      <SubmitButton variant="destructive" pending={pending} pendingLabel="Withdrawing">
        Withdraw proposal
      </SubmitButton>
    </form>
  );
}
```

- `useForm<z.input<S>, unknown, z.output<S>>({ resolver: zodResolver(S) })` with the same schema the action uses.
- On failure `applyActionError(form, result.error)` puts field errors on their fields (focusing the first) and everything else in `<FormRootError />`, and returns a message for the toast. `handleActionResult(result, { form, success })` from `@/components/forms/action-feedback` does both in one call.
- Field wrappers are in `@/components/forms/fields` (`TextField`, `TextareaField`, `SelectField`, `MoneyField`, `DateField`, `SwitchField`, `CheckboxField`, `RadioGroupField`); pickers in `picker-fields.tsx` and `skill-picker.tsx`; uploads in `file-upload.tsx`. `SubmitButton` shows the pending state and disables itself in a support view; elsewhere read `useViewer()` for `{ viewer, readOnly }`.
- Put destructive actions behind `ConfirmDialog` (`@/components/shared/confirm-dialog`).
- Schemas whose transforms must not run twice (`moneyRupees` turns rupees into paise; `wholeNumberInput`, `optionalYearSchema`): send the raw input, `form.getValues()`, to the action instead of the parsed values `handleSubmit` passes in. `createAction` parses the input again with the same schema, so parsed values would be converted twice (rupees to paise twice). The example above may pass `values` because its schema only trims text. The job, proposal, hire, milestone, withdrawal, profile and admin settings forms already send raw values.

## 7. Route handler

Only for the cases listed in §14 (Better Auth, uploads, files, the webhook, polling, cron, health, OG images, sitemap and robots). Everything else is a server action. In this example `listMessages` stands for F6's own service.

`src/app/api/conversations/[id]/messages/route.ts`

```ts
import { NextResponse, type NextRequest } from "next/server";
import { objectIdSchema } from "@/lib/validation/common";
import { routeErrorResponse } from "@/server/actions/_lib/route";
import { requireApiViewer } from "@/server/auth/viewer";
import { NotFoundError } from "@/server/errors";
import { listMessages } from "@/server/services/messaging/messages";

/** GET /api/conversations/[id]/messages?cursor=…: polled by the open conversation. */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/conversations/[id]/messages">): Promise<Response> {
  try {
    const viewer = await requireApiViewer(); // 401 signed out, 403 onboarding, 402 no membership
    const id = objectIdSchema.safeParse((await ctx.params).id);
    if (!id.success) throw new NotFoundError("Conversation not found.");
    const page = await listMessages(viewer, id.data, { cursor: request.nextUrl.searchParams.get("cursor") });
    return NextResponse.json(page, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return routeErrorResponse("messaging.list_failed", error);
  }
}
```

- GET: `requireApiViewer(opts)` throws 401, 403 or 402 and allows support views. Pass `{ membership: "exempt" }` only if `policy.ts` marks the route exempt.
- Mutating handlers: `assertSameOrigin(request)`, then `requireActor(...)`, then `assertRateLimit(key, { limit, windowSec })`. See `src/app/api/uploads/route.ts`.
- The webhook verifies its signature instead of a session; cron checks `Authorization: Bearer CRON_SECRET`.
- In `catch`, `return routeErrorResponse("<domain>.<event>", error)`: it answers `{ error: PublicError }` with the right status, logs 5xx errors and rethrows `redirect()`/`notFound()`. Send `Cache-Control: private, no-store` with personal data.

## 8. Integration test

`tests/integration/proposals/withdraw.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { ConflictError, DemoRestrictedError, NotFoundError } from "@/server/errors";
import { NotificationModel } from "@/server/models/notification";
import { ProposalModel } from "@/server/models/proposal";
import { withdrawProposal } from "@/server/services/proposals/service";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { createActor, createProposal } from "../../factories";

setupTestDatabase();

describe("withdrawProposal", () => {
  it("withdraws the freelancer's own proposal and notifies the client", async () => {
    const { user, actor } = await createActor({ role: "FREELANCER" });
    const proposal = await createProposal({ freelancer: user._id });

    await withdrawProposal(actor, { proposalId: proposal._id.toHexString(), reason: "Booked elsewhere" });

    const stored = await ProposalModel.findById(proposal._id).orFail().lean();
    expect(stored.status).toBe("WITHDRAWN");
    expect(stored.statusHistory.at(-1)?.by.toHexString()).toBe(actor.id);
    expect(await NotificationModel.countDocuments({ user: proposal.client, type: "PROPOSAL_WITHDRAWN" })).toBe(1);
  });

  it("answers 404 for someone else's proposal", async () => {
    const { actor } = await createActor({ role: "FREELANCER" });
    const proposal = await createProposal();
    const error = await catchError(withdrawProposal(actor, { proposalId: proposal._id.toHexString(), reason: null }));
    expect(error).toBeInstanceOf(NotFoundError);
  });

  it("refuses a proposal that is no longer open", async () => {
    const { user, actor } = await createActor({ role: "FREELANCER" });
    const proposal = await createProposal({ freelancer: user._id, status: "ACCEPTED" });
    const error = await catchError(withdrawProposal(actor, { proposalId: proposal._id.toHexString(), reason: null }));
    expect(error).toBeInstanceOf(ConflictError);
  });

  it("keeps real accounts away from demo proposals", async () => {
    const { user, actor } = await createActor({ role: "FREELANCER" });
    const proposal = await createProposal({ freelancer: user._id, isDemo: true });
    const error = await catchError(withdrawProposal(actor, { proposalId: proposal._id.toHexString(), reason: null }));
    expect(error).toBeInstanceOf(DemoRestrictedError);
  });
});
```

- Call `setupTestDatabase()` at the top level. It is the same function as `useTestDatabase`, which ESLint's hooks rule rejects at module level. Each file gets its own throwaway database, cleared after every test.
- Factories are in `tests/factories` (`createActor`, `createUser`, `createJob`, `createProposal`, `createContract`, `createSubscription`, and more). `createActor({ role, membership })` returns `{ user, actor }`.
- Membership in factories (§18):
  - `createUser`, `createClientUser`, `createFreelancerUser` and `createActor` give real CLIENT and FREELANCER accounts an ACTIVE paid membership: a TEST payment, 30 days.
  - Pass `membership` for another state: `"none"`, `"pending"` (with a checkout transaction), `"failed"`, `"expired"`, `"refunded"`, `"revoked"` or `"complimentary"`. Admins are always STAFF; demo accounts are always DEMO.
  - `createSubscription({ user, ...overrides })` replaces the subscription the factory made for that user. Never call `SubscriptionModel.create` for a factory user: only one real subscription per user is allowed.
  - Without a `user`, `createSubscription` and `createTransaction` create a non-member to own the record.
  - `createPasswordUser` in `tests/integration/auth/helpers.ts` also makes a member; pass `member: false` or `membership`.
- `catchError(promise)` returns the thrown error and fails the test when nothing is thrown.
- To test an action end to end, sign in for real with `createPasswordUser` and `signIn` from `tests/integration/auth/helpers.ts` (as in `action-wrapper.test.ts`). `tests/helpers/next.ts` has `expectRedirect`, `expectNotFound`, `setRequestHeaders` and `getRevalidatedPaths`.
- Cover at least: the happy path, wrong role, non-owner, validation, state conflict and the demo realm (§25).

## 9. Audit log entries

`src/server/services/admin/jobs.ts`

```ts
import "server-only";
import { recordAudit } from "@/server/audit";
import { can } from "@/server/auth/rbac";
import type { Actor } from "@/server/auth/viewer";
import { toObjectId } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError } from "@/server/errors";
import { JobModel } from "@/server/models/job";

/** Admin moderation: hides a job from every listing. The audit entry commits with the change. */
export async function removeJob(actor: Actor, jobId: string, reason: string): Promise<void> {
  if (!can(actor.role, "admin.jobs.moderate")) throw new ForbiddenError();
  await withTransaction(async (session) => {
    const job = await JobModel.findOneAndUpdate(
      { _id: toObjectId(jobId), "moderation.status": { $ne: "REMOVED" } },
      { $set: { moderation: { status: "REMOVED", reason, by: toObjectId(actor.id), at: new Date() } } },
      { returnDocument: "after", session },
    ).lean();
    if (!job) throw new ConflictError("This job was already removed or no longer exists.");
    await recordAudit({
      actor,
      action: "job.removed",
      targetType: "job",
      targetId: jobId,
      targetUserId: job.client.toHexString(),
      metadata: { reason },
      session,
    });
  });
}
```

- Every admin mutation records an entry. `action` is `<entity>.<past_tense>` (`job.removed`, `user.suspended`); `targetType` is the entity; `targetUserId` is the affected user. Record it in the same transaction (`session`). During a support view the entry is recorded against the admin automatically.
- `metadata` is redacted for secrets, but pass only what explains the change, never request bodies.
- `recordAuditBestEffort` is only for entries whose failure must not fail the operation.

## 10. Attaching uploaded files

`src/server/services/proposals/attachments.ts`

```ts
import "server-only";
import type { Actor } from "@/server/auth/viewer";
import { toObjectId } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError } from "@/server/errors";
import { ProposalModel } from "@/server/models/proposal";
import { attachFileContext, getOwnedFileRefs } from "@/server/storage";

/** Replaces a submitted proposal's attachments with files the freelancer uploaded through <FileUpload />. */
export async function replaceProposalAttachments(actor: Actor, proposalId: string, fileIds: string[]): Promise<void> {
  // Throws a ValidationError on "attachmentIds" if a file is not the actor's or has another purpose.
  const refs = await getOwnedFileRefs(actor, fileIds, { purposes: ["PROPOSAL_ATTACHMENT"], field: "attachmentIds" });
  await withTransaction(async (session) => {
    const updated = await ProposalModel.findOneAndUpdate(
      { _id: toObjectId(proposalId), freelancer: toObjectId(actor.id), status: "SUBMITTED" },
      { $set: { attachments: refs.map((ref) => ({ ...ref, file: toObjectId(ref.file) })) } },
      { session },
    );
    if (!updated) throw new ConflictError("Only submitted proposals can be changed.");
    // Lets the job's client open these PRIVATE files (§20).
    await attachFileContext(actor, refs.map((ref) => ref.file), { type: "PROPOSAL", id: proposalId }, session);
  });
}
```

- The browser uploads first (`<FileUpload purpose="PROPOSAL_ATTACHMENT" />` posts to `/api/uploads`) and sends the file ids with the form.
- `getOwnedFileRefs` rejects files that are not the actor's or were uploaded for another purpose, as a `ValidationError` on your form field. A stored `FileRef.file` is an ObjectId: convert the DTO's string with `toObjectId`.
- `attachFileContext` records the record the file belongs to (`JOB`, `PROPOSAL`, `CONVERSATION`, `CONTRACT`, `MILESTONE`, `DISPUTE`, `PORTFOLIO`, `PROFILE`). That is what lets the other party open a PRIVATE file through `/api/files/...`.

## 11. Typed links

`src/components/proposals/links-example.tsx` (an illustration, not a file to create)

```tsx
import Link from "next/link";
import type { Route } from "next";
import { redirect } from "next/navigation";
import { membershipHref, toRoute } from "@/components/layout/nav";

export function LinksExample({ slug, proposalId, from }: { slug: string; proposalId: string; from: string }) {
  const back = from as Route; // only for strings you KNOW are routes (e.g. validated by safeNextPath)
  return (
    <>
      <Link href="/dashboard/applications">My proposals</Link>
      <Link href={`/jobs/${slug}`}>View job</Link>
      <Link href={`/jobs/${slug}?tab=client`}>About the client</Link>
      <Link href={{ pathname: "/dashboard/applications", query: { highlight: proposalId } }}>Highlight</Link>
      <Link href={toRoute(`/dashboard/applications?status=SUBMITTED`)}>Submitted</Link>
      <Link href={membershipHref("/dashboard/applications")}>Become a member</Link>
      <Link href={back}>Back</Link>
    </>
  );
}

export function goToJob(slug: string): never {
  redirect(`/jobs/${slug}`);
}
```

- `<Link href>`, `redirect()` and `router.push()` are checked against real routes: a literal against its page, `/jobs/${slug}` against `/jobs/[slug]`. Query strings and `{ pathname, query }` objects are fine.
- `as Route` and `toRoute()` are only for computed strings that are known to be routes. Never cast to silence a dead link.
- A link to another agent's §24 page fails `tsc` until that page exists. Keep the typed link and name the missing route in your report.
- Member-only links shown to someone without membership go to `membershipHref(path)`. The shells' navigation already does this.

## 12. Done (§26)

```bash
pnpm typecheck 2>&1 | grep -E "^(src|tests)/.*(proposals|jobs|invitations)"   # next typegen + tsc; use your own paths
pnpm lint
pnpm vitest run tests/<your folders> tests/unit/access
```

Do not run `next build` or `next dev`. Report the files you created, the interfaces you implemented, your tests with pass counts, known gaps and requests for other owners.
