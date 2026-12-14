"use client";

import { useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { PaperclipIcon, SendHorizontalIcon } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { FileUpload, type UploadedFile } from "@/components/forms/file-upload";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  MESSAGE_ATTACHMENTS_MAX,
  MESSAGE_BODY_MAX,
  sendMessageSchema,
  type SendMessageFormValues,
  type SendMessageInput,
} from "@/lib/validation/messages";
import { sendMessageAction } from "@/server/actions/messages";
import type { MessageDTO } from "@/server/services/messaging/types";
import type { ThreadMessage } from "./thread-layout";

export interface MessageComposerProps {
  conversationId: string;
  viewerId: string;
  recipientName: string;
  /** False for demo accounts, which cannot upload files. */
  canAttach: boolean;
  /** The optimistic copy, shown at once with "Sending". */
  onPending: (message: ThreadMessage) => void;
  /** The stored message replaces the optimistic copy. */
  onConfirmed: (pendingId: string, stored: MessageDTO) => void;
  /** Sending failed: the optimistic copy is removed and the draft comes back. */
  onFailed: (pendingId: string) => void;
}

const COUNTER_FROM = Math.floor(MESSAGE_BODY_MAX * 0.9);

/**
 * Message box: Enter sends, Shift+Enter adds a line. Attachments upload
 * first (purpose MESSAGE_ATTACHMENT) and are sent by id; the server checks
 * that they belong to the sender. Sending is optimistic and rolls back on
 * failure, putting the text and files back in the box.
 */
export function MessageComposer({ conversationId, viewerId, recipientName, canAttach, onPending, onConfirmed, onFailed }: MessageComposerProps) {
  const fieldId = useId();
  const [attachments, setAttachments] = useState<UploadedFile[]>([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const empty: SendMessageFormValues = { conversationId, body: "", attachmentIds: [] };
  const form = useForm<SendMessageFormValues, unknown, SendMessageInput>({
    resolver: zodResolver(sendMessageSchema),
    defaultValues: empty,
  });
  const body = useWatch({ control: form.control, name: "body" }) ?? "";
  const errors = form.formState.errors;
  const errorMessage = errors.body?.message ?? errors.attachmentIds?.message ?? errors.root?.message ?? null;
  const hasContent = body.trim().length > 0 || attachments.length > 0;

  function addAttachment(file: UploadedFile) {
    setAttachments((current) => (current.some((entry) => entry.file === file.file) ? current : [...current, file]));
    form.clearErrors(["body", "attachmentIds"]);
  }

  function removeAttachment(file: UploadedFile) {
    setAttachments((current) => current.filter((entry) => entry.file !== file.file));
  }

  const submit = form.handleSubmit((values) => {
    const pendingId = `pending-${crypto.randomUUID()}`;
    const sent = attachments.filter((file) => values.attachmentIds.includes(file.file));
    onPending({
      id: pendingId,
      conversationId,
      kind: "USER",
      senderId: viewerId,
      body: values.body,
      attachments: sent,
      createdAt: new Date().toISOString(),
      removed: false,
      status: "sending",
    });
    form.reset(empty);
    setAttachments([]);
    setAttachOpen(false);

    void sendMessageAction(values).then((result) => {
      if (result.ok) {
        onConfirmed(pendingId, result.data);
        return;
      }
      onFailed(pendingId);
      // Put the draft back, unless something new was written meanwhile.
      if (!form.getValues("body")) form.setValue("body", values.body, { shouldDirty: true });
      if (sent.length > 0) {
        setAttachments((current) => (current.length === 0 ? sent : current));
        setAttachOpen(true);
      }
      form.setValue("attachmentIds", sent.map((file) => file.file));
      handleActionResult(result, { form });
    });
  });

  /** Sends what is in the box: the text and every finished upload. */
  function send() {
    if (!hasContent) return;
    form.setValue(
      "attachmentIds",
      attachments.map((file) => file.file),
    );
    void submit();
  }

  return (
    <form
      className="space-y-2 border-t bg-card px-3 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
      aria-label={`Message ${recipientName}`}
    >
      {attachOpen && canAttach ? (
        <FileUpload
          purpose="MESSAGE_ATTACHMENT"
          value={attachments}
          maxFiles={MESSAGE_ATTACHMENTS_MAX}
          onUploaded={addAttachment}
          onRemove={removeAttachment}
        />
      ) : null}
      {!attachOpen && attachments.length > 0 ? (
        <p className="type-caption text-muted-foreground">
          {attachments.length === 1 ? `1 file attached: ${attachments[0]?.name ?? ""}` : `${attachments.length} files attached`}
        </p>
      ) : null}

      <div className="flex items-end gap-2">
        {canAttach ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-lg"
            aria-label={attachOpen ? "Hide attachments" : "Attach files"}
            aria-expanded={attachOpen}
            onClick={() => setAttachOpen((open) => !open)}
            className={cn(attachments.length > 0 && "text-primary-strong")}
          >
            <PaperclipIcon aria-hidden />
          </Button>
        ) : null}
        <label htmlFor={fieldId} className="sr-only">
          Message {recipientName}
        </label>
        <Textarea
          id={fieldId}
          rows={1}
          maxLength={MESSAGE_BODY_MAX}
          placeholder={`Message ${recipientName}`}
          aria-invalid={errorMessage ? true : undefined}
          aria-describedby={errorMessage ? `${fieldId}-error` : `${fieldId}-hint`}
          className="max-h-40 min-h-10 flex-1 resize-none"
          {...form.register("body", {
            onChange: () => {
              if (errors.body) form.clearErrors("body");
            },
          })}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            send();
          }}
        />
        <Button type="submit" size="lg" disabled={!hasContent} aria-label="Send message">
          <SendHorizontalIcon data-icon="inline-start" aria-hidden />
          <span className="max-sm:sr-only">Send</span>
        </Button>
      </div>

      <div className="flex min-h-4 items-center justify-between gap-3">
        {errorMessage ? (
          <p id={`${fieldId}-error`} role="alert" className="type-caption text-destructive">
            {errorMessage}
          </p>
        ) : (
          <p id={`${fieldId}-hint`} className="type-caption text-muted-foreground pointer-coarse:sr-only">
            Enter to send, Shift+Enter for a new line
          </p>
        )}
        {body.length >= COUNTER_FROM ? (
          <p className="shrink-0 type-caption tabular-nums text-muted-foreground" aria-live="polite">
            {formatNumber(body.length)} / {formatNumber(MESSAGE_BODY_MAX)}
          </p>
        ) : null}
      </div>
    </form>
  );
}
