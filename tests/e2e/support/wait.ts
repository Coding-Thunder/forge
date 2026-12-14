// What: a small polling helper shared by the E2E database helper and the simulator client.
// Inputs: an async probe that returns a value when the condition holds (null/undefined/false otherwise), a timeout and an interval.
// Outputs: the probe's first truthy value, or an Error naming what was awaited (and the probe's last error, if any).

export interface WaitOptions {
  timeoutMs?: number;
  intervalMs?: number;
  /** What is being awaited, for the timeout message. */
  message?: string;
}

export async function waitFor<T>(
  probe: () => Promise<T | null | undefined | false>,
  { timeoutMs = 10_000, intervalMs = 200, message = "a condition" }: WaitOptions = {},
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown = null;
  for (;;) {
    try {
      const value = await probe();
      if (value !== null && value !== undefined && value !== false) return value;
      lastError = null;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() >= deadline) {
      const cause = lastError instanceof Error ? ` Last error: ${lastError.message}` : "";
      throw new Error(`Timed out after ${timeoutMs} ms waiting for ${message}.${cause}`);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}
