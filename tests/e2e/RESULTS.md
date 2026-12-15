# FORGE end-to-end results

Recorded on 2026-12-15 (IST): first the final verification run, then the deployment-readiness run of release prep 3, then the release verification's runs. Every number below comes from Playwright's JSON report (`test-results/e2e-results.json`), Vitest's report or `pnpm demo:verify`'s output for that run; nothing is estimated.

## Final verification run: 158 passed, 0 failed, 0 flaky, 0 skipped

Final verification of commit `7bd7f4b` (main, 15 December). App: a production build (`pnpm build`, Next.js 16.5.1 with Turbopack, `BUILD_ID` `0vtJP9K4k5ggobhziUa5I`, 88 routes, built at 09:24 IST from `7bd7f4b`), started by the harness as production starts it: `node scripts/start.mjs -p 3200 -H 127.0.0.1`. The run's log has no "Content Security Policy" or "Refused to" line and no "could not determine a client IP" warning. Payments: the Razorpay simulator on 127.0.0.1:4010 with the fixture test keys; Razorpay was never contacted and no real payment was made. Database: `forge_e2e`, reset through the section 27 guards. Browser: Playwright 1.66.0 driving Google Chrome 159.0.8154.59.

`pnpm exec playwright test` (the default configuration: 2 workers, no retries), started 09:26 IST on 15 December, 11.7 minutes.

| Spec file | Project | Passed | Failed | Flaky | Skipped |
| --- | --- | ---: | ---: | ---: | ---: |
| `app.setup.ts` | app-server | 1 | 0 | 0 | 0 |
| `staff.setup.ts` | app-server | 1 | 0 | 0 | 0 |
| `harness/auth-flows.spec.ts` | desktop | 4 | 0 | 0 | 0 |
| `harness/auth-flows.spec.ts` | mobile | 4 | 0 | 0 | 0 |
| `harness/harness-support.spec.ts` | desktop | 3 | 0 | 0 | 0 |
| `harness/harness-support.spec.ts` | mobile | 3 | 0 | 0 | 0 |
| `harness/razorpay-checkout.spec.ts` | desktop | 9 | 0 | 0 | 0 |
| `harness/razorpay-checkout.spec.ts` | mobile | 9 | 0 | 0 | 0 |
| `journeys/admin.spec.ts` | desktop | 2 | 0 | 0 | 0 |
| `journeys/admin.spec.ts` | mobile | 2 | 0 | 0 | 0 |
| `journeys/client.spec.ts` | desktop | 2 | 0 | 0 | 0 |
| `journeys/client.spec.ts` | mobile | 2 | 0 | 0 | 0 |
| `journeys/freelancer.spec.ts` | desktop | 1 | 0 | 0 | 0 |
| `journeys/freelancer.spec.ts` | mobile | 1 | 0 | 0 | 0 |
| `journeys/super-admin.spec.ts` | desktop | 1 | 0 | 0 | 0 |
| `journeys/super-admin.spec.ts` | mobile | 1 | 0 | 0 | 0 |
| `journeys/wizard.spec.ts` | desktop | 12 | 0 | 0 | 0 |
| `journeys/wizard.spec.ts` | mobile | 12 | 0 | 0 | 0 |
| `payment-shield/activation.spec.ts` | desktop | 4 | 0 | 0 | 0 |
| `payment-shield/activation.spec.ts` | mobile | 4 | 0 | 0 | 0 |
| `payment-shield/lifecycle.spec.ts` | desktop | 5 | 0 | 0 | 0 |
| `payment-shield/lifecycle.spec.ts` | mobile | 5 | 0 | 0 | 0 |
| `payment-shield/unpaid-access.spec.ts` | desktop | 25 | 0 | 0 | 0 |
| `payment-shield/unpaid-access.spec.ts` | mobile | 25 | 0 | 0 | 0 |
| `smoke/crawler.spec.ts` | desktop | 3 | 0 | 0 | 0 |
| `smoke/crawler.spec.ts` | mobile | 3 | 0 | 0 | 0 |
| `smoke/demo-safety.spec.ts` | desktop | 1 | 0 | 0 | 0 |
| `smoke/demo-safety.spec.ts` | mobile | 1 | 0 | 0 | 0 |
| `smoke/responsive.spec.ts` | desktop | 4 | 0 | 0 | 0 |
| `smoke/responsive.spec.ts` | mobile | 4 | 0 | 0 | 0 |
| `smoke/security-headers.spec.ts` | desktop | 1 | 0 | 0 | 0 |
| `smoke/security-headers.spec.ts` | mobile | 1 | 0 | 0 | 0 |
| `smoke/showcase-sign-in.spec.ts` | desktop | 1 | 0 | 0 | 0 |
| `smoke/showcase-sign-in.spec.ts` | mobile | 1 | 0 | 0 | 0 |
| **Total** | | **158** | **0** | **0** | **0** |

