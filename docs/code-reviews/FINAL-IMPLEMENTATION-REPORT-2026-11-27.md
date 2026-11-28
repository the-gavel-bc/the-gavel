# Final implementation report: full codebase review (2026-11-27)

Source: [REVIEW-REPORT-2026-11-27.md](REVIEW-REPORT-2026-11-27.md) and [IMPLEMENTATION-PLAN-2026-11-27.md](IMPLEMENTATION-PLAN-2026-11-27.md). Approval: on 2026-11-28 the owner asked for every finding in every batch, including Low and Informational. Work was done on `main`'s working tree at `a05d5f2`, in the main checkout, with no commits, pushes or deployments at that time (it was later delivered in small pull requests, see the 2026-11-28 report). Hosted Supabase and Vercel were not changed by this work.

This file is named with a date because `FINAL-IMPLEMENTATION-REPORT.md` still holds the earlier media review.

## Decisions taken without a separate answer

- **Takedown window (R-03).** Profile photos and the About image now use the same five-minute public cache as article images. `docs/api-contracts.md` previously said profile photos were `private, no-store` "so moderation takes effect on the next request"; that sentence and the test that named it were changed to match. Hiding a profile therefore removes its photo from the public route within five minutes, not instantly. Revert `src/backend/public-media/public-cache.ts` usage in the two routes to undo.
- **Items that AGENTS.md says to discuss first** were done only in their safest form: a new database table (additive), a new `/api/health` route (no new external service), and an additive migration. Not done: the desk marker cookie (authentication model), dropping the demo import function (destructive migration), connecting an external monitor, and any dashboard setting.

## What changed

### Public image routes and quota (R-03, R-04, R-11 part, R-33 part)

- `src/backend/public-media/public-cache.ts` (new): one cache policy constant. Profile photo and About image routes serve `public, max-age=300, s-maxage=300` on 200 only; errors stay no-store.
- The article media route returns 404 unless the query string is empty or exactly one allowed `w` (480, 960, 1600); resizing is limited to two at a time per process, and a third request gets 503 with `Retry-After: 1` and no-store. `parsePublicImageQuery` added to `src/shared/reader/public-image/public-image.ts`.
- The search suggestions route accepts only a single `q`; anything else is 400 before the search budget is touched.
- New tests: About image route (200, HEAD, 404, oversized, 503, thrown), resize failure, HEAD with width, extra and repeated parameters, concurrency limit, suggestions headers and parameters.
- Docs: `docs/api-contracts.md`, `docs/security-and-permissions.md`.

### Editor and moderation safety (R-05, R-06 part, R-15 to R-19, R-24 part)

- Cancelled "Replace image" no longer turns the next toolbar upload into a replacement (the picker input knows whether the Replace button opened it).
- Image settings: Escape closes them from the editor, a screen-reader announcement says they opened, the phone sheet is capped at 50% of the screen height and scrolls the focused field into view, the alt field is marked invalid when empty after an error, and replace-upload failures also reach the status line.
- Confirm dialog keeps Tab inside itself (wraps at both ends and pulls stray focus back).
- Profile moderation asks for confirmation (naming the person) before clearing a biography or resetting a name, not on a retry, and says "cannot be undone" beside those two options.
- Removing a correction asks first; the correction field has a real label, a described hint, `aria-invalid` and a linked error, and is read-only (not disabled) while saving.
- File names are cut by code points and the draft contract rejects lone surrogates, so a long name ending in an emoji can no longer make every later save fail.
- The correction text is trimmed in the server action before reaching the database.
- The public article parser drops the editor-only image `name` before the page sees it.

### CI and test hygiene (R-01 part, R-10 part, R-11 part, R-13, R-28 part, R-29)

- `playwright.config.ts`: `failOnFlakyTests` in CI. `ci.yml`: only pull request runs are cancelled when superseded.
- Browser global setup refuses a database holding the imported demo articles (message names `pnpm test:db:clean`; `GAVEL_ALLOW_DEMO_DATA=1` overrides). New `scripts/test-support/fresh-database.ts` with a unit test.
- The public-search spec counts requests to `/search` instead of sleeping 1.2 s.
- `.github/dependabot.yml` (weekly grouped minor and patch updates, majors separate); `.gitignore` and ESLint ignore the local scratch files (`pnpm lint` is now clean on a working tree with them).
- Docs: `docs/testing.md`, `docs/git-github.md`.

### Documentation and release process (R-08, R-09, R-12, R-14 docs, R-26, R-27, R-30, R-35, R-39, R-02 runbooks)

