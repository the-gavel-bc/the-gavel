# Review overview (shared by all reviewers)

Run date: 2026-11-27. Code: `main` at `a05d5f2` (PRs #170 to #177 merged). Previous comprehensive review: 2026-11-20 (see `docs/code-reviews/COMBINED-REVIEW-REPORT.md`, `DEFERRED.md`). About 400 files changed since then, so **prioritize code changed since 2026-11-20** (`git log --since=2026-11-20 --format=%h main`, `git diff 118258c..main --stat`), but report any serious older issue you meet.

## Stack and shape
Next.js 16.4 (App Router, server actions), React 19, Supabase (Postgres RLS, security-definer RPCs with empty `search_path`, Storage), Tiptap 3.32 editor, Vercel hosting (Fluid compute, cron jobs in `vercel.json`), nonce CSP in `src/proxy.ts`. Public reader pages are `force-dynamic`. Two validators guard article body JSON: TypeScript (`src/shared/articles/draft-contract/draft-contract.ts`) and SQL (`private.is_valid_draft_document_for_write` / `private.is_valid_draft_document`); keep parity.

## Changes since 2026-11-20 (themes)
Demo article import (migration `20261124030000`, `scripts/demo-import`, 37 articles live); editorial private preview; article corrections; About page image; load-more archives; homepage sideways rows and automatic slots in admin; profile moderation function; keyword search suggestions (`/api/public/search/suggestions`); public images resized on request with `sharp` (ADR 0016); published media info reads for hosted Storage; dependency updates; dashboard back links and icon buttons; body image editing (credit, name, gap cursor, chip placeholder, migration `20261127010000`); compact profile moderation. Production is live on Vercel + hosted Supabase; repo is public; `main` is protected; the CI job is `foundation`.

## Inventories (counts)
- Route handlers (11): `auth/callback`, `api/articles/[id]/media/[assetId]`, three `api/internal/*-cleanup` crons, `api/public/articles/[articleId]/media/[assetId]`, `api/public/profiles/[slug]/photo`, `api/public/search/suggestions`, `api/public/site/about-image`, `api/session/desk`, `sitemap.xml`.
- Pages: 27. Server-action files (24): see `grep -rl "use server" src`. `'use client'` files: 48.
- Migrations: 164; security-definer files: 124; tables with RLS enabled: 43; pgTAP files: 104; Playwright specs: 34; unit test files: 195.
- Non-test source lines: app 2454, backend 5941, frontend 12451, shared 3461.
- Largest files: `draft-form.tsx` 643, `draft-body-image-control.tsx` 563, `article-media.tsx` 503, `draft-contract.ts` 478, `draft-queries.ts` 340, `article-lifecycle-controls.tsx` 316.
- Scripts: ci-supabase, database-types, demo-import, draft-concurrency, draft-contract-check, draft-editor-check, e2e-db-container, import-boundaries, media-cache-backfill, public-search-check, search-index-check, test-support. CI: `.github/workflows/ci.yml`.

## Check results (run by the orchestrator on `main`)
- `pnpm typecheck`: pass. `pnpm format:check`: pass. `pnpm db:types:check`: pass (types match the migrations).
- `pnpm test` (Vitest): 201 files, 1420 tests, all pass.
- `pnpm audit --prod --audit-level=high`: no known vulnerabilities.
- `pnpm lint`: fails only on two untracked local scratch files (`docs/reviews/reproductions/*.cjs`, not in git, not in CI). Tracked code is lint-clean.
- CI on `main` (`a05d5f2`, after #177): success (pgTAP, browser suite, build, audit). Before #174/#177 the pgTAP and browser steps had been red since 2026-11-24 (pgTAP 091/092 fixtures; stale browser specs). Branch protection on `main`: PR required, no force-push; `foundation` is **not yet** a required status check.
- Not run here: pgTAP locally in full, Playwright locally in full (both ran in CI), `pnpm build`.

## Known decisions and deferrals (do not re-report; raise a DECISION-CHALLENGE once if you disagree)
- ADRs 0001 to 0016 in `docs/decisions/`. Open items the owner already deferred are in `docs/code-reviews/DEFERRED.md` (Google `hd` claim, session-desk rate limit at platform, nav after role change, ETag/304 on public media, query-plan measurements, lock-order docs, etc.). Read it first.
- Owner actions still open (not code): confirm Vercel Git Fork Protection and `CRON_SECRET`; set homepage picks; production domain. The old domain `bcgavel.com` was disconnected from Vercel.
- Vercel free tier is at about 75% of its CDN request allowance (mostly old WordPress URL traffic that is now gone); keep CDN request count in mind for performance and cost findings.
- Project rules: `AGENTS.md` (discuss first: auth model, public URLs, content lifecycle, destructive migrations, new external services, MVP scope).

## Reviewer reminders
Read `docs/code-reviews/REPORT-FORMAT.md` first. Read-only, at most about 20 findings, at most about 60 files, evidence with `path:line`, label confidence, list `Handoffs`, `Decision challenges` and `Not examined`. Return the report as your final message.
