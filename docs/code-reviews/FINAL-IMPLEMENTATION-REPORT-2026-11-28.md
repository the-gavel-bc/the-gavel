# Final implementation report: full codebase review (2026-11-28)

Source: [REVIEW-REPORT-2026-11-28.md](REVIEW-REPORT-2026-11-28.md) and [IMPLEMENTATION-PLAN-2026-11-28.md](IMPLEMENTATION-PLAN-2026-11-28.md). The work was done in the main checkout's working tree on `main` at `a05d5f2`, and was delivered as seven small pull requests (the first attempt, one 11,620-line commit, was closed for breaking the 300-line commit target in `docs/git-github.md`). The owner applied the six new migrations (20261128010000 to 20261128060000) to hosted Supabase on 2026-11-28 after a dry run; Vercel and other hosted settings were not changed.

Verification: see section below.

This file carries a date because `FINAL-IMPLEMENTATION-REPORT.md` still holds the earlier media review.

## Status by finding

Done means the change is in the working tree. It does not mean it has run in a browser or against hosted services.

### Done

- OPS-001: the deployment document has a hosted-migration-state table and a release checklist. The hosted migrations are still not applied.
- OPS-002: the correction action's database-error path now logs, per the plan (SQLSTATE only, never the text).
- OPS-003: documented only. The function region is unrecorded and `vercel.json` is unchanged.
- OPS-005: the ADR index no longer lists ADR 0005 as Accepted.
- OPS-007: done together with OPS-001 (hosted-migration-state table and checklist).
- LOGIC-001: suggestions return only homepage-eligible articles (`20261128030000`).
- LOGIC-002: the public article read strips image `name` at every depth in SQL (`20261128040000`).
- LOGIC-003: the SQL gates use one explicit Unicode space set (`20261128050000`). The web layer already blocked it. The table CHECK constraints on `article_main_images` still use `[[:space:]]`.
- LOGIC-004: the security document now states the five-minute cache bound for profile photos.
- LOGIC-005 / ARCH-004: correction length counting aligned with SQL code points.
- LOGIC-006: done per the plan (footer year versus the site clock).
- UX-001 to UX-009: dashboard keyboard and small-screen fixes (homepage focus, generic error boundary, dialog scrolling and focus return, labelled nav groups, new-tab notice, tooltip Escape, in-page leave confirmation). UX-009 uses cancel then re-click or `requestSubmit` in the browser specs. Playwright was not run, so the edited specs are unverified. UX-004 and UX-008 need a look in a running browser.
- SEC-001: photo and About image routes accept only an empty query or one digits-only `v`, else 404 before any database call.
- SEC-002 / PERF-001: a resize request waits up to 2 seconds for a slot, then gets 503. Serving the original instead was rejected because it can be 10 MB.
- SEC-003 / OPS-006: `/api/health` is `public, s-maxage=10` on 200 and no-store on 503.
- HIST (SEC-004, ARCH-003, TEST-001): migration `20261128020000` was amended before it was applied anywhere: no foreign key on `article_id` (history survives deletion), unique per (`actor_user_id`, `request_id`).
- TEST-002, TEST-003, TEST-004, TEST-006, TEST-008, TEST-009: tests added or tightened; TEST-004 is the `vercel.json` cron wiring test (`src/app/api/internal/vercel-cron.test.ts`).
- TEST-005 / ARCH-008: done; parity scripts honour `GAVEL_DB_CONTAINER` and pgTAP 094 asserts structural parity.
- QUAL-001: the duplicated upload flow is shared in `post-reserved-upload.ts`.
- QUAL-003: one shared cursor envelope decoder.
- QUAL-005: the shared test no longer imports a backend test client; the import-boundary check treats `*-test-client.ts` as a fixture.
- QUAL-006: documentation fix done.
- QUAL-007: dead code handled per the plan.
- QUAL-008: shared `serve-stored-image.ts` for the photo and About image routes.
- QUAL-009: `NO_STORE` lives in `cache-control`.
- QUAL-011: six backend action modules renamed to `*-actions.ts`; deep relative imports use the `@/` alias.
- QUAL-012: assertions tightened per the plan.
- PERF-003: administrator title search is a checked RPC with a trigram index (`20261128060000`). Not measured at 50,000 rows. Searches under 3 characters still scan.
- PERF-004: the public article read returns `owner.photoUpdatedAt`, so the page needs no second read for the photo URL.
- PERF-006: archive "Load more" makes one RPC call; an unknown slug returns an empty page.
- ARCH-002: capacity section documented. The numbers are `[TODO]`.
- ARCH-006: error codes come from one code table and a derived union.

### Partly done

- QUAL-002: `DraftBodyImageControl` is split into `use-body-image-upload.ts` and `draft-body-image-settings.tsx`. `ArticleMedia` is not split.
- ARCH-001: the two body validators are not unified, because their behaviour differs. The difference is documented and parity cases were added (pgTAP 094).
- TEST-007: not done; needs a decision on running admin specs on the mobile project.
- TEST-010: not done; needs infrastructure and Google sign-in.

### Not done

- ARCH-005: no shared TypeScript/SQL case table for article authority.
- ARCH-007: destructive migration; needs the owner.
- QUAL-004: needs a migration plus type changes.
- QUAL-010: owner decision on the two palettes.
- PERF-002: measure first (deliberate admission control, ADR 0011).
- PERF-005: measure first.
- PERF-007: measure first.
- SEC-005: needs a runtime check of prefetch responses.
- OPS-004: `.github/dependabot.yml` is still untracked; an owner action (below).

## Owner actions

1. Review the six migrations 20261128010000 to 20261128060000, then apply them to hosted Supabase, dry run first.
2. Commit `.github/dependabot.yml`.
3. Record the dashboard facts (function region and similar) that are still unrecorded.
4. Make the CI check a required status check.
5. Set up an uptime monitor on `/api/health`.

## Verification (commands actually run)

On `main`'s working tree, Node 22.20.0, commands actually run:

- `pnpm format:check`, `pnpm typecheck`, `pnpm lint`: pass (final run, after the last edit).
- `pnpm test` (Vitest): 213 files, 1,509 tests, all pass. One earlier full run had one failure in `src/app/(dashboard)/dashboard/articles/[id]/page.test.tsx` (Tiptap textbox not found under load); that file passed alone twice and the next full run passed completely, so treat it as a load-sensitive test to watch.
- Database: `supabase db reset` then `supabase test db` on the local stack with all six new migrations: 107 files, 2,969 tests, pass (run by the SQL and title-search work; the later renames and import aliases touch no SQL). `pnpm test:draft-contract` (236) and `pnpm test:draft-editor` (14) pass with `GAVEL_DB_CONTAINER` set. Generated database types were produced against that stack and diffed (no drift); `pnpm db:types:check` itself was not run because it targets the default stack, which is stale.
- Playwright: full suite on the fresh local stack in CI mode (flaky retries count as failures): 223 passed, 3 skipped by design, 0 failed. This ran after all code changes except documentation edits.
- Not run: `pnpm supabase db lint`, `pnpm test:search-index`, `pnpm test:public-search`, `pnpm audit` (no dependency change), anything against hosted Supabase or Vercel, phone and screen-reader checks (UX-001, UX-004, UX-008), a load test at 50,000 rows for PERF-003.