By project: desktop 78 passed, mobile 78 passed, app-server 2 passed (setup).

| Crawl | Desktop pages | Mobile pages | Page limit reached (desktop / mobile) |
| --- | ---: | ---: | --- |
| Signed out | 32 | 36 | no / no |
| Paid freelancer | 52 | 51 | no / no |
| Paid client | 53 | 55 | no / no |
| Super admin | 127 | 200 | no / yes (the crawl stops at 200 pages) |

Vitest on the same tree, started 09:18 IST: `pnpm vitest run --maxWorkers=3`, 177 files, 2,235 tests, all passed (0 failed, 0 skipped), 261.5 s. `pnpm demo:verify` on the development database: 9 of 9 integrity checks passed.

## Deployment-readiness run: 158 passed, 0 failed, 0 flaky, 0 skipped

Release prep 3 (deployment readiness). App: a production build (`pnpm build`, Next.js 16.5.1 with Turbopack, `BUILD_ID` `qu2EyIGrGm3wgyM319uc1`, built at 04:01 IST on 15 December from the code committed in `0c68f0d`; only comments and documentation changed after the build), started by the harness exactly as production starts it: `node scripts/start.mjs -p 3200 -H 127.0.0.1` (the standalone server, after the check that `.next/standalone` comes from the same build). Pages carried the production Content-Security-Policy (`smoke/security-headers.spec.ts` checks it), and every test's page-health check fails on a console error, so no page tripped the policy; the run's log has no "Content Security Policy" or "Refused to" line and no "could not determine a client IP" warning. Payments: the Razorpay simulator on 127.0.0.1:4010 with the fixture test keys; Razorpay was never contacted. Database: `forge_e2e`, reset through the section 27 guards and prepared by `db:init`, whose new Better Auth index step ran without error. Browser: Playwright 1.66.0 driving Google Chrome 158.0.8127.108.

`pnpm exec playwright test` (the default configuration: 2 workers, no retries), started 04:01 IST on 15 December, 10.9 minutes.

