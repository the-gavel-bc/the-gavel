# Review report: full codebase (2026-11-27)

Code: `main` at `a05d5f2` (PRs #170 to #177 merged). Eight read-only specialists (security, performance, UI/UX, code quality, testing, architecture, business logic, devops) reviewed the repository with emphasis on the roughly 400 files changed since the 2026-11-20 review. An independent verifier re-checked 12 candidate findings. Raw reports are in `raw/` (architecture, security and performance verbatim; the others condensed, full text in the session transcript).

Status (2026-11-28): the owner approved every finding in every batch. Implementation results are in [FINAL-IMPLEMENTATION-REPORT-2026-11-27.md](FINAL-IMPLEMENTATION-REPORT-2026-11-27.md); the `approval_status` and `implementation_status` lines below record the state when the report was written and are not updated per finding.

This file is named with a date because `REVIEW-REPORT.md` and `IMPLEMENTATION-PLAN.md` already hold the 2026-11 media review, which other documents link to. See [IMPLEMENTATION-PLAN-2026-11-27.md](IMPLEMENTATION-PLAN-2026-11-27.md) for the batches.

## Executive summary

- **No Critical findings. Two High, both process rather than code:** CI is not an enforced merge gate, and backups and point-in-time recovery are undecided. Everything else is Medium or lower.
- **Authorization held up.** Security, logic and architecture reviewers all traced role and ownership checks (corrections, editorial preview, profile moderation, import, new migrations) and found them consistent between TypeScript and SQL. Grants and `search_path` on new functions are correct. No open redirect, no inline HTML injection, no committed secrets, nonce CSP and cron authentication are sound, `pnpm audit` is clean.
- **The most repeated finding is cost, not safety.** Four reviewers independently flagged that the profile-photo and About-image routes are uncached, and three that the public image resize route can be made to resize on every request with a junk query string. With the Vercel free tier at about 75% of its CDN request allowance, these are the code changes worth doing first.
- **The test suite was the real operational risk this week.** The browser suite was red on `main` for three days because specs had drifted, and nothing blocked merges. It is green again after #174 and #177. The fix that keeps it from recurring is making `foundation` a required check and failing on flaky retries.
- **Editor and moderation edges:** a cancelled "Replace image" can swap the wrong photo on the next upload; the shared confirm dialog does not trap focus; profile moderation clears a biography with no confirmation.
- **Latent data-contract risks:** two near-identical SQL validators have already drifted on edge whitespace; a long file name with an emoji can wedge a draft; the file name field (meant to be editor-only) is stored in content that the anonymous public RPC returns.

Counts after verification: Critical 0, High 2, Medium 12, Low 19, Informational 6 (39 consolidated findings from about 110 raw ones).

## Verification summary

The verifier confirmed or partly confirmed all 12 items checked. Changes to severity: the uncached image routes are Medium (cost and latency only, not High); the desk-link request is Low (the route already returns early for anonymous visitors); the NBSP validator drift is Low and unproven against real data; the correction-history gap needs a design discussion rather than a quick fix. Findings not checked by the verifier (dashboard-only facts, UI claims marked "Needs runtime check") keep the reviewer's confidence label.

Orchestrator corrections: the devops reviewer suggested `20261127010000` might not be applied to the hosted database. It was applied and checked on 2026-11-27; only `STATUS.md` is stale. Secret scanning and push protection were enabled on 2026-11-26, so OPS-013 is closed for those two settings.

## Findings

Format: ID | severity | confidence | category. approval_status is Pending and implementation_status is Not Started for every finding. Source IDs refer to the raw reports.

### High

**R-01 | High | Medium (dashboard facts unverified) | CI / process.** `foundation` is not a required status check, Playwright retries hide flaky tests, and `cancel-in-progress` also applies to `main` pushes.
- Where: `.github/workflows/ci.yml:3-17`, `:11-14`, `:108`; `playwright.config.ts:12-13`; branch protection (GitHub setting).
- Evidence: pgTAP and browser steps were red 2026-11-24 to 2026-11-27 while PRs merged. A spec that fails twice and passes on retry reports green. A second push to `main` cancels the first run.
- Impact: every other quality gate is advisory; regressions reach production unseen.
- Fix: add `foundation` to required checks (owner action, `main` CI is now green); fail the job on flaky results; restrict `cancel-in-progress` to pull requests; record the check name in `docs/git-github.md`.
- Complexity: Small. Regression risk: Low. Sources: TEST-001, OPS-001, OPS-011, SEC-004.

**R-02 | High (conditional) | Medium | Operations.** Backups and point-in-time recovery are undecided, with no restore runbook, while daily cleanup crons delete media and the demo import ran on live data.
- Where: `docs/deployment.md:66,94,100,128`; `docs/code-reviews/DEFERRED.md` C-29; `docs/runbooks/README.md:15-21`.
- Evidence: the repo never records the Supabase plan or backup state; restore and rollback runbooks are listed as "still to write".
- Impact: permanent loss of articles or media if backups are off or untested. Severity depends on the plan, which only the dashboard shows.
- Fix: record the plan and backup/PITR state; enable PITR if available; write and rehearse a restore into a scratch project; write the Vercel rollback runbook.
- Complexity: Medium. Regression risk: Low. Needs runtime check (Supabase dashboard). Sources: OPS-003, OPS-016.

### Medium

**R-03 | Medium | High (verified) | Performance / cost.** Profile photo and About image routes send `private, no-store`, so each view is a function call plus a hex-encoded database read of up to 1 MiB.
- Where: `src/app/api/public/profiles/[slug]/photo/route.ts:5,38`; `src/app/api/public/site/about-image/route.ts:30`; `docs/security-and-permissions.md:358-360`.
- Evidence: no ADR requires no-store; article media is cached `public, max-age=300, s-maxage=300`; photo and About URLs already carry `?v=<updated_at>` (`own-profile.ts:44`, `about-image.ts:21`).
- Impact: largest uncached cost on public pages; counts against the CDN quota and Supabase egress; an unauthenticated amplification path.
- Fix: `public, max-age=300, s-maxage=300` on 200 responses only, errors stay no-store; record in `security-and-permissions.md` that the 5-minute takedown bound now covers these two routes; check the owner photo URL at `public-article.ts:101` also carries `?v=`.
- Test: route tests assert the header on 200 and no-store on 404/503. Complexity: Small. Regression risk: Low (a hidden profile or removed photo can show for up to 5 minutes). Sources: SEC-001, PERF-001, ARCH-001, OPS-004, TEST-006.

**R-04 | Medium | High (verified) | Performance / security.** The public image resize route ignores unknown query parameters but each distinct query string is a new CDN key, and each miss runs a Storage download, hash and sharp resize with no concurrency gate.
- Where: `src/app/api/public/articles/[articleId]/media/[assetId]/route.ts:20-43`; `src/backend/public-media/resize-public-image.ts:11-21`.
- Evidence: all callers use a bare URL or a single `?w=` (`public-image.ts`, `story-image.tsx:23`, `public-metadata.ts:89`, `published-edit.spec.ts`); the upload and profile paths use `acquireImageProcessing`, this route does not.
- Impact: CPU, memory and egress exhaustion by anyone with a published image URL; ties to deferred C-14.
- Fix: return 404 with no-store unless the query is empty or exactly one `w` of 480, 960 or 1600; add a test (`?w=480&x=1` is 404 and never reads Storage); gate the resize with the existing processing gate as a second step.
- Complexity: Small. Regression risk: Low (URLs with appended tracking parameters will 404). Sources: SEC-002, PERF-003, OPS-005, TEST-007.

**R-05 | Medium | High | Editor.** A cancelled "Replace image" leaves state set, so the next toolbar upload silently swaps the old photo instead of inserting.
- Where: `draft-body-image-control.tsx:~513,~429,~250-262`; toolbar button `draft-editor.tsx:183`. Verified.
- Impact: wrong photo replaced in an unsaved draft; recovery by undo only.
- Fix: clear `replacing` on the input's native `cancel` event (via a ref) or whenever the toolbar opens the picker. Test: Replace, cancel, toolbar insert. Complexity: Small. Regression risk: Low. Source: UX-001.

**R-06 | Medium | Medium | Editor accessibility.** The image settings popover is a dialog that never takes focus; Escape works only inside it; on phones the 70dvh sheet can cover the image and the keyboard.
- Where: `draft-body-image-control.tsx:491-503,155-159`; `draft-body-image-control.module.css` (max-width 40rem rule); `draft-editor.tsx:193`.
- Fix: handle Escape at editor level while settings are open; announce opening in the status line; cap the sheet near 50dvh and scroll the focused field into view. Needs runtime check on a phone. Complexity: Medium. Regression risk: Medium. Sources: UX-003, UX-004.

**R-07 | Medium | Medium | UI accessibility.** Icon tooltips are clipped by `overflow: hidden` cards and scroll containers, are not wrapped, not dismissible (WCAG 1.4.13), and are hidden on touch, leaving edit and delete icons unlabeled for touch users.
- Where: `icon-button.module.css:9-36`; `homepage-editor.module.css:60-83,227`; `draft-body-image-control.module.css`; `article-row-actions.tsx:134-166`.
- Fix: wrap with a max width, flip below when clipped or render in a popover/portal, Escape dismissal; keep visible text for the main row actions on narrow screens. Needs runtime check. Complexity: Medium. Sources: UX-002, UX-009.

**R-08 | Medium | Medium | Release process.** Hosted migrations are applied by hand and nothing links them to the `main` auto-deploy; `STATUS.md` still says migrations are applied through `20261126020000`.
- Where: `docs/deployment.md:7-8,56,126`; `STATUS.md:4`. The orchestrator confirmed `20261127010000` is applied; the doc is stale.
- Fix now: update `STATUS.md` and add a "check the hosted migration list" step to the release notes. Later, optional: a manual gated workflow that runs `supabase migration list --linked`. Complexity: Small to Medium. Source: OPS-002.

**R-09 | Medium | Low (dashboard unverified) | Operations.** Previews may use production database and service-role secrets; Git Fork Protection, `CRON_SECRET` presence and hosted auth settings are unconfirmed.
- Where: `docs/deployment.md:3,20,23,43`; `vercel.json`; `service.ts:7`.
- Impact: unreviewed PR code could read or write production if secrets are scoped to all environments. Cron routes already refuse non-production.
- Fix (owner, Vercel and Supabase dashboards): scope `SUPABASE_SERVICE_ROLE_KEY` and `CRON_SECRET` to Production only, confirm Git Fork Protection, record the scope matrix and hosted auth settings in `deployment.md` with the date checked. Needs runtime check. Sources: OPS-006, OPS-013, OPS-015.

**R-10 | Medium | High | Testing.** Local test runs need a freshly reset database and nothing fails fast otherwise; three browser specs are desktop-only because of shared state; one spec mutates a global rate-limit counter in parallel; one uses a fixed 1.2 s sleep.
- Where: `docs/testing.md:23`; `e2e/global-setup/global-setup.ts`; `admin-homepage.spec.ts:18,36`; `admin-site-information.spec.ts:15`; `admin-deletion.spec.ts:30`; `public-search.spec.ts:211-230,222`.
- Fix: preflight in global setup that aborts if articles exist ("run `pnpm test:db:clean`"); group shared-state specs serially; replace the sleep with a request count. Complexity: Small to Medium. Sources: TEST-003, TEST-004, TEST-005.

**R-11 | Medium | High | Testing.** Missing tests on new public and moderation paths: About image route (no test file), resize route failure and HEAD branches, suggestions route headers and edge inputs, profile moderation action denials and stale-version handling, body image `credit` and `name` parity cases (TypeScript versus SQL, multibyte and boundary).
- Where: `src/app/api/public/site/about-image/route.ts`; `route.test.ts` for media; `suggestions/route.test.ts`; `profile-moderation-actions.test.ts`; `draft-test-cases.ts:117-135`.
- Fix: add the cases listed in TEST-002, 006, 007, 008, 009. Complexity: Small each. Sources: TEST-002, 006, 007, 008, 009.

**R-12 | Medium | Medium | Database changes.** Constraint swaps in migrations drop and re-add checks in one transaction, so the "not valid then validate" pattern in DEFERRED C-21 gives no lock relief; the tables involved (`audit_events`, `draft_write_receipts`) are unbounded.
- Where: `20261124020000_article_corrections.sql:18-35`; `20261124010000_site_about_image.sql:15-23` (same splice in 13 migrations).
- Impact: write stall during `supabase db push` as tables grow; invisible today.
- Fix: for the next constraint change, add `not valid` in one migration and `validate` in a later one, set `lock_timeout`, and note it in `docs/development-workflow.md`. Complexity: Small (process). Source: ARCH-003.

**R-13 | Medium | High | Dependencies.** No Dependabot or equivalent; several majors are behind (Tiptap 3.35, React 19.3.1, ESLint 10, TypeScript 7, Supabase CLI 3, jsdom 31). Audits are clean today.
- Fix: enable Dependabot security updates and add a weekly grouped `.github/dependabot.yml` (npm and github-actions); review majors separately. Complexity: Small. Source: OPS-010.

**R-14 | Medium | Medium | Operations.** No health endpoint, error tracker or alert path; cron failures and a missing `CRON_SECRET` are visible only in logs (a bad secret returns 401 with no log). `CRON_SECRET` and the service-role key are read via `process.env` outside the env boundary, which `deployment.md:35` overstates.
- Fix: validate `CRON_SECRET` length in production at startup in `getServerEnv`, log one line on cron 401, reword `deployment.md:35` to name the exceptions; a `/api/health` route plus an external monitor is a new external service (needs owner approval). Complexity: Small (validation), Medium (monitoring). Sources: OPS-007, OPS-008.

### Low

**R-15 | Low | High | Editor / accessibility.** The shared confirm dialog has `aria-modal` but no focus trap or inert background; Tab reaches the page behind. Verified. Where: `use-confirm.tsx:67-137`. Fix: native `<dialog>.showModal()` or inert siblings; run all confirm tests. Source: UX-005.

**R-16 | Low | High | Moderation.** Profile moderation applies Clear biography, Reset display name and Hide page with no confirmation naming the person. Verified. Where: `profile-moderation.tsx:40-125`. Fix: confirm only when Clear biography or Reset name is checked; skip the confirm on the pending-retry path to keep the same request ID. Source: UX-006.

**R-17 | Low | Medium | Data contract.** The uploaded file name (`attrs.name`, documented as editor-only) is stored in article content that the anonymous public RPC returns. It does not reach the HTML or client bundle (verified). Where: `20261109020000_public_article_detail.sql:~85`; `public-article.ts:41`. Fix: strip `name` from parsed public content in TypeScript; check editor round trips. Source: SEC-003.

**R-18 | Low | Medium | Data contract.** A file name sliced at 200 UTF-16 units can leave a lone surrogate that Postgres jsonb rejects, so every later save fails until the image is removed. Verified. Where: `draft-body-image-control.tsx:44-50`; `draft-contract.ts:139-147`. Fix: truncate with `Array.from(...)`; reject non-well-formed strings in `scalar()`. Sources: LOGIC-003, QUAL-003.

**R-19 | Low | Medium | Data contract.** A correction ending in a Unicode space that JavaScript `trim()` removes but SQL `btrim` does not passes validation then fails the table check, returning "unavailable", so retry never works. Verified. Where: `article-correction-actions.ts:35-46,69-74`; `20261124020000_article_corrections.sql:13,179,226`. Fix: send `correction.trim()`; optionally map `check_violation` to `invalid_input`. Source: LOGIC-002.

**R-20 | Low | Medium | Data contract.** The two SQL body validators are 95% duplicate and have drifted: the stored-content validator uses `[[:space:]]` edge checks, the write validator and TypeScript an explicit set. A legacy body with an edge NBSP could pass the publish gate yet be unopenable in the editor. Plausible only with legacy data that the write validator now blocks; hosted data not checked.
- Where: `20261127010000_body_image_credit_name.sql:6-106,108-205`.
- Fix: first a pgTAP parity test running one fixture corpus through both functions, plus a read-only query for stored bodies with edge NBSP; only then a migration that aligns the edge check. Complexity: Medium. Regression risk: Medium. Sources: QUAL-001, QUAL-002, ARCH-006, TEST-002.

**R-21 | Low | Medium | Data / editorial.** Imported published articles with no main photo cannot be restored after archive and fail body edits until a photo is added (`is_publication_ready` requires one). Verified as a workflow gap, demo data only; how many of the 37 lack a photo is unknown. Where: `import.mjs:103-139`; `20261124030000_demo_article_import.sql:180`; `20261122030000_editorial_retryable.sql:282,396`. Fix: runbook note and a pre-check query now; do not weaken `is_publication_ready`. Source: LOGIC-001.

**R-22 | Low | High | Editorial integrity.** Correction history is not kept: `set_article_correction` overwrites the text in place and the audit event carries no text. Verified. Where: `20261124020000_article_corrections.sql:211-221`. Fix: an append-only history table or audit detail (schema or audit-contract change, so discuss first). Needs a design decision. Source: ARCH-002.

**R-23 | Low | Low | Performance.** Every anonymous page load also requests `/api/session/desk` (a tiny function call that exits early with no cookie); 44 public `<Link>`s prefetch by default (not measured). Where: `desk-link.tsx:23-37`; `reader-navigation.tsx:225`; `src/proxy.ts:44-49`. Fix: measure `?_rsc=` request counts in a production build first; then `prefetch={false}` on card and footer links. A marker cookie to skip the desk request touches the authentication model and needs discussion. Sources: PERF-002, PERF-004.

**R-24 | Low | Medium | Accessibility / UX.** Sideways homepage rows can clip the focus ring and give no scroll cue; the moderation summary is about 20 px tall; the correction textarea takes its name from a long hint and its errors are not linked to it; image text errors are generic and unlinked; homepage curation loses focus after remove and move; dashboard phone header hides the signed-in name and nav chips lack an overflow cue; load-more failure keeps its label. Where: `home-section.module.css:42-55`; `admin-members.module.css:246-284`; `article-correction.tsx:100-135`; `draft-body-image-control.tsx:39-40,361-402`; `story-card.tsx:150-211`; `dashboard-shell.module.css:293-322`; `archive-more.tsx:48-131`. Several need runtime checks. Complexity: Small each. Sources: UX-007, 008, 010, 011, 012, 013, 014.

**R-25 | Low | Medium | Reliability.** Load-more archive state may persist across a soft navigation (stale items and cursor after "Newest articles"). Needs runtime check. Where: `archive-grid.tsx:54`; `archive-more.tsx:33-36`. Fix: key the component by href and cursor. Source: LOGIC-004.

**R-26 | Low | Medium | Process / docs.** Documentation drift: `api-contracts.md:279` still says there is no suggestion endpoint; `architecture.md:3,9` call the app future and Tiptap not installed; no mention of `site_about_image` or the resize route; `STATUS.md` migration head; `testing.md` counts; `deployment.md:35`. Fix: a docs-only pass. Sources: ARCH-004, OPS-002, TEST-011.

**R-27 | Low | Medium | Release process.** Local Storage and hosted Storage disagreed on policy operation names (published images served 0 of 230 lookups on hosted while local tests passed); nothing checks it after deploy. Fix: add a post-deploy smoke step (fetch one published image through the public media route) to the release runbook. Source: ARCH-008.

**R-28 | Low | Medium | Testing / CI.** The public-search parity scripts (`test:search-index`, `test:public-search`) are not run in CI (already C-26); `scripts/demo-import/import.mjs` has no tests; the admin automatic-slot preview is not compared with the public homepage. Sources: TEST-010, 011, 012.

**R-29 | Low | High | Repo hygiene.** Untracked screenshots, review drafts and scratch scripts are not ignored and break local `pnpm lint`; screenshots may hold real data. Where: `.gitignore`; `screenshots/`, `docs/code-reviews/raw/`, `docs/reviews/reproductions/*.cjs`, `.claude/launch.json`. Fix: add to `.gitignore` and exclude the scratch scripts from ESLint. Source: OPS-012.

**R-30 | Low | Medium | Operations.** Function region may not match Supabase (`us-west-2`); the parallel-fetch deferral assumed a shared region; `allowBuilds: sharp: false` is undocumented for a runtime dependency. Needs runtime check (Vercel region; a production `?w=` request returns `image/webp`). Sources: OPS-009, OPS-014.

**R-31 | Low | Medium | Maintainability.** `draft-form.tsx` repeats busy and dirty lock predicates in four places with diverging members, and the same fieldset expression three times. Overlaps deferred C-35. Where: `draft-form.tsx:149-157,174-175,226-238,433-437,513-530,596-608`. Fix: compute one `editLocks` and one `fieldsetDisabled` value. Source: QUAL-004.

**R-32 | Low | Medium | Diagnostics.** The draft read path replaces every failure with a generic message and logs nothing, so support cannot tell corrupt rows from outages. Where: `draft-queries.ts:151-153,303,337-339`. Fix: pass `{ cause }` or log `{ articleId, reason }`, keep the public messages. Source: QUAL-005.

**R-33 | Low | High | Maintainability.** Code-quality tail: size and length limits copied across layers; JSON parsed before the status check in two upload paths; object URL created during render; back-link module-level mutable state with no stateful test; dead `getDraftDetail` and `labelFor` export; redundant casts in the validator; `draft-contract.ts` mixes walker and canonicalization (478 lines); unchecked `FormData` cast; deep relative imports; `private, no-store` literal repeated about ten times; `use-confirm.window.ts` auto-confirm double and a `node:fs` fixture inside `src` (boundary exemptions by file name). Sources: QUAL-006 to QUAL-017.

### Informational

**R-34 | Info | High.** Pending owner action list from the devops and security reviews that is not code: confirm Vercel Git Fork Protection and `CRON_SECRET`; record hosted auth settings. (Covered by R-09; listed so it is not lost.)

**R-35 | Info | Medium.** The demo import function (`public.import_demo_article`, service-role only) and its ledger remain in the production schema. Add a dated removal note to ADR 0015; a destructive migration to drop it needs owner approval (AGENTS.md). Source: ARCH-005.

**R-36 | Info | Medium.** Search suggestions scan every published title (`lower(title) !~ '\m…'`) with no index; fine at 5,000 rows, revisit near 50,000 (C-25). They also do not filter on active section and owner like search does; latent because deactivating those is blocked. Sources: ARCH-007, LOGIC-005.

**R-37 | Info | Medium.** The review queue shows the oldest 50 in-review drafts with no "N of M" indicator, and imported drafts enter it as submitted; a larger import could hide real submissions. Product decision. Source: LOGIC-006.

**R-38 | Info | Low.** Submit authority in SQL is wider than the TypeScript capability (any owner role can submit through the RPC); harmless parity gap. Document it or restrict to authors. Source: LOGIC-007.

**R-39 | Info | Medium.** A new advisory-lock key (1124) has no lock-order registry; do the deferred C-16 step (document the order of keys 1106, 1107, 1112, 1124 in `architecture.md`). Source: ARCH-009.

## Decision challenges (for the owner, one time each)

1. **DEFERRED C-24 (no ETag or 304 on public media)**: with `max-age=300, must-revalidate` and no validator, every revisit after five minutes re-downloads each image and counts a CDN request. A SHA-256 ETag with a 304 returned after the authorizing RPC keeps the takedown bound and skips the Storage download and resize. Worth reconsidering while the quota is tight. (Performance.)
2. **Takedown window for the two uncached image routes (R-03)**: the findings assume the approved 5-minute bound from article media extends to profile photos and the About image. This needs an explicit yes, because a hidden profile's photo then stays visible for up to five minutes.
3. **ADR 0015**: the one-time import stays in schema (R-35); the reviewers do not dispute the decision, only the missing removal date.

## Handoffs routed

- Security to performance and architecture: uncached bytea routes (merged into R-03).
- Performance to security: the unauthenticated load-more server action runs archive RPCs; whether those have an admission budget like search was not confirmed. Not examined by anyone; follow up in a later review.
- Business logic to security: imported articles record the importing administrator as publisher, so editors cannot correct or archive them. Not a defect by itself; note for the owner.
- Testing and devops: CI gate and flaky-retry handling (merged into R-01).
- UX to security/QA: the image popover writes `style` through the DOM; confirm it passes under the strict nonce CSP in a Playwright test.

## Not examined by anyone

- Server-action files individually (24; the access pattern was sampled), sign-in, invitation and claim flows, the Google `hd` claim (deferred), the full RLS and grant matrix across all 43 tables (relied on pgTAP 071 and the new migrations).
- Query plans for tag, author and category archives (C-25), dashboard audit queries, bundle sizes, render churn in `draft-form.tsx`.
- Human screen-reader behavior, colour contrast measurements, runtime rendering.
- Hosted GitHub, Vercel and Supabase dashboard settings (backups, regions, environment scopes, fork protection, firewall rules).
- `pnpm build`, pgTAP and Playwright runs by the reviewers (CI ran them green at `a05d5f2`).
- The unauthenticated `archive-more` server action's database admission budget.
