/**
 * Session cookie that hides the simulated-marketplace notice (§17) until the
 * browser session ends. Shared by the server banner (reads it) and the client
 * notice (sets it); kept out of the "use client" module so the server gets the
 * plain string.
 */
export const DEMO_NOTICE_COOKIE = "forge_demo_notice";