Written by a documentation subagent and spot-checked: `STATUS.md`; `docs/deployment.md` (migration order, post-deploy image smoke check, Vercel environment scopes, monitoring status, the `process.env` exceptions); new `docs/runbooks/vercel-rollback.md` and `docs/runbooks/supabase-restore.md` (both "Not rehearsed"); the demo-import runbook (photo-less articles and a read-only query); ADR 0015 and 0016 notes; `docs/architecture.md` (advisory lock order, with `[TODO]` for pairs no function takes together); `docs/data-model.md`; `docs/development-workflow.md` (constraint changes); `docs/api-contracts.md`; `docs/code-reviews/DEFERRED.md`.

### Database (R-20, R-22, TEST-002)

- `supabase/migrations/20261128010000_stored_body_edge_space.sql`: the stored-content validator now rejects edge whitespace with the same explicit Unicode set as the write validator and TypeScript, through `private.draft_has_edge_space`. A read-only check of the hosted database on 2026-11-28 found 0 stored bodies (38 articles, 39 revisions) that the write validator rejects, so it tightens nothing that exists.
- `supabase/migrations/20261128020000_article_correction_history.sql`: append-only `private.article_correction_history` (previous and new text, actor UUID without a foreign key, request ID, time); `set_article_correction` writes it in the same transaction. RLS on, no application role can read it.
- Tests: `supabase/tests/094_body_validator_parity.test.sql` (both validators through one table of cases plus spot checks); assertions added to `089_article_corrections.test.sql`; eight multibyte, boundary and edge-space cases added to the shared TypeScript and SQL corpus (`draft-cases.json`) and new contract unit tests.
- **Not applied to the hosted database.** Both migrations are new files only. Apply with `pnpm supabase db push --dry-run`, then `pnpm supabase db push`, before or with the deploy; neither is needed by new application code.

### Operations in code (R-14 part, R-23 part)

- `GET /api/health` (and HEAD): 200 when the app can read `sections`, 503 otherwise, no data, no secret, no-store.
- A refused scheduled job logs one line saying whether the secret was missing or short, or the request did not carry it; startup logs a warning (and still starts) when production has no usable `CRON_SECRET`.
- Link prefetch is off on all public links. Measured on a production build against the local demo data: homepage load plus scrolling went from 76 to 38 total requests on desktop (39 to 0 `?_rsc=` background requests) and 63 to 33 on a phone viewport.

### Reliability and maintainability (R-25, R-32, R-33 part, R-24 part)

- Load-more archive component is keyed by archive and cursor (no stale batches after "Newest articles"); after a failed load its link says "Open next page".
- Draft load failures keep their cause and log the article ID and reason (no content); the unused `getDraftDetail` wrapper is removed.
- Upload JSON is parsed after the status check; one shared module holds the About image and profile photo size limits; `FormData` cast removed from route transitions; deep relative imports in `draft-form.tsx` replaced by aliases; `labelFor` no longer exported.
- Sideways homepage rows have room inside the scroller so focus rings are not clipped (checked visually on a 390 px screenshot); the moderation disclosure has a 44 px tap target on touch devices; icon tooltips wrap at 14 rem and Escape hides them.

## Not done, and why

