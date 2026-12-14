// What: checks that the configured Razorpay TEST keys work, with one read-only call (GET /v1/orders?count=1); refuses live keys and prints no part of the keys. No database.
// Inputs: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET and optionally RAZORPAY_API_BASE_URL (env or .env.local).
// Outputs: one line on stdout ("Razorpay test keys accepted …") or stderr (the exact failure); exit code 0 accepted, 1 failure, 2 live keys refused.
import { EnvValidationError, env, type ServerEnv } from "@/lib/env";
import { checkRazorpayTestCredentials } from "@/server/payments/credentials-check";

/** The validated environment, or null after printing which variables are invalid (names only, never values). */
function loadEnv(): ServerEnv | null {
  try {
    return env();
  } catch (error) {
    if (!(error instanceof EnvValidationError)) throw error;
    process.stderr.write(`${error.message}\n`);
    return null;
  }
}

async function main(): Promise<void> {
  const environment = loadEnv();
  if (!environment) {
    process.exitCode = 1;
    return;
  }
  const result = await checkRazorpayTestCredentials(environment);
  if (result.exitCode === 0) process.stdout.write(`${result.message}\n`);
  else process.stderr.write(`${result.message}\n`);
  process.exitCode = result.exitCode;
}

main().catch((error: unknown) => {
  process.stderr.write(`Razorpay check failed: ${error instanceof Error ? error.message : "unknown error"}\n`);
  process.exitCode = 1;
});
