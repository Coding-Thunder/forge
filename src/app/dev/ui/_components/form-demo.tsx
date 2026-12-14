"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { FileUpload, type UploadedFile } from "@/components/forms/file-upload";
import {
  CheckboxField,
  DateField,
  MoneyField,
  RadioGroupField,
  SelectField,
  SwitchField,
  TextareaField,
  TextField,
} from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { ComboboxField, MultiSelectField } from "@/components/forms/picker-fields";
import { SkillPickerField } from "@/components/forms/skill-picker";
import { SubmitButton } from "@/components/forms/submit-button";
import { applyActionError } from "@/lib/forms";
import { formatMoney, moneyRupees } from "@/lib/money";
import { SAMPLE_CITIES, SAMPLE_SKILLS } from "./samples";

const schema = z.object({
  title: z.string().trim().min(10, "Use at least 10 characters.").max(120, "Use at most 120 characters."),
  description: z.string().trim().min(50, "Describe the work in at least 50 characters.").max(2000, "Use at most 2,000 characters."),
  category: z.string().min(1, "Choose a category."),
  skills: z.array(z.string()).min(1, "Add at least one skill.").max(5, "Choose at most 5 skills."),
  languages: z.array(z.string()).max(3, "Choose at most 3 languages."),
  city: z.string(),
  budget: moneyRupees({ min: 500 }),
  deadline: z.string(),
  visibility: z.enum(["PUBLIC", "INVITE_ONLY"]),
  emailUpdates: z.boolean(),
  acceptTerms: z.boolean().refine((value) => value, "Accept the terms to continue."),
});

type FormInput = z.input<typeof schema>;
type FormOutput = z.output<typeof schema>;

const DEFAULTS: FormInput = {
  title: "",
  description: "",
  category: "",
  skills: [],
  languages: [],
  city: "",
  budget: "",
  deadline: "",
  visibility: "PUBLIC",
  emailUpdates: true,
  acceptTerms: false,
};

/** Every form field wrapper wired to React Hook Form + Zod, with a simulated server error. */
export function FormDemo() {
  const form = useForm<FormInput, unknown, FormOutput>({ resolver: zodResolver(schema), defaultValues: DEFAULTS });
  const [files, setFiles] = useState<UploadedFile[]>([]);

  const onValid = (values: FormOutput) => {
    toast.success("The form is valid", {
      description: `Budget ${formatMoney(values.budget)} is sent to the server as ${values.budget.toLocaleString("en-IN")} paise.`,
    });
  };

  const showServerError = () => {
    const applied = applyActionError(form, {
      code: "VALIDATION",
      message: "Please check the highlighted fields.",
      fieldErrors: {
        title: ["A job with this title is already open on your account."],
        startsOn: ["Start date must be within the next 90 days."],
      },
    });
    toast.error(applied.message);
  };

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-6">
      <FieldGroup className="grid gap-5 md:grid-cols-2">
        <TextField control={form.control} name="title" label="Job title" placeholder="Checkout redesign for a D2C store" maxLength={120} showCount className="md:col-span-2" />
        <TextareaField
          control={form.control}
          name="description"
          label="Description"
          description="What needs doing, what is already in place, and what a good result looks like."
          maxLength={2000}
          minLength={50}
          className="md:col-span-2"
        />
        <SelectField
          control={form.control}
          name="category"
          label="Category"
          options={[
            { value: "web", label: "Web development" },
            { value: "design", label: "Design" },
            { value: "writing", label: "Writing and translation" },
            { value: "mobile", label: "Mobile apps" },
          ]}
          placeholder="Choose a category"
        />
        <ComboboxField control={form.control} name="city" label="City" optional options={[...SAMPLE_CITIES]} placeholder="Any city" searchPlaceholder="Search cities" />
        <SkillPickerField control={form.control} name="skills" label="Skills" description="Freelancers with these skills see the job first." options={[...SAMPLE_SKILLS]} max={5} className="md:col-span-2" />
        <MultiSelectField
          control={form.control}
          name="languages"
          label="Working languages"
          optional
          max={3}
          options={[
            { value: "en", label: "English" },
            { value: "hi", label: "Hindi" },
            { value: "ta", label: "Tamil" },
            { value: "te", label: "Telugu" },
            { value: "bn", label: "Bengali" },
            { value: "mr", label: "Marathi" },
          ]}
          placeholder="Choose languages"
        />
        <MoneyField control={form.control} name="budget" label="Budget" description="Fixed price in rupees. Minimum ₹500." />
        <DateField control={form.control} name="deadline" label="Deadline" optional />
        <RadioGroupField
          control={form.control}
          name="visibility"
          label="Who can see this job"
          variant="cards"
          orientation="horizontal"
          options={[
            { value: "PUBLIC", label: "Public", description: "Listed in search; any freelancer can send a proposal." },
            { value: "INVITE_ONLY", label: "Invite only", description: "Only freelancers you invite can see and apply." },
          ]}
          className="md:col-span-2"
        />
        <SwitchField
          control={form.control}
          name="emailUpdates"
          label="Email me about new proposals"
          description="At most one summary email a day."
          className="md:col-span-2"
        />
        <div className="space-y-1.5 md:col-span-2">
          <p className="type-label">Attachments</p>
          <p className="type-caption text-muted-foreground">Uploads go to /api/uploads; when you are not signed in the server refuses them and the error is shown here.</p>
          <FileUpload
            purpose="JOB_ATTACHMENT"
            maxFiles={3}
            value={files}
            onUploaded={(file) => setFiles((current) => [...current, file])}
            onRemove={(file) => setFiles((current) => current.filter((entry) => entry !== file))}
          />
        </div>
        <CheckboxField control={form.control} name="acceptTerms" label="I accept the terms of service" className="md:col-span-2" />
      </FieldGroup>
      <FormRootError control={form.control} />
      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        <SubmitButton pending={form.formState.isSubmitting}>Validate form</SubmitButton>
        <Button type="button" variant="outline" onClick={showServerError}>
          Show a server error
        </Button>
        <Button type="button" variant="ghost" onClick={() => form.reset(DEFAULTS)}>
          Reset
        </Button>
      </div>
    </form>
  );
}