| ID                                 | What                                                                                                                                                                                                                               | Why                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R-01 (setting)                     | `foundation` as a required status check on `main`                                                                                                                                                                                  | A GitHub setting, and it would block merges until the new workflow is green. After this work merges and `main` is green: `gh api -X PUT repos/the-gavel-bc/the-gavel/branches/main/protection/required_status_checks -f strict=false -f 'contexts[]=foundation'` (check the existing protection settings first; the PUT replaces the list). |
| R-02, R-09, R-30 (dashboard facts) | Backups and PITR state, Vercel environment scopes, fork protection, function region, hosted auth settings, rehearsing the two runbooks                                                                                             | Only the Supabase, Vercel and GitHub dashboards can show or change them. Recorded as `[TODO]` markers in `docs/deployment.md` and the runbooks.                                                                                                                                                                                             |
| R-14 (monitor)                     | An external uptime monitor and alerting                                                                                                                                                                                            | A new external service; `/api/health` is ready for one.                                                                                                                                                                                                                                                                                     |
| R-23 (cookie)                      | Skipping the `/api/session/desk` request for anonymous visitors                                                                                                                                                                    | A hint cookie touches the authentication model.                                                                                                                                                                                                                                                                                             |
| R-35                               | Dropping `public.import_demo_article` and its ledger                                                                                                                                                                               | Destructive migration; only a dated note was added to ADR 0015.                                                                                                                                                                                                                                                                             |
| R-37, R-38                         | Review-queue "N of M" and the submit-authority parity                                                                                                                                                                              | Product decisions; recorded in `DEFERRED.md`.                                                                                                                                                                                                                                                                                               |
| R-19 (SQL)                         | Mapping `check_violation` to `invalid_input` in `set_article_correction`                                                                                                                                                           | The server-action trim removes the realistic cause; a migration to redefine the function for a rare second path was not worth the risk.                                                                                                                                                                                                     |
| R-06, R-07, R-24 (rest)            | Popover and tooltip behavior inside `overflow: hidden` cards and on phones, touch labels for icon-only actions, homepage-curation focus after remove, dashboard phone header (name and chip overflow cue)                          | Need a phone, a screen reader or design choices; tested only in unit tests.                                                                                                                                                                                                                                                                 |
| R-10 (rest)                        | Restructuring desktop-only shared-record specs into a serial project                                                                                                                                                               | They already avoid parallel conflicts by running on desktop only; documented in `docs/testing.md`.                                                                                                                                                                                                                                          |
| R-11 (rest)                        | Role-journey and browser tests for moderation, a Playwright suggestions test, the admin-versus-public automatic-slot comparison, action-layer denial tests for moderation, tests for `scripts/demo-import/import.mjs`              | Component and route tests were added instead; the rest is still open.                                                                                                                                                                                                                                                                       |
| R-28 (rest)                        | Search parity scripts in CI                                                                                                                                                                                                        | Hard-wired to disposable projects (C-26).                                                                                                                                                                                                                                                                                                   |
| R-31, R-33 (rest)                  | `draft-form.tsx` lock predicates, splitting `draft-contract.ts`, redundant casts, the back-link module state, the preview object URL created in render, moving the auto-confirm test double and the `node:fs` fixture out of `src` | Larger refactors of parity-critical or widely mocked code, or blocked by the `react-hooks/set-state-in-effect` lint rule; C-35 overlap.                                                                                                                                                                                                     |

## Verification (commands actually run)

On `main`'s working tree, Node 22:

- `pnpm format:check`: pass. `pnpm lint`: pass. `pnpm typecheck`: pass. `pnpm db:types:check`: pass (against a freshly reset local stack).
- `pnpm test` (Vitest): 207 files, 1,459 tests, all pass (was 201 files, 1,420 tests).
- `pnpm build`: pass (production build against the local demo database).
- Database tests: `supabase db reset` then `supabase test db` on a fresh local stack with both new migrations: 105 files, 2,883 tests, all pass.
- `pnpm test:draft-contract` (TypeScript against SQL parity, 236 cases including the new ones), `pnpm test:draft-editor` (14) and `pnpm test:draft-concurrency` (87): pass. The first two hard-code the container name, so they were run once with it temporarily pointed at the fresh stack and the files restored.
- Playwright: full suite on a fresh local stack in CI mode (flaky retries count as failures): 219 passed, 3 skipped by design, 2 failed. Both failures were the editor role journey (desktop and mobile), whose spec found the correction field by its old accessible name; I updated the spec to the new label ("Correction text") and reran `e2e/roles` in CI mode: 8 passed. The whole suite was not rerun after that one-line spec change.
- `pnpm audit`: not rerun (no dependency changes).
- Not run: `pnpm supabase db lint`, `pnpm test:search-index`, `pnpm test:public-search` (disposable projects), anything against the hosted Supabase or Vercel except one read-only SQL count.

## Remaining limitations and new risks

- The five-minute window for hidden profile photos (see Decisions).
- `failOnFlakyTests` can turn a previously hidden flaky spec into a red CI run; that is the intent, but the first red run after merge may need a fix.
- Prefetch off means the first click on a public link waits for the page instead of using a prefetched one.
- New public URL: `/api/health` (disallowed in `robots.txt` with the rest of `/api/`).
- The two migrations are unapplied on the hosted database.
- Image popover, tooltips and the phone sheet were not verified on a physical phone or with a screen reader.
- Nothing was committed when this report was written; the work was later delivered in small pull requests (see [FINAL-IMPLEMENTATION-REPORT-2026-11-28.md](FINAL-IMPLEMENTATION-REPORT-2026-11-28.md)). The working tree then held all batches together (about 90 modified and 20 new files); the plan's batch groupings map to path groups listed in the plan, with overlap in `draft-contract.ts` (Batches 2 and 5) and `docs/security-and-permissions.md` and `docs/api-contracts.md` (Batches 1, 4 and the final docs pass).
