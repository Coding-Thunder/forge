import { describe, expect, it } from "vitest";
import { createFormControl } from "react-hook-form";
import { SERVER_ERROR_KEY, applyActionError, rupeesInputFromMinor } from "@/lib/forms";
import { CLIENT_UPLOAD_RULES, checkUploadFile } from "@/components/forms/upload-rules";
import { UPLOAD_PURPOSES } from "@/lib/domain/enums";
import { UPLOAD_RULES, allowedExtensions } from "@/server/storage/rules";
import type { PublicError } from "@/server/errors";

interface JobForm {
  title: string;
  description: string;
  budget: { min: string; max: string };
  milestones: { title: string; amount: string }[];
}

function makeForm() {
  return createFormControl<JobForm>({
    defaultValues: {
      title: "",
      description: "",
      budget: { min: "", max: "" },
      milestones: [{ title: "Design", amount: "5000" }],
    },
  });
}

function validationError(fieldErrors: Record<string, string[]>, message = "Please check the highlighted fields."): PublicError {
  return { code: "VALIDATION", message, fieldErrors };
}

describe("applyActionError", () => {
  it("sets the first message of each known field and returns the toast message", () => {
    const form = makeForm();
    const result = applyActionError(
      form,
      validationError({
        title: ["Title must be at least 10 characters.", "Title is required."],
        description: ["Description must be at least 50 characters."],
      }),
    );

    expect(result.fields).toEqual(["title", "description"]);
    expect(result.unmatched).toEqual([]);
    expect(result.message).toBe("Please check the highlighted fields.");
    expect(form.getFieldState("title").error).toMatchObject({ type: "server", message: "Title must be at least 10 characters." });
    expect(form.getFieldState("description").error?.message).toBe("Description must be at least 50 characters.");
    expect(form.getFieldState(SERVER_ERROR_KEY as "title").error).toBeUndefined();
  });

  it("maps nested and array paths", () => {
    const form = makeForm();
    const result = applyActionError(
      form,
      validationError({
        "budget.max": ["Maximum must be at least the minimum."],
        "milestones.0.amount": ["Enter an amount in rupees, with at most two decimal places."],
      }),
    );

    expect(result.fields).toEqual(["budget.max", "milestones.0.amount"]);
    expect(form.getFieldState("budget.max").error?.message).toBe("Maximum must be at least the minimum.");
    expect(form.getFieldState("milestones.0.amount").error?.message).toBe(
      "Enter an amount in rupees, with at most two decimal places.",
    );
  });

  it("puts messages for unknown fields on the form-level error", () => {
    const form = makeForm();
    const result = applyActionError(
      form,
      validationError({
        title: ["Title is too short."],
        "": ["End date must be after the start date."],
        startsAt: ["Start date is in the past."],
      }),
    );

    expect(result.fields).toEqual(["title"]);
    expect(result.unmatched).toEqual(["End date must be after the start date.", "Start date is in the past."]);
    expect(form.getFieldState(SERVER_ERROR_KEY as "title").error?.message).toBe(
      "End date must be after the start date. Start date is in the past.",
    );
    expect(result.message).toBe("Please check the highlighted fields.");
  });

  it("uses the specific messages as the toast when no field matched", () => {
    const form = makeForm();
    const result = applyActionError(form, validationError({ deadline: ["Choose a date within the next year."] }));
    expect(result.fields).toEqual([]);
    expect(result.message).toBe("Choose a date within the next year.");
  });

  it("stores errors without field errors as the form-level error", () => {
    const form = makeForm();
    const result = applyActionError(form, {
      code: "CONFLICT",
      message: "This job is no longer open. Refresh and try again.",
    });

    expect(result).toEqual({ fields: [], unmatched: [], message: "This job is no longer open. Refresh and try again." });
    const rootError = form.getFieldState(SERVER_ERROR_KEY as "title").error;
    expect(rootError).toMatchObject({ type: "CONFLICT", message: "This job is no longer open. Refresh and try again." });
  });

  it("skips empty message lists and blank messages", () => {
    const form = makeForm();
    const result = applyActionError(form, validationError({ title: [], description: ["  ", "Add a description."] }));
    expect(result.fields).toEqual(["description"]);
    expect(form.getFieldState("title").error).toBeUndefined();
    expect(form.getFieldState("description").error?.message).toBe("Add a description.");
  });

  it("does not treat inherited object keys as form fields", () => {
    const form = makeForm();
    const result = applyActionError(form, validationError({ "title.length": ["Too long."], constructor: ["Bad."] }));
    expect(result.fields).toEqual([]);
    expect(result.unmatched).toEqual(["Too long.", "Bad."]);
  });
});

describe("rupeesInputFromMinor", () => {
  it("formats paise as editable rupee text", () => {
    expect(rupeesInputFromMinor(9900)).toBe("99");
    expect(rupeesInputFromMinor(125050)).toBe("1250.50");
    expect(rupeesInputFromMinor(5)).toBe("0.05");
    expect(rupeesInputFromMinor(0)).toBe("0");
    expect(rupeesInputFromMinor(null)).toBe("");
    expect(rupeesInputFromMinor(undefined)).toBe("");
  });
});

describe("client upload rules", () => {
  it("mirror the server's size, type and extension rules for every purpose", () => {
    for (const purpose of UPLOAD_PURPOSES) {
      const client = CLIENT_UPLOAD_RULES[purpose];
      const server = UPLOAD_RULES[purpose];
      expect(client.maxBytes, purpose).toBe(server.maxBytes);
      expect([...client.mime].sort(), purpose).toEqual([...server.mime].sort());
      const clientExtensions = client.extensions.map((extension) => extension.replace(/^\./, ""));
      expect([...clientExtensions].sort(), purpose).toEqual(allowedExtensions(server).sort());
    }
  });

  it("explains why a file is refused before it is uploaded", () => {
    expect(checkUploadFile({ name: "Portrait.PNG", size: 1024 }, "AVATAR")).toBeNull();
    expect(checkUploadFile({ name: "notes.exe", size: 1024 }, "JOB_ATTACHMENT")).toMatch(/not a supported file type/);
    expect(checkUploadFile({ name: "empty.pdf", size: 0 }, "JOB_ATTACHMENT")).toBe("empty.pdf is empty.");
    expect(checkUploadFile({ name: "large.jpg", size: 3 * 1024 * 1024 }, "AVATAR")).toBe("large.jpg is 3.0 MB. The limit is 2.0 MB.");
  });
});
