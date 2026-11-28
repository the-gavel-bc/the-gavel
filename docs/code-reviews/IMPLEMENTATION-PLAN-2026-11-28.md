# Implementation plan: full codebase review (2026-11-28)

Companion to [REVIEW-REPORT-2026-11-28.md](REVIEW-REPORT-2026-11-28.md). A proposal: nothing is approved or implemented. Respect AGENTS.md: authentication model, public URLs, content lifecycle, destructive migrations, new external services and MVP scope need discussion first; those items are in Batch 6.

## Priorities

- **P0 critical:** none.
- **P1 high:** none. (OPS-001 was claimed High and verified as a Medium process gap.)
- **P2 medium:** OPS-001, LOGIC-001, UX-002, UX-004, UX-001, TEST-002, TEST-004, TEST-005, OPS-002, OPS-003, PERF-003, ARCH-001, ARCH-002, QUAL-001, QUAL-002.
- **P3 low:** the 40 Low findings in the report.
- **P4 informational:** SEC-005, PERF-007, LOGIC-006.

## Before anything else (owner actions, no code)

1. Decide the correction-history policy (Batch 5): keep the cascade or keep history after article deletion, and per-actor request ID. The migration is unapplied, so amending it is cheaper than a follow-up.
2. Apply the two 20261128 migrations to hosted (`pnpm supabase db push --dry-run`, then `pnpm supabase db push`) only after item 1 is settled, then record the hosted head.
3. Commit the uncommitted 2026-11-27 work (including `.github/dependabot.yml`, OPS-004) through the normal PR flow, split as you prefer.

## Batches

Two writers never touch the same files; overlap is listed. The project prefers the main checkout and no stacked PRs, so run these one at a time.

### Batch 1: Release process and observability (OPS-001, OPS-002, OPS-003, OPS-005, OPS-007, QUAL-006, LOGIC-004)

- Files: `docs/deployment.md` (hosted-migration-state table, checklist, service-role callers), `docs/decisions/README.md` and ADR 0004, `docs/security-and-permissions.md:372`, `docs/api-contracts.md:261`, `article-correction-actions.ts` (log the SQLSTATE) plus its test.
- Region: record the dashboard value; only change `vercel.json` after the owner confirms the region code.
- Tests: Vitest for the log call (no correction text in the log).
- Risk: low. Overlap: `docs/deployment.md` and `docs/security-and-permissions.md` with Batches 2 and 3; do this batch first.

### Batch 2: Public routes and search (SEC-001, SEC-002/PERF-001, SEC-003, LOGIC-001, LOGIC-002, LOGIC-003, PERF-004, PERF-006)

- Files: profile photo and About image routes (allow exactly one numeric `v`), health route, new forward migration for suggestions eligibility, `get_public_article` name stripping and the blank-text checks (explicit whitespace set), article page data loading, archive-more action.
- Tests: route tests (junk query 404, `?v=` 200, RPC not called), pgTAP (inactive section and owner in suggestions, NBSP-only text, anon RPC has no `name`), Vitest for concurrent context reads.
- Risks: new migrations (additive `create or replace`); apply with the existing two. Changing the resize-gate behaviour (queue or serve original) is a design choice: do the query-string and health items first and decide PERF-001 separately.
- Overlap: none with Batch 3; PERF-001 re-opens C-24.

### Batch 3: Dashboard accessibility (UX-001 to UX-009)

- Files: `dashboard/error.tsx` and `article-list-error.tsx`, `confirm-dialog.module.css`, `use-confirm.tsx` (focus fallback), homepage `story-card.tsx`/`story-library.tsx`/`homepage-editor.tsx`, `archive-more.tsx` message, `dashboard-nav.tsx` (watch e2e selectors for "Administration"), `article-body.tsx`, `icon-button.tsx`, optionally `draft-navigation-guard.tsx` (medium; C-31).
- Tests: component tests for each; a Playwright 320x480 check for the dialog; keyboard pass with a screen reader on the homepage editor (owner or reviewer with VoiceOver).
- Risks: nav label change touches role specs; the homepage focus work is the hotspot, one writer.

### Batch 4: Tests (TEST-002 to TEST-009, QUAL-012, ARCH-008)

- Files: `085_profile_moderation.test.sql`, cron route tests (two files), a `vercel.json` wiring test, the two parity script tests (`GAVEL_DB_CONTAINER` default), sign-in action test, taxonomy and profile page denial tests, CSP spec wait, startup and draft-command assertions.
- Mobile admin specs (TEST-007) need a serial project: do last or skip.
- Risk: none for product code. Overlap: `startup.test.ts` (Batch 1 does not touch it).

### Batch 5: Correction history and validators (needs your decision first)

- HIST: amend `20261128020000` before it is applied (policy from "Before anything else"), add pgTAP in `087` and `030`, align the correction length counting (LOGIC-005).
- ARCH-001: one source of truth for the stored and write validators (new migration, generator or shared body) with the hosted-count rule in the migration header; extend `094`.
- ARCH-005, ARCH-006: shared permission matrix and error-code table.
- Risks: validator changes are parity-critical; run pgTAP, `test:draft-contract`, `test:draft-editor` and `test:draft-concurrency` on a fresh stack. Overlap: `draft-contract.ts`, `draft-cases.json`.

### Batch 6: Needs discussion before any code

- ARCH-002 capacity model and any short public data cache (changes takedown latency).
- PERF-003 admin search RPC (new definer surface) and PERF-005 combobox (measure first).
- PERF-002 lane lock redesign (measure first; ADR 0011 is deliberate).
- ARCH-007 drop the demo import function (destructive migration, R-35).
- QUAL-010 palette unification (visual change; owner decision on brand colour).
- QUAL-004 nullable RPC signature alignment (migration plus regenerated types).
- TEST-010 and TEST-007 (browser infrastructure).

### Batch 7: Maintainability (P3)

- QUAL-001 then QUAL-002 (one writer; `draft-body-image-control.tsx` and `article-media.tsx` are the hotspots), QUAL-003 cursor envelope, QUAL-005 test import, QUAL-007 dead code, QUAL-008 route helper, QUAL-009 header constants, QUAL-011 renames and aliases (mechanical; low-cost model).
- Run as small, independently reviewable slices; QUAL-001 has high regression risk on reservation and cleanup state.

### P4 notes

- SEC-005: runtime check on a production build (request with `next-router-prefetch: 1`).
- PERF-007, LOGIC-006: act only if measured or wanted.

## Dependencies and order

1. Owner decisions (history policy), then Batch 5's HIST part, then apply migrations.
2. Batch 1 first (docs overlap), then Batches 2, 3 and 4 in any order (disjoint files).
3. Batch 7 last; QUAL-001 before QUAL-002.

## Verification for each batch

Typecheck, lint, format check, `pnpm test`, `pnpm db:types:check` (migrations only), pgTAP on a fresh database for SQL batches, the affected Playwright specs, then the CI run on the PR. Report only checks that ran.
