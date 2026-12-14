// What: Razorpay-shaped API errors for the simulator ({ error: { code, description, source, step, reason, metadata, field? } }).
// Inputs: an HTTP status, a description and optional Razorpay error details.
// Outputs: RazorpayApiError (thrown by the simulator's handlers) and its JSON body.

export interface RazorpayErrorBody {
  error: {
    code: string;
    description: string;
    source: string;
    step: string;
    reason: string;
    metadata: Record<string, unknown>;
    field?: string;
  };
}

export interface RazorpayErrorDetails {
  code?: string;
  field?: string;
  source?: string;
  step?: string;
  reason?: string;
  metadata?: Record<string, unknown>;
}

export class RazorpayApiError extends Error {
  readonly status: number;
  readonly details: RazorpayErrorDetails;

  constructor(status: number, description: string, details: RazorpayErrorDetails = {}) {
    super(description);
    this.name = "RazorpayApiError";
    this.status = status;
    this.details = details;
  }

  toBody(): RazorpayErrorBody {
    return {
      error: {
        code: this.details.code ?? "BAD_REQUEST_ERROR",
        description: this.message,
        source: this.details.source ?? "business",
        step: this.details.step ?? "payment_initiation",
        reason: this.details.reason ?? "input_validation_failed",
        metadata: this.details.metadata ?? {},
        ...(this.details.field ? { field: this.details.field } : {}),
      },
    };
  }
}

/** 400 for a field that failed validation (Razorpay's usual shape). */
export function validationError(field: string, description: string): RazorpayApiError {
  return new RazorpayApiError(400, description, { field });
}

/** 401 for missing or wrong API credentials (Razorpay answers with code BAD_REQUEST_ERROR). */
export function authenticationError(): RazorpayApiError {
  return new RazorpayApiError(401, "Authentication failed", { source: "NA", step: "NA", reason: "NA" });
}

/** 400 for an unknown entity id. */
export function unknownIdError(): RazorpayApiError {
  return new RazorpayApiError(400, "The id provided does not exist");
}
