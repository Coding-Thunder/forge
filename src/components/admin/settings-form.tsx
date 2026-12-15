"use client";

import { useTransition } from "react";
import type * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { MoneyField, RadioGroupField, SwitchField, TextField, TextareaField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { Section } from "@/components/shared/section";
import { PAYMENT_MODES, PAYMENT_MODE_LABELS } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import type { PlatformSettingsValues } from "@/lib/domain/platform-settings";
import { rupeesInputFromMinor } from "@/lib/forms";
import {
  adminSettingsFormSchema,
  type AdminSettingsFormInput,
  type AdminSettingsFormValues,
} from "@/lib/validation/admin";
import { updatePlatformSettingsAction } from "@/server/actions/admin/settings";

/**
 * /admin/settings form (F8). Super admins edit; admins see the same values
 * read-only. The version loaded with the page is sent back so a save never
 * overwrites someone else's newer change.
 */

/**
 * The details the "Website verification readiness" checklist counts as
 * required (§28): not marked optional, although the form saves them empty.
 */
const VERIFICATION_FIELD = "Needed for Razorpay website verification. Leave empty to hide it.";

function defaultsFrom(settings: PlatformSettingsValues, version: number): AdminSettingsFormInput {
  return {
    expectedVersion: version,
    pricing: {
      monthly: rupeesInputFromMinor(settings.pricing.monthly),
      introMonthly: rupeesInputFromMinor(settings.pricing.introMonthly),
      introPeriods: String(settings.pricing.introPeriods),
      annual: rupeesInputFromMinor(settings.pricing.annual),
    },
    plans: {
      member: {
        freelancerProposalsPerMonth: String(settings.plans.member.freelancerProposalsPerMonth),
        clientOpenJobs: String(settings.plans.member.clientOpenJobs),
      },
    },
    features: { ...settings.features },
    billing: {
      sellerName: settings.billing.sellerName,
      sellerAddress: settings.billing.sellerAddress ?? "",
      gstin: settings.billing.gstin ?? "",
      taxRatePercent: String(settings.billing.taxRatePercent),
      pricesIncludeTax: settings.billing.pricesIncludeTax,
    },
    support: { email: settings.support.email ?? "", phone: settings.support.phone ?? "" },
    legal: { reviewed: settings.legal.reviewed },
  };
}

function Group({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <Section variant="card" title={title} description={description}>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </Section>
  );
}

export function SettingsForm({
  settings,
  version,
  canEdit,
}: {
  settings: PlatformSettingsValues;
  version: number;
  canEdit: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const form = useForm<AdminSettingsFormInput, unknown, AdminSettingsFormValues>({
    resolver: zodResolver(adminSettingsFormSchema),
    defaultValues: defaultsFrom(settings, version),
    disabled: !canEdit,
  });

  // The raw form values go to the server (rupee text, not paise): the action parses them with the same schema.
  const onValid = () =>
    startTransition(async () => {
      const raw = form.getValues();
      const result = await updatePlatformSettingsAction(raw);
      if (handleActionResult(result, { form })) {
        form.reset({ ...raw, expectedVersion: result.data.version });
      }
    });

  const control = form.control;
  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-6">
      <Group title="Membership prices" description="What members pay. Prices include tax when the billing setting says so.">
        <MoneyField control={control} name="pricing.monthly" label="Monthly price" per="month" />
        <MoneyField control={control} name="pricing.annual" label="Annual price" per="year" />
        <MoneyField
          control={control}
          name="pricing.introMonthly"
          label="Introductory monthly price"
          per="month"
          description="Charged for the first monthly payments, up to the number below."
        />
        <TextField
          control={control}
          name="pricing.introPeriods"
          label="Introductory payments"
          type="number"
          inputMode="numeric"
          description="How many monthly payments get the introductory price (0 to 24)."
        />
      </Group>

      <Group title="Member limits" description="Every member gets the same limits.">
        <TextField
          control={control}
          name="plans.member.freelancerProposalsPerMonth"
          label="Proposals per month (freelancers)"
          type="number"
          inputMode="numeric"
          description="Counted per calendar month, India time."
        />
        <TextField
          control={control}
          name="plans.member.clientOpenJobs"
          label="Open jobs at once (clients)"
          type="number"
          inputMode="numeric"
        />
      </Group>

      <Section variant="card" title="Features" description="Switches that change how FORGE behaves for everyone.">
        <div className="space-y-3">
          <SwitchField
            control={control}
            name="features.registrationsOpen"
            label="New sign-ups open"
            description="When off, the sign-up page explains that registrations are paused."
          />
          <SwitchField
            control={control}
            name="features.demoMode"
            label="Show demo data"
            description="Sample listings and profiles appear across the marketplace with their “Sample” labels, and every page shows the sample notice. Turning it off hides every sample at once. Nothing shows while the database holds no sample data."
          />
          <SwitchField
            control={control}
            name="features.showcaseLogins"
            label="Showcase sign-ins"
            description="Lets visitors open the two labelled sample accounts from the sign-in page. Turning it off signs everyone using them out at once."
          />
          <SwitchField
            control={control}
            name="features.withdrawalsEnabled"
            label="Withdrawal requests"
            description="Freelancers can ask for payouts of milestone payments collected through FORGE. An admin settles each one by hand."
          />
          <RadioGroupField
            control={control}
            name="features.milestonePaymentsMode"
            label="Milestone payments"
            options={PAYMENT_MODES.map((mode) => ({ value: mode, label: PAYMENT_MODE_LABELS[mode] }))}
          />
        </div>
      </Section>

      <Group
        title="Billing details"
        description="Printed on invoices and shown on the contact, about and policy pages and in the site footer. The name and address also go in the home page’s structured data."
      >
        <TextField control={control} name="billing.sellerName" label="Legal business name" maxLength={LIMITS.settings.sellerNameMax} />
        <TextField control={control} name="billing.gstin" label="GSTIN" optional maxLength={15} />
        <TextareaField
          control={control}
          name="billing.sellerAddress"
          label="Registered address"
          description={VERIFICATION_FIELD}
          rows={3}
          maxLength={LIMITS.settings.sellerAddressMax}
          className="sm:col-span-2"
        />
        <TextField
          control={control}
          name="billing.taxRatePercent"
          label="Tax rate (%)"
          inputMode="decimal"
          description="0 when no tax is charged."
        />
        <SwitchField control={control} name="billing.pricesIncludeTax" label="Prices include tax" />
      </Group>

      <Group
        title="Support contact"
        description="Shown on the contact, about and policy pages, in the site footer and in the home page’s structured data. Contact-form copies go to the server’s SUPPORT_EMAIL when it is set, otherwise to this address. Other emails use only SUPPORT_EMAIL for replies."
      >
        <TextField control={control} name="support.email" label="Support email" type="email" description={VERIFICATION_FIELD} />
        <TextField control={control} name="support.phone" label="Support phone" type="tel" description={VERIFICATION_FIELD} />
      </Group>

      <Section variant="card" title="Legal pages" description="The terms, privacy policy, refund policy and shipping policy.">
        <SwitchField
          control={control}
          name="legal.reviewed"
          label="Legal pages reviewed"
          description="Switch on once your adviser has reviewed these pages. While off, each one shows a draft notice."
        />
      </Section>

      {canEdit ? (
        <div className="flex flex-wrap items-center gap-3">
          <FormRootError control={control} className="w-full" />
          <SubmitButton pending={isPending} pendingLabel="Saving settings">
            Save settings
          </SubmitButton>
          <p className="type-caption text-muted-foreground">Every change is recorded in the audit log.</p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Only a super admin can change platform settings.</p>
      )}
    </form>
  );
}
