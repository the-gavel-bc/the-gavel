# Implementation plan: full codebase review (2026-11-27)

Companion to [REVIEW-REPORT-2026-11-27.md](REVIEW-REPORT-2026-11-27.md). Written as a proposal on 2026-11-27; the owner approved every batch on 2026-11-28 and the results are in [FINAL-IMPLEMENTATION-REPORT-2026-11-27.md](FINAL-IMPLEMENTATION-REPORT-2026-11-27.md). Respect AGENTS.md: authentication model, public URLs, content lifecycle, destructive migrations, new external services and MVP scope need discussion before changes; those items are in Batch 6.

## Priorities

- **P0 critical:** none.
- **P1 high:** R-01 (make CI a real gate), R-02 (backups and restore). Both are mostly owner actions plus small workflow or docs changes.
- **P2 medium:** R-03 to R-14.
- **P3 low:** R-15 to R-33.
- **P4 informational:** R-34 to R-39 (notes and deferrals; no code unless the owner chooses).

## Batches

Order is by value and independence. Two writers never touch the same files; the overlap column says what to sequence.

### Batch 1: Public image routes and quota (R-03, R-04, parts of R-11)
- Decision needed first: the 5-minute takedown bound now applies to profile photos and the About image (Decision challenge 2). Optional: reconsider ETag/304 (Decision challenge 1) as a later batch.
- Files: `src/app/api/public/profiles/[slug]/photo/route.ts`, `src/app/api/public/site/about-image/route.ts`, `src/app/api/public/articles/[articleId]/media/[assetId]/route.ts`, `src/backend/public-media/resize-public-image.ts` (optional gate), their route tests, `docs/security-and-permissions.md` (lines ~306-360), `docs/api-contracts.md`.
- Steps: header change on 200 only; 404 for any query except empty or one allowed `w`; reuse the processing gate on resize; add `route.test.ts` for About image; add resize failure, HEAD and bad-`w` cases; check the owner photo URL carries `?v=`.
- Tests: route unit tests (headers, 404, no Storage read for junk queries, 503 under the gate); production check afterwards: `curl -sI` twice shows `x-vercel-cache: HIT`.
- Risks: takedown latency up to 5 minutes; tracking parameters on image URLs now 404.
- Overlap: none with other batches.

### Batch 2: Editor and moderation safety (R-05, R-15, R-16, R-17, R-18, R-19)
- Files: `draft-body-image-control.tsx` (+ test), `use-confirm.tsx` (+ tests; shared by many callers), `profile-moderation.tsx` (+ test), `article-correction-actions.ts` (+ test), `public-article.ts` (+ test), `draft-contract.ts` (`scalar()` well-formedness).
- Steps: cancel handling for Replace; focus trap via native `<dialog>` or `inert`; confirm before Clear biography and Reset name (skip on retry path); strip `attrs.name` from public content; code-point truncation plus well-formed check; trim correction before sending.
- Tests: one per finding (listed in the report); run every confirm-dependent test file and the editor browser specs.
- Overlap: R-18 touches `draft-contract.ts`; Batch 5 touches its tests and `draft-cases.json`. Do Batch 2 first, or fold R-18's contract change into Batch 5.

### Batch 3: CI and test hygiene (R-01 workflow parts, R-10, R-11 rest, R-13, R-28, R-29)
- Files: `.github/workflows/ci.yml`, `playwright.config.ts`, `e2e/global-setup/global-setup.ts`, `e2e/public-search/public-search.spec.ts`, homepage, site and deletion specs, `.github/dependabot.yml` (new), `.gitignore`, `eslint.config.mjs`, `docs/testing.md`, `docs/git-github.md`, new tests listed in R-11.
- Steps: fail on flaky results; `cancel-in-progress` for pull requests only; preflight for a fresh database; serial project for shared-state specs; request counting instead of the 1.2 s sleep; add the two search parity scripts to CI; Dependabot config; ignore scratch paths and exclude reproductions from lint.
- Owner action (not code): add `foundation` as a required status check on `main` once the run is green (it is, at `a05d5f2`).
- Tests: the CI run itself; `--repeat-each=5` on the changed specs.
- Risks: CI time; a required check can block merges if Actions is unavailable.
- Overlap: `public-search.spec.ts` is also touched by Batch 1 only if suggestions tests are added; keep suggestions route tests in Batch 1's test files.

### Batch 4: Documentation and release process (R-08, R-09 recording, R-14 docs part, R-26, R-27, R-02 runbooks)
- Files: `STATUS.md`, `docs/deployment.md`, `docs/api-contracts.md`, `docs/architecture.md`, `docs/data-model.md`, `docs/testing.md`, `docs/development-workflow.md`, `docs/runbooks/` (rollback, restore, demo-import pre-check, post-deploy smoke), ADR 0015 removal note, lock-order list (R-39).
- Owner actions that unlock content: Supabase plan and PITR state; Vercel environment scope, region and fork protection; hosted auth settings.
- Tests: none; links checked by reading.
- Overlap: `docs/security-and-permissions.md` is edited in Batch 1; sequence Batch 1 before the docs pass.

### Batch 5: Validator parity (R-20, plus TEST-002 cases, R-12 process note)
- Files: `supabase/tests/` (new parity pgTAP), `draft-test-cases.ts`, `draft-cases.json`, then only if the evidence calls for it a new migration aligning the stored-content edge check.
- Steps: parity test and a read-only query for stored bodies with edge NBSP first; decide on the migration from the result; follow the hosted rollout order in `docs/deployment.md` (migration is behavior-preserving for new data).
- Risks: stricter publish gate for legacy rows; security-definer functions on hosted DB.
- Overlap: after Batch 2.

### Batch 6: Needs discussion before any code
- R-22 correction history (schema or audit contract change).
- R-21 imported articles with no photo (check the count with a read-only query, then runbook or admin workflow).
- R-14 `/api/health` and external monitoring (new external service).
- R-23 desk marker cookie (authentication model); only prefetch measurement is free to do now.
- R-35 removing the demo import machinery (destructive migration).
- R-37 review queue cap and imported drafts; R-38 submit authority wording.
- Decision challenge 1 (ETag/304 on public media).

### Batch 7 (P3 polish): accessibility and quality
- R-06, R-07 (needs runtime checks on a phone and with a screen reader), R-24, R-25, R-30 checks, R-31, R-32, R-33.
- Run as small, independently reviewable slices; `draft-form.tsx` and the image control are the overlap hotspots, so one writer at a time (R-31 together with deferred C-35).

## Dependencies and ordering

1. Owner decisions first: takedown window (Batch 1), then everything else can proceed in parallel except where the overlap notes say otherwise.
2. Batch 1, Batch 3 and Batch 4 touch disjoint files and can run in parallel worktrees (the project prefers the main checkout and no stacked PRs, so run them as sequential small PRs unless you say otherwise).
3. Batch 2 before Batch 5.
4. Batch 7 last.

## Verification for each batch
Typecheck, lint, format check, `pnpm test`, `pnpm db:types:check` (migrations only), relevant pgTAP (`pnpm test:db` on a fresh database) and Playwright specs, then the CI run on the PR. Report only checks that actually ran.
