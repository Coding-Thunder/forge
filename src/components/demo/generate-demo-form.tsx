"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { formatNumber } from "@/lib/format";
import { generateDemoDataAction } from "@/server/actions/demo";
import { DEMO_GENERATE_LIMITS, demoGenerateSchema, type DemoGenerateInput, type DemoGenerateValues } from "@/lib/validation/demo";

const DEFAULTS: DemoGenerateInput = { jobs: "50", freelancers: "10", clients: "5" };

/** Adds a batch of new demo clients, freelancers and jobs (with proposals) on top of the existing demo data. */
export function GenerateDemoForm({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const form = useForm<DemoGenerateInput, unknown, DemoGenerateValues>({
    resolver: zodResolver(demoGenerateSchema),
    defaultValues: DEFAULTS,
    disabled,
  });

  const onValid = () =>
    startTransition(async () => {
      const result = await generateDemoDataAction(form.getValues());
      if (handleActionResult(result, { form })) {
        form.reset(DEFAULTS);
        router.refresh();
      }
    });

  const control = form.control;
  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField
          control={control}
          name="jobs"
          label="Jobs"
          type="number"
          inputMode="numeric"
          description={`Up to ${formatNumber(DEMO_GENERATE_LIMITS.jobs)}. Posted by new and existing demo clients.`}
        />
        <TextField
          control={control}
          name="freelancers"
          label="Freelancers"
          type="number"
          inputMode="numeric"
          description={`Up to ${formatNumber(DEMO_GENERATE_LIMITS.freelancers)}, with profiles and portfolios.`}
        />
        <TextField
          control={control}
          name="clients"
          label="Clients"
          type="number"
          inputMode="numeric"
          description={`Up to ${formatNumber(DEMO_GENERATE_LIMITS.clients)}, with company profiles.`}
        />
      </div>
      <FormRootError control={control} />
      <SubmitButton pending={isPending} pendingLabel="Starting" disabled={disabled}>
        Generate batch
      </SubmitButton>
    </form>
  );
}
