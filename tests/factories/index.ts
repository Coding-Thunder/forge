/**
 * Base factories for tests (docs/ARCHITECTURE.md §26). They write valid
 * documents with deterministic, unique values; pass overrides for anything
 * the test cares about. Use inside a file that calls `setupTestDatabase()`.
 */
export * from "./billing";
export * from "./delivery";
export * from "./marketplace";
export * from "./platform";
export { applyMembershipFixture, MEMBERSHIP_FIXTURES, takesMembershipFixture, type MembershipFixture } from "./membership";
export { daysFromNow, nextFactoryId } from "./sequence";
export * from "./users";