| Spec file | Project | Passed | Failed | Flaky | Skipped |
| --- | --- | ---: | ---: | ---: | ---: |
| `app.setup.ts` | app-server | 1 | 0 | 0 | 0 |
| `staff.setup.ts` | app-server | 1 | 0 | 0 | 0 |
| `harness/auth-flows.spec.ts` | desktop | 4 | 0 | 0 | 0 |
| `harness/auth-flows.spec.ts` | mobile | 4 | 0 | 0 | 0 |
| `harness/harness-support.spec.ts` | desktop | 3 | 0 | 0 | 0 |
| `harness/harness-support.spec.ts` | mobile | 3 | 0 | 0 | 0 |
| `harness/razorpay-checkout.spec.ts` | desktop | 9 | 0 | 0 | 0 |
| `harness/razorpay-checkout.spec.ts` | mobile | 9 | 0 | 0 | 0 |
| `journeys/admin.spec.ts` | desktop | 2 | 0 | 0 | 0 |
| `journeys/admin.spec.ts` | mobile | 2 | 0 | 0 | 0 |
| `journeys/client.spec.ts` | desktop | 2 | 0 | 0 | 0 |
| `journeys/client.spec.ts` | mobile | 2 | 0 | 0 | 0 |
| `journeys/freelancer.spec.ts` | desktop | 1 | 0 | 0 | 0 |
| `journeys/freelancer.spec.ts` | mobile | 1 | 0 | 0 | 0 |
| `journeys/super-admin.spec.ts` | desktop | 1 | 0 | 0 | 0 |
| `journeys/super-admin.spec.ts` | mobile | 1 | 0 | 0 | 0 |
| `journeys/wizard.spec.ts` | desktop | 12 | 0 | 0 | 0 |
| `journeys/wizard.spec.ts` | mobile | 12 | 0 | 0 | 0 |
| `payment-shield/activation.spec.ts` | desktop | 4 | 0 | 0 | 0 |
| `payment-shield/activation.spec.ts` | mobile | 4 | 0 | 0 | 0 |
| `payment-shield/lifecycle.spec.ts` | desktop | 5 | 0 | 0 | 0 |
| `payment-shield/lifecycle.spec.ts` | mobile | 5 | 0 | 0 | 0 |
| `payment-shield/unpaid-access.spec.ts` | desktop | 25 | 0 | 0 | 0 |
| `payment-shield/unpaid-access.spec.ts` | mobile | 25 | 0 | 0 | 0 |
| `smoke/crawler.spec.ts` | desktop | 3 | 0 | 0 | 0 |
| `smoke/crawler.spec.ts` | mobile | 3 | 0 | 0 | 0 |
| `smoke/demo-safety.spec.ts` | desktop | 1 | 0 | 0 | 0 |
| `smoke/demo-safety.spec.ts` | mobile | 1 | 0 | 0 | 0 |
| `smoke/responsive.spec.ts` | desktop | 4 | 0 | 0 | 0 |
| `smoke/responsive.spec.ts` | mobile | 4 | 0 | 0 | 0 |
| `smoke/security-headers.spec.ts` | desktop | 1 | 0 | 0 | 0 |
| `smoke/security-headers.spec.ts` | mobile | 1 | 0 | 0 | 0 |
| `smoke/showcase-sign-in.spec.ts` | desktop | 1 | 0 | 0 | 0 |
| `smoke/showcase-sign-in.spec.ts` | mobile | 1 | 0 | 0 | 0 |
| **Total** | | **158** | **0** | **0** | **0** |

By project: desktop 78 passed, mobile 78 passed, app-server 2 passed (setup).

| Crawl | Desktop pages | Mobile pages | Page limit reached (desktop / mobile) |
| --- | ---: | ---: | --- |
| Signed out | 32 | 36 | no / no |
| Paid freelancer | 52 | 47 | no / no |
| Paid client | 52 | 55 | no / no |
| Super admin | 127 | 195 | no / no |

