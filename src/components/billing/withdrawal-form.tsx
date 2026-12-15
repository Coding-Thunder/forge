"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { MoneyField, RadioGroupField, TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { FieldGroup } from "@/components/ui/field";
import { WITHDRAWAL_METHOD_LABELS, WITHDRAWAL_METHODS } from "@/lib/domain/enums";
import { formatMoney } from "@/lib/money";
import {
  withdrawalRequestSchema,
  type WithdrawalRequestFormInput,
  type WithdrawalRequestFormValues,
} from "@/lib/validation/payments";
import { requestWithdrawalAction } from "@/server/actions/withdrawals";

const EMPTY: WithdrawalRequestFormInput = {
  amount: "",
  method: "UPI",
  upiId: "",
  accountName: "",
  accountNumber: "",
  ifsc: "",
};

const METHOD_DESCRIPTIONS: Record<(typeof WITHDRAWAL_METHODS)[number], string> = {
  UPI: "To a UPI ID such as name@okaxis",
  BANK_TRANSFER: "To an Indian bank account (NEFT or IMPS)",
};

export interface WithdrawalFormProps {
  /** Paise available to withdraw. */
  available: number;
}

/**
 * Request a payout of money collected through FORGE. Payout details are
 * encrypted on the server and shown masked; only a Super Admin can open them
 * in full to send the payout (audited). FORGE reviews each request and pays
 * it out manually.
 */
export function WithdrawalForm({ available }: WithdrawalFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const form = useForm<WithdrawalRequestFormInput, unknown, WithdrawalRequestFormValues>({
    resolver: zodResolver(withdrawalRequestSchema),
    defaultValues: EMPTY,
  });
  const method = useWatch({ control: form.control, name: "method" });

  const onValid = () =>
    startTransition(async () => {
      // The raw form values (rupee text) go to the action, which parses them with the same schema.
      const result = await requestWithdrawalAction(form.getValues());
      if (handleActionResult(result, { form })) {
        form.reset(EMPTY);
        router.refresh();
      }
    });

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="flex flex-col gap-5">
      <FieldGroup className="gap-5">
        <MoneyField
          control={form.control}
          name="amount"
          label="Amount"
          description={`Up to ${formatMoney(available)} is available.`}
        />
        <RadioGroupField
          control={form.control}
          name="method"
          label="Pay me by"
          variant="cards"
          orientation="horizontal"
          options={WITHDRAWAL_METHODS.map((value) => ({
            value,
            label: WITHDRAWAL_METHOD_LABELS[value],
            description: METHOD_DESCRIPTIONS[value],
          }))}
        />
        {method === "UPI" ? (
          <TextField
            control={form.control}
            name="upiId"
            label="UPI ID"
            placeholder="name@okaxis"
            autoComplete="off"
            inputMode="email"
            maxLength={320}
          />
        ) : (
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField
              control={form.control}
              name="accountName"
              label="Account holder name"
              autoComplete="name"
              maxLength={120}
              className="sm:col-span-2"
            />
            <TextField
              control={form.control}
              name="accountNumber"
              label="Account number"
              autoComplete="off"
              inputMode="numeric"
              maxLength={24}
            />
            <TextField control={form.control} name="ifsc" label="IFSC" placeholder="HDFC0001234" autoComplete="off" maxLength={11} />
          </div>
        )}
      </FieldGroup>
      <p className="type-caption text-muted-foreground">
        Your payout details are stored encrypted and shown in masked form. Only a FORGE Super Admin can open the full details to send
        the payout, and each view is recorded. FORGE reviews each request and sends the payout manually; you get a notification when it
        is paid or if it is rejected.
      </p>
      <FormRootError control={form.control} />
      <div className="flex justify-end">
        <SubmitButton pending={isPending} pendingLabel="Requesting withdrawal" disabled={available <= 0}>
          Request withdrawal
        </SubmitButton>
      </div>
    </form>
  );
}
