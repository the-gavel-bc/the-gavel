# Raw report: testing-reviewer (2026-11-28, working tree on a05d5f2)

Condensed copy of the reviewer's final message. Static reading only; no suites run.

- TEST-001 Medium, confirmed: no pgTAP for correction history surviving account erasure (087) or article hard delete (030); migration 20261128020000 comment promises survival.
- TEST-002 Medium, confirmed: 085_profile_moderation lacks stale-version (`conflict`) and changed-payload (`request_conflict`) cases; the action test mocks the RPC.
- TEST-003 Medium, confirmed: unused-upload-cleanup and media-cleanup route tests have no 503 or thrown-error case.
- TEST-004 Medium, probable: nothing ties vercel.json cron paths to existing, secret-guarded routes.
- TEST-005 Medium, confirmed: CI skips search parity scripts (C-26); draft-contract-check.test.ts:35 and draft-editor-check.test.ts:81 hard-code the container name (only concurrency script honours GAVEL_DB_CONTAINER).
- TEST-006 Low, confirmed: sign-in action (src/backend/auth/actions/actions.ts) has no unit test for redirectTo, hd hint or error redirect.
- TEST-007 Low, confirmed: admin homepage, site-information and deletion specs skip the mobile project; admin phone layout never runs in a browser.
- TEST-008 Low, confirmed: fixed 300 ms sleep in security-headers.spec.ts:96-103.
- TEST-009 Low, probable: no page.test.tsx for admin/taxonomy and dashboard/profile pages.
- TEST-010 Low, probable: no browser-level invitation claim test (callback test mocks the RPC; overlaps deferred TEST-003..010).

Handoffs: cron-auth.ts logs one console.error per unauthenticated request (log volume, ops/security); global-setup demo-data guard vs hosted import runbook (confirm CI DB never gets the import).
Note: DEFERRED.md's note on pgTAP 056 data dependence looks stale.
Not examined: pgTAP 001-021, 034-061, 063-084 beyond grep; assertions inside the 24 action files and 52 client components; Playwright wait patterns beyond grep; demo-import and media-cache-backfill scripts.
