/**
 * The error a promise rejects with (or a function throws). Fails the test when
 * nothing is thrown, so assertions on the result always run.
 */
export async function catchError(subject: Promise<unknown> | (() => unknown)): Promise<unknown> {
  try {
    await (typeof subject === "function" ? subject() : subject);
  } catch (error) {
    return error;
  }
  throw new Error("Expected an error, but nothing was thrown.");
}
