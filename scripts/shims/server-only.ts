// Shim for CLI scripts and tests run outside Next.js. The real `server-only`
// package throws when imported outside a React Server environment; Next.js
// builds still use the real package (this shim is only mapped by
// tsconfig.scripts.json and vitest.config.ts).
export {};
