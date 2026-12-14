import "server-only";

const DATABASE_ERROR_NAMES = new Set([
  "MongoNetworkError",
  "MongoNetworkTimeoutError",
  "MongoServerSelectionError",
  "MongooseServerSelectionError",
  "MongoTopologyClosedError",
]);

/** Driver errors that mean the database could not be reached (shown as "temporarily unavailable"). */
export function isDatabaseConnectivityError(error: unknown): error is Error {
  return error instanceof Error && DATABASE_ERROR_NAMES.has(error.name);
}

/** MongoDB duplicate-key error (unique index violation). */
export function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}
