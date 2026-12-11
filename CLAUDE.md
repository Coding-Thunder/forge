@AGENTS.md

# FORGE: rules for coding agents

- Read `docs/ARCHITECTURE.md` before changing code. It is the binding contract: structure, ownership, interfaces, routes, security and demo-data rules.
- Next.js here is 16.5. Read the relevant guide in `node_modules/next/dist/docs/` before using an API you are unsure about. Cache Components is OFF in this project: do not use `"use cache"`, `cacheLife`, `cacheTag`, `updateTag` or `export const instant`.
- Never open, print or log `.env.prod`, `.env.local` or any secret. Use `env()` from `@/lib/env`.
- pnpm only. Do not add dependencies or edit package.json, lockfile, next.config.ts, tsconfig or eslint config unless your assignment says so.
- Do not run `next build` or `next dev` unless your assignment says so; parallel agents share this machine.
- Dev database: `pnpm db:dev` (MongoDB replica set on 127.0.0.1:27018, data in `.data/`). Never touch the MongoDB on port 27017.
