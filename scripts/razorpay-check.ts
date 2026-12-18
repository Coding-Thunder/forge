// What: reports this environment's Razorpay configuration WITHOUT any network call: razorpayState(), the key mode (never a key), whether the webhook secret is set, and the webhook URL to register. No database.
// Inputs: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, RAZORPAY_LIVE_CHECKOUT_ENABLED, RAZORPAY_TEST_MODE_IN_PRODUCTION and APP_URL (shell environment or .env.local).
// Outputs: the report on stdout; exit code 0 when the report was printed (whatever the state), 1 when the environment is invalid (variable names only, never values).
import { EnvValidationError, absoluteUrl, env } from "@/lib/env";
import { RAZORPAY_WEBHOOK_PATH, formatRazorpayConfiguration, razorpayConfigurationFor } from "@/server/payments/configuration";

function main(): void {
  try {
    const summary = razorpayConfigurationFor(env(), absoluteUrl(RAZORPAY_WEBHOOK_PATH));
    process.stdout.write(`${formatRazorpayConfiguration(summary).join("\n")}\n`);
  } catch (error) {
    if (!(error instanceof EnvValidationError)) throw error;
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

try {
  main();
} catch (error) {
  process.stderr.write(`Razorpay check failed: ${error instanceof Error ? error.message : "unknown error"}\n`);
  process.exitCode = 1;
}
