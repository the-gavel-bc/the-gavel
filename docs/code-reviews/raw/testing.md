# Raw report: testing-reviewer (2026-11-27, main a05d5f2)

Condensed copy of the reviewer's final message (finding ID, severity, confidence, location, problem, fix); the full text with path-to-failure detail is in the session transcript. Reviewer read tests and CI only and ran nothing.

Answer to the build question: CI has no separate `pnpm build` step. The build runs inside `pnpm test:e2e` because playwright.config.ts:29 starts the server with `pnpm build && pnpm start --port 3100` using local Supabase env values. It is skipped when an earlier step fails (ci.yml steps have no `if: always()`), so a red pgTAP step hides build failures.

TEST-001 | High | High | Confirmed. CI can be red on main and PRs still merge; Playwright retries hide flakes. Where: .github/workflows/ci.yml (single `foundation` job); playwright.config.ts:12 (retries 2 in CI). pgTAP and browser steps were red 2026-11-24 to #174/#177; a spec that fails then passes on retry reports green. Fix: make `foundation` required; add a JSON reporter and fail the job when stats.flaky > 0.

TEST-002 | Medium | High | Confirmed. Body image `credit` and `name` have no TypeScript-side tests and no TS/SQL parity cases. Where: draft-contract.ts:153-160,257; draft-test-cases.ts:117-135; scripts/draft-contract-check/draft-contract-check.test.ts:13-30; supabase/tests/093. Shared corpus uses only assetId/alt/caption; 093 covers 240/241 and 200/201 ASCII only (no multibyte, astral, control characters). Risk: TS counts length differently from SQL, so browser accepts what the database rejects or stored bodies become non-editable. Fix: add credit/name cases to literalCases and boundaryCases (240/241 emoji, UTF-16 vs code points, edge whitespace, control character, non-string, null, 200/201 name, unknown key).

TEST-003 | Medium | Medium | Confirmed. Tests need a freshly reset database and nothing fails fast otherwise. Where: docs/testing.md:23; DEFERRED (pgTAP 027, 056, 057, 058); supabase/tests/056:29; e2e/global-setup/global-setup.ts; admin-homepage.spec.ts:36-37. Fix: preflight in global setup checking `select count(*) from public.articles` and aborting with "run pnpm test:db:clean" or a dedicated Supabase workdir.

TEST-004 | Medium | Medium | Confirmed. Shared-singleton specs are desktop-only, and the parallel public-search spec mutates a global counter. Where: admin-homepage.spec.ts:18; admin-site-information.spec.ts:15; admin-deletion.spec.ts:30; public-search.spec.ts:211-230 (setval on private.public_search_budget with workers: 2, fullyParallel). Fix: serial mode and a dedicated Playwright project; make the counter assertion tolerate other consumers.

TEST-005 | Medium | Medium | Confirmed. Fixed 1.2 s sleep stands in for waiting on Link prefetch. Where: public-search.spec.ts:222. Fix: count RSC requests with page.on("request"), assert the count.

TEST-006 | Medium | High | Confirmed. Public About image route has no test. Where: src/app/api/public/site/about-image/route.ts:1-46 (no route.test.ts). Unexercised: RPC error 503; non-`\x` or empty hex 404; over 1 MiB 404; thrown error 503; HEAD; 200 headers. Fix: add route.test.ts mocking createPublicReaderClient.

TEST-007 | Medium | Medium | Probable. Public media resize route misses failure and abuse branches. Where: src/app/api/public/articles/[articleId]/media/[assetId]/route.ts:30-37; route.test.ts:52-110. The resize-throws 503 branch, HEAD with ?w=, repeated/zero/negative w are untested; no e2e covers ?w= end to end. Fix: add cases (corrupt original gives 503 with private, no-store; HEAD; ?w=480&w=960 and ?w=-1 give 404).

TEST-008 | Medium | Medium | Confirmed. Profile moderation lacks action-layer role denials and any browser test. Where: profile-moderation-actions.test.ts:51,72 (two tests); no e2e spec. AGENTS.md requires role and ownership denial tests. Fix: action tests for forbidden, stale version, retry with same request ID; a role-journey step.

TEST-009 | Low | Medium | Probable. Search suggestions route test mocks the whole backend and skips headers and UI. Where: src/app/api/public/search/suggestions/route.test.ts:3-48. Fix: assert 200 cache-control/nosniff/content-type, missing and over-long q, one Playwright typing case.

TEST-010 | Low | Medium | Probable. Homepage automatic slots checked only against hand-fed data. Where: homepage-editor.test.tsx:225-247; admin-homepage.spec.ts:24-29. Admin preview not compared with the public homepage choice (reviewer did not trace whether they share SQL). Fix: one e2e comparing automatic titles in admin with the public homepage.

TEST-011 | Low | High | Confirmed. CI skips the public-search parity scripts; docs/testing.md counts are stale. Where: package.json:26-27; ci.yml; vitest.config.ts:22. Already DEFERRED C-26. Fix: add both scripts to ci.yml after db reset; remove stale counts from docs/testing.md.

TEST-012 | Low | Medium | Probable. scripts/demo-import/import.mjs has no tests (only convert.test.mjs). Fix: mock the client; assert dry-run and idempotent re-run.

Handoffs: none serious outside the test lane. Decision challenges: none.
Examined with no findings: draft save versions/retries/races (scripts/draft-concurrency, pgTAP 013-020, read not re-run); pgTAP 091 admin-only sweep; corrections (pgTAP 089 and role journeys); preview denials (page.test.tsx:45-84, article-preview.spec.ts:122-135, article-preview.ts:143); load-more archives (action test plus e2e); cron routes (route tests, pgTAP 066/086/087); pgTAP 090/092/093 scoped to fixtures.
Not examined: sign-in eligibility and invitations beyond DEFERRED; 34 Playwright specs individually (about 10 read); supabase/tests 001-070 beyond greps; whether full pgTAP and Playwright are green now; docs/testing.md lines 336-396.
Top five: TEST-001, TEST-002, TEST-003, TEST-006, TEST-004 and TEST-008.
