/**
 * Base factories for tests (docs/ARCHITECTURE.md §26). They write valid
 * documents with deterministic, unique values; pass overrides for anything
 * the test cares about. Use inside a file that calls `setupTestDatabase()`.
 */
export * from "./billing";
export * from "./delivery";
export * from "./marketplace";
export * from "./platform";
export { daysFromNow, nextFactoryId } from "./sequence";
export * from "./users";
