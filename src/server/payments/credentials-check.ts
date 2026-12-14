import "server-only";
import { razorpayConfigFor, type ServerEnv } from "@/lib/env";
import { RAZORPAY_REQUEST_TIMEOUT_MS, RazorpayApiError, razorpayApi } from "./razorpay";

/**
 * `pnpm razorpay:check` (docs/RAZORPAY.md): confirms that the configured
 * Razorpay TEST keys work with one read-only call (`GET /v1/orders?count=1`).
 * Refuses live keys, needs no database, and prints no part of the keys: they
 * only travel in the Authorization header.
 */

export type CredentialCheckOutcome = "accepted" | "not-configured" | "live-keys-refused" | "rejected" | "unreachable" | "failed";

export interface CredentialCheckResult {
  outcome: CredentialCheckOutcome;
  /** One plain line for the terminal (no part of the keys). */
  message: string;
  /** 0 accepted, 2 refused (live keys), 1 any other failure. */
  exitCode: 0 | 1 | 2;
}

function describeFailure(error: RazorpayApiError, host: string): Pick<CredentialCheckResult, "outcome" | "message"> {
  const status = error.httpStatus === null ? "" : `HTTP ${error.httpStatus}`;
  const provider = [error.providerCode, error.providerDescription].filter(Boolean).join(": ");
  const detail = [status, provider].filter(Boolean).join(", ");
  switch (error.kind) {
    case "authentication":
      return {
        outcome: "rejected",
        message: `Razorpay rejected the test keys (${detail || "authentication failed"}). Check RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.`,
      };
    case "timeout":
      return { outcome: "unreachable", message: `Razorpay did not answer within ${RAZORPAY_REQUEST_TIMEOUT_MS / 1000} seconds (${host}).` };
    case "network": {
      const cause = error.cause instanceof Error ? `: ${error.cause.message}` : "";
      return { outcome: "unreachable", message: `Could not reach Razorpay at ${host}${cause}.` };
    }
    default:
      return { outcome: "failed", message: `Razorpay answered the check with an error (${detail || error.kind}) on ${host}.` };
  }
}

export async function checkRazorpayTestCredentials(e: ServerEnv): Promise<CredentialCheckResult> {
  const keyId = e.RAZORPAY_KEY_ID;
  if (keyId?.startsWith("rzp_live_")) {
    return {
      outcome: "live-keys-refused",
      message:
        "Refusing to check live keys. This check only accepts Razorpay test keys (rzp_test_…); live keys belong only in the production hosting secrets.",
      exitCode: 2,
    };
  }
  const config = razorpayConfigFor(e);
  if (!keyId || !config) {
    return {
      outcome: "not-configured",
      message:
        "Razorpay keys are not configured. Set RAZORPAY_KEY_ID (rzp_test_…), RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET in .env.local.",
      exitCode: 1,
    };
  }
  const host = new URL(config.apiBaseUrl).host;
  try {
    await razorpayApi.probeCredentials(config);
    return {
      outcome: "accepted",
      message: `Razorpay test keys accepted (GET /v1/orders?count=1 on ${host}).`,
      exitCode: 0,
    };
  } catch (error) {
    if (error instanceof RazorpayApiError) return { ...describeFailure(error, host), exitCode: 1 };
    return {
      outcome: "failed",
      message: `The check failed before Razorpay answered: ${error instanceof Error ? error.message : "unknown error"}.`,
      exitCode: 1,
    };
  }
}
