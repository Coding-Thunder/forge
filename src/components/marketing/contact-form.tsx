"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { CircleCheckIcon } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { SelectField, TextareaField, TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { ContactTopic } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import {
  CONTACT_MESSAGE_MIN,
  CONTACT_TOPIC_OPTIONS,
  contactMessageSchema,
  type ContactMessageInput,
  type ContactMessageValues,
} from "@/lib/validation/contact";
import { sendContactMessageAction } from "@/server/actions/contact";

export interface ContactFormProps {
  /** Prefilled for signed-in visitors (they can change them). */
  defaultName?: string;
  defaultEmail?: string;
  /** Preselected topic (`/contact?topic=billing`). */
  defaultTopic?: ContactTopic;
}

const TOPIC_OPTIONS = [...CONTACT_TOPIC_OPTIONS];

/** The public contact form: validated in the browser and again by the `contact.send` action. */
export function ContactForm({ defaultName = "", defaultEmail = "", defaultTopic = "GENERAL" }: ContactFormProps) {
  const [isPending, startTransition] = useTransition();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const confirmationRef = useRef<HTMLDivElement>(null);
  const form = useForm<ContactMessageInput, unknown, ContactMessageValues>({
    resolver: zodResolver(contactMessageSchema),
    defaultValues: { name: defaultName, email: defaultEmail, topic: defaultTopic, message: "" },
  });

  useEffect(() => {
    if (sentTo) confirmationRef.current?.focus();
  }, [sentTo]);

  const onValid = (values: ContactMessageValues) =>
    startTransition(async () => {
      const result = await sendContactMessageAction(values);
      if (handleActionResult(result, { form, success: false })) {
        form.reset({ name: values.name, email: values.email, topic: values.topic, message: "" });
        setSentTo(values.email);
      }
    });

  if (sentTo) {
    return (
      <div ref={confirmationRef} tabIndex={-1} className="space-y-4 outline-none">
        <Alert variant="success" role="status">
          <CircleCheckIcon aria-hidden />
          <AlertTitle>Message sent</AlertTitle>
          <AlertDescription>
            Thank you for writing to FORGE. We reply by email to {sentTo}.
          </AlertDescription>
        </Alert>
        <Button type="button" variant="outline" onClick={() => setSentTo(null)}>
          Send another message
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField control={form.control} name="name" label="Name" autoComplete="name" maxLength={LIMITS.contact.nameMax} />
        <TextField control={form.control} name="email" type="email" label="Email" autoComplete="email" inputMode="email" />
      </div>
      <SelectField control={form.control} name="topic" label="Topic" options={TOPIC_OPTIONS} placeholder="Choose a topic" />
      <TextareaField
        control={form.control}
        name="message"
        label="Message"
        rows={7}
        maxLength={LIMITS.contact.messageMax}
        minLength={CONTACT_MESSAGE_MIN}
        description="If your question is about an account, include the email address it uses. Never send passwords or card details."
      />
      <FormRootError control={form.control} />
      <SubmitButton pending={isPending} pendingLabel="Sending message">
        Send message
      </SubmitButton>
    </form>
  );
}