Earlier in the same session, on the previous build of this change set (`BUILD_ID` `mZtHSc5fSdolfvS3tvcqK`; the app code differed only in the payment configuration panel's advice for live keys outside production), `pnpm exec playwright test tests/e2e/payment-shield tests/e2e/journeys/wizard.spec.ts tests/e2e/smoke` passed 112 of 112 (desktop 55, mobile 55, app-server 2) in 7.7 minutes with no "Content Security Policy" line in its log, and `smoke/security-headers.spec.ts` passed on both projects (4 of 4 with the setup).

Vitest on the same code after the E2E run, started 04:13 IST: `pnpm vitest run --maxWorkers=3`, 173 files, 2,156 tests, all passed (0 failed, 0 skipped), 242.8 s. The release verification's 157 files became 173 during release prep (17 added, 1 removed).

## Setup (release verification)

- App: a production build (`pnpm build`, Next.js 16.5.1 with Turbopack, built at 00:01 IST on 15 December from the tree the release verification committed; only documentation changed after the build) served by `next start` on 127.0.0.1:3200 with the hermetic E2E environment (`tests/e2e/support/env.ts`).
- Payments: the Razorpay simulator on 127.0.0.1:4010 with the fixture test keys. No real payment was made and Razorpay was never contacted.
- Database: `forge_e2e` on the development MongoDB (127.0.0.1:27018), reset by the global setup through the section 27 guards before the run.
- Browser: Playwright 1.66.0 driving the installed Google Chrome 158.0.8127.108. Projects: `desktop` (1440×900) and `mobile` (Pixel 7). No retries; 2 workers.

## Release run: 154 passed, 0 failed, 0 flaky, 0 skipped

`pnpm exec playwright test` (the default configuration), started 00:01 IST on 15 December, 10.9 minutes.

| Spec file | Project | Passed | Failed | Flaky | Skipped |
| --- | --- | ---: | ---: | ---: | ---: |
| `app.setup.ts` | app-server | 1 | 0 | 0 | 0 |
| `staff.setup.ts` | app-server | 1 | 0 | 0 | 0 |
| `harness/auth-flows.spec.ts` | desktop | 4 | 0 | 0 | 0 |
| `harness/auth-flows.spec.ts` | mobile | 4 | 0 | 0 | 0 |
| `harness/harness-support.spec.ts` | desktop | 3 | 0 | 0 | 0 |
| `harness/harness-support.spec.ts` | mobile | 3 | 0 | 0 | 0 |
| `harness/razorpay-checkout.spec.ts` | desktop | 9 | 0 | 0 | 0 |
| `harness/razorpay-checkout.spec.ts` | mobile | 9 | 0 | 0 | 0 |
| `journeys/admin.spec.ts` | desktop | 2 | 0 | 0 | 0 |
| `journeys/admin.spec.ts` | mobile | 2 | 0 | 0 | 0 |
| `journeys/client.spec.ts` | desktop | 2 | 0 | 0 | 0 |
| `journeys/client.spec.ts` | mobile | 2 | 0 | 0 | 0 |
| `journeys/freelancer.spec.ts` | desktop | 1 | 0 | 0 | 0 |
| `journeys/freelancer.spec.ts` | mobile | 1 | 0 | 0 | 0 |
| `journeys/super-admin.spec.ts` | desktop | 1 | 0 | 0 | 0 |
| `journeys/super-admin.spec.ts` | mobile | 1 | 0 | 0 | 0 |
| `journeys/wizard.spec.ts` | desktop | 12 | 0 | 0 | 0 |
| `journeys/wizard.spec.ts` | mobile | 12 | 0 | 0 | 0 |
| `payment-shield/activation.spec.ts` | desktop | 4 | 0 | 0 | 0 |
| `payment-shield/activation.spec.ts` | mobile | 4 | 0 | 0 | 0 |
| `payment-shield/lifecycle.spec.ts` | desktop | 5 | 0 | 0 | 0 |
| `payment-shield/lifecycle.spec.ts` | mobile | 5 | 0 | 0 | 0 |
| `payment-shield/unpaid-access.spec.ts` | desktop | 25 | 0 | 0 | 0 |
| `payment-shield/unpaid-access.spec.ts` | mobile | 25 | 0 | 0 | 0 |
| `smoke/crawler.spec.ts` | desktop | 3 | 0 | 0 | 0 |
| `smoke/crawler.spec.ts` | mobile | 3 | 0 | 0 | 0 |
| `smoke/demo-safety.spec.ts` | desktop | 1 | 0 | 0 | 0 |
| `smoke/demo-safety.spec.ts` | mobile | 1 | 0 | 0 | 0 |
| `smoke/responsive.spec.ts` | desktop | 4 | 0 | 0 | 0 |
| `smoke/responsive.spec.ts` | mobile | 4 | 0 | 0 | 0 |
| **Total** | | **154** | **0** | **0** | **0** |

By project: desktop 76 passed, mobile 76 passed, app-server 2 passed (setup).

No test is skipped or marked `fixme` anywhere in the suite.

## Crawl coverage (release run)

| Crawl | Desktop pages | Mobile pages | Page limit reached (desktop / mobile) |
| --- | ---: | ---: | --- |
| Signed out | 32 | 36 | no / no |
| Paid freelancer | 52 | 55 | no / no |
| Paid client | 53 | 50 | no / no |
| Super admin | 127 | 188 | no / no |

Every visited page loaded without a broken link, a 5xx, a console or page error, a broken image, script or style, or a not-found or error screen. Links not followed are filter variants beyond three per URL shape (for example the many `/jobs?category=…` links of /categories) and the job and profile pages of records other specs change while the crawl runs; each crawl's own records are followed.

## Earlier full runs (14 December, build of 23:12 IST)

The E2E agents' last full runs on the previous build, before the release verification. The app code was the same; the release build added no app change.

| Run | Started (IST) | Workers | Passed | Failed | Flaky | Skipped | Duration |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 23:18 | 4 (`E2E_WORKERS=4`) | 154 | 0 | 0 | 0 | 10.5 min |
| 2 | 23:29 | 2 (default) | 154 | 0 | 0 | 0 | 10.3 min |
| 3 | 23:42 | 2 (default) | 154 | 0 | 0 | 0 | 10.8 min |

Runs 1 and 2 ran `smoke/responsive.spec.ts` before its not-found checks were added; run 3 and the release run include them.

Before those runs, targeted runs of the E2E-3 specs found and fixed:

- the overflow failures of an earlier mobile run (stat cards, the admin payments tabs, the settings section links): they were already fixed in the components but the build in `.next` predated the fix; after `pnpm build` the responsive spec passed at 360, 768 and 1440 px;
- one test error: the client's loading check expected the shared "Loading page" skeleton, but `/client/contracts` has its own ("Loading your contracts"); `expectLoadingSkeleton` now takes the route's skeleton label (2 failures, desktop and mobile, then 10 of 10 passed).

## Vitest (release verification, 15 December)

`pnpm vitest run --maxWorkers=3`: 157 files, 1,928 tests, all passed (0 failed, 0 skipped), 203.9 s.

| Suite | Files | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: | ---: |
| `tests/integration/db` + `tests/unit/db` (section 27: databases marked production, non-local and SRV targets, local production-build testing, the environment marker, Better Auth on a database marked production) | 3 | 52 | 0 | 0 |
| `tests/integration/demo/guards.test.ts` (demo seed, generate and reset refused on a database marked production or in production mode) | 1 | 7 | 0 | 0 |
| `tests/unit/access` + `tests/integration/access` (the Payment Shield: the route policy and a source scan of every guard call, guards, membership statuses and limits, every page, post-sign-in redirects and route handlers) | 8 | 201 | 0 | 0 |
| `tests/unit/payments` + `tests/integration/payments` | 7 | 55 | 0 | 0 |
| `tests/unit/billing` + `tests/integration/billing` | 10 | 101 | 0 | 0 |
| `tests/unit/e2e-harness` (harness environment, helpers, the Razorpay simulator) | 5 | 108 | 0 | 0 |

## Known gaps

- The demo-safety spec seeds with `scripts/demo.ts seed` (small quantities) and generates and resets through /admin/demo-data; the page's own "Seed demo data" button (the full default seed) is not pressed, to keep the run short.
- The crawls cap pages per role (120 to 200) and follow three variants per filtered URL shape.
- The Content-Security-Policy is exercised with the simulator's Checkout only. Razorpay's real Checkout first runs under it at go-live, when the owner opens it once with the browser console open before the first real purchase ([DEPLOY-TELOSFORGE.md](../../docs/DEPLOY-TELOSFORGE.md) §8 step 7).
- Error screens are checked for not-found states (unknown addresses, missing records, malformed ids). The `error.tsx` boundaries are not forced in E2E: that would need a failing database or service in the shared run.
- Release verification only: its harness served the build with `next start`, so the standalone server that `pnpm start` runs in production (`scripts/start.mjs`) was not exercised by its runs. Since release prep 3 the harness starts that standalone server itself (deployment-readiness run above). The release verification had checked it separately on its build: `pnpm start -p 3300 -H 127.0.0.1` in local production-build mode against the development database answered 69 signed-out requests (200 ×21, 307 to sign-in ×44, 401 from route handlers ×3, 404 for a missing page ×1) with no 5xx, and served all 31 static files referenced by four public pages (2 CSS, 28 JS, the icon).
