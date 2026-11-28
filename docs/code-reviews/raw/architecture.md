# Raw report: architecture-reviewer (2026-11-27, main a05d5f2)

Saved verbatim as the audit trail. Findings are consolidated in REVIEW-REPORT.md.

ARCH-001 | Medium | High | Confirmed
Title: The About image is read from Postgres on every request and never cached
Where: src/app/api/public/site/about-image/route.ts:12-35; supabase/migrations/20261124010000_site_about_image.sql:90-94; docs/api-contracts.md:249
Problem: Each hit calls `get_public_site_about_image`. PostgREST returns the bytea as hex, so up to 1 MiB becomes a response of about 2 MiB. The route sends `Cache-Control: private, no-store`. Public article images are served with `public, s-maxage=300`.
Path to failure: Every About page view, plus every crawler or hotlink request, hits the route and then Postgres. Public, unauthenticated, uncacheable DB read. Adds to the CDN request and egress budget.
Checked and not mitigated by: the `?v=<updated_at>` URL is already versioned (api-contracts.md:249), but the route ignores it. No rate limit on this route.
Impact: DB and function load, bandwidth and CDN cost, a cheap amplification path.
Fix: Serve `public, max-age=300, s-maxage=300` (or `immutable` when `?v` matches the stored `updated_at`).
Test: route unit test asserting the cache header on a 200 and `no-store` on a 404 or 503.
Verify: `curl -I` twice shows a CDN HIT.
Complexity: Small   Regression risk: Low

ARCH-002 | Medium | High | Confirmed
Title: Correction history is not kept: no revision row, and the audit row has no text
Where: supabase/migrations/20261124020000_article_corrections.sql:211-217 and 218-221
Problem: `set_article_correction` updates `articles.correction` in place. It inserts only an `article.corrected` audit event (no text or detail) and writes no `article_revisions` snapshot. `edit_version` is not bumped.
Path to failure: An editor changes a published correction and the previous wording is overwritten. A clear removes the note and nothing records what it said.
Checked and not mitigated by: draft revisions cover draft fields only; the audit table has no old/new text.
Impact: A newspaper's correction trail cannot be reconstructed. Hard to back-fill later.
Fix: Append-only `article_correction_history(article_id, version, text, actor, at)` written in the same function, or old/new text in the audit event detail, in a forward migration.
Test: pgTAP: set A, then B, then clear: three history rows; a replay adds none.
Verify: supabase/tests/089_article_corrections.test.sql with the new assertions.
Complexity: Small   Regression risk: Low

ARCH-003 | Medium | Medium | Probable
Title: Constraint swaps drop and re-add checks inside one transaction, so "not valid then validate" gives no lock relief
Where: supabase/migrations/20261124020000_article_corrections.sql:18-35; supabase/migrations/20261124010000_site_about_image.sql:15-23 (same splice in 13 migrations)
Problem: `drop constraint` takes ACCESS EXCLUSIVE until the migration transaction commits; the `validate constraint` scan on `audit_events` runs inside that window. Lines 28-35 also re-add two checks on `private.draft_write_receipts` with full validation; that table is documented as unbounded (C-17).
Path to failure: A migration run blocks all audit and draft writes and scans for as long as the table is big. Invisible at today's size. DEFERRED C-21 says use not valid then validate, but the pattern as written does not achieve it.
Checked and not mitigated by: no lock_timeout or statement_timeout in either migration.
Impact: Production write stall during `supabase db push` as tables grow.
Fix: Add the new check `not valid` in one migration and `validate` in another; set lock_timeout at the top; note in docs/development-workflow.md.
Test: none (process). Verify: run against about 1M audit rows and watch pg_locks.
Complexity: Small   Regression risk: Low   Related: C-21, C-17

ARCH-004 | Low | High | Confirmed
Title: Documentation drift from implemented behavior
Where: docs/api-contracts.md:279 says "There is no automatic retry, suggestion endpoint or client corpus", while :15 documents GET /api/public/search/suggestions. docs/architecture.md:3 and :9 say "will be a server-first application" and list Tiptap as "Accepted; not installed", but package.json:32 pins @tiptap/* at 3.32.0. architecture.md has no mention of private.site_about_image or the sharp resize route. data-model.md has no site_about_image though it documents the demo ledger (:102) and corrections columns (:104).
Impact: A new contributor trusts a stale contract; AGENTS.md requires one authoritative place per schema.
Fix: Correct :279, set Tiptap to Implemented, add a data-model entry for private.site_about_image, link ADR 0016 from architecture.md.
Complexity: Small   Regression risk: Low

ARCH-005 | Low | Medium | Confirmed
Title: The demo-import machinery stays in the production schema after its one-time use
Where: supabase/migrations/20261124030000_demo_article_import.sql:6-19 and 74-220; docs/runbooks/demo-article-import.md:14
Problem: `public.import_demo_article` is a service-role security-definer function that writes articles and profiles and bypasses per-member caps, in the PostgREST-visible `public` schema, with two private tables and 37 live ledger rows and no recorded removal plan. `article_id` in the ledger has no foreign key; the runbook rollback depends on the ledger.
Path to failure: Dead code that can still create published articles if the service key leaks; ledger drifts from real articles.
Checked and not mitigated by: grants are service_role only; administrator actor required.
Impact: Surface area and unexplained schema, not a present exploit.
Fix: Dated removal note in ADR 0015. When the owner confirms the import is final, a forward migration drops the function and helpers (needs owner approval: destructive migration).
Complexity: Small   Regression risk: Low

ARCH-006 | Low | Medium | Probable
Title: The two SQL body validators are duplicated by copy-paste on every change
Where: supabase/migrations/20261127010000_body_image_credit_name.sql:6-106 and 108-206 (about 95% identical). Earlier definitions: 20261121150000, 20261121170000, 20261103020400, 20261104010000.
Problem: Each new image attribute must be added by hand to two near-identical 100-line functions, then mirrored in TypeScript; third time in a month. The copies differ only in text-safety predicates, so drift is invisible in review.
Checked and not mitigated by: draft-contract-check covers TypeScript against SQL parity (not run by reviewer; not confirmed to compare the two SQL copies).
Fix: Keep the copies; add a pgTAP table test that runs the shared fixture corpus through both functions and asserts structural verdicts agree.
Complexity: Medium   Regression risk: Low

ARCH-007 | Low | Medium | Probable
Title: Search suggestions scan every published title per keystroke
Where: supabase/migrations/20261126010000_keyword_search_suggestions.sql:24-28
Problem: `lower(a.title) !~ ('\m'||w)` over all published rows, no index; migration cites 5 ms at 5,000 rows.
Impact: Linear cost, bounded by the 2 s timeout and the search limiter. Fine for years at this size; unmeasured above 5,000 rows.
Fix: Revisit past tens of thousands of articles (pg_trgm or prefix-token index). No action now.   Related: C-25

ARCH-008 | Low | Medium | Probable
Title: Local Storage and hosted Storage disagree on policy operation names, and no automated check catches it
Where: supabase/migrations/20261126020000_published_media_info_reads.sql:1-23
Problem: Published images served 0 of 230 anonymous lookups on hosted Supabase while local pgTAP and Playwright passed. The fix widens the operation allow-list; a Storage upgrade can change names again.
Impact: Public images could break silently after a hosted platform change.
Fix: Post-deploy smoke step in the release runbook fetching one known published image through /api/public/articles/.../media/... on production (also covers C-29).
Complexity: Small   Regression risk: Low

ARCH-009 | Informational | Medium | Confirmed
Title: A new global advisory lock key was added with no lock-order registry
Where: supabase/migrations/20261124030000_demo_article_import.sql:55 and 99 (keys 72300320261112 and 72300320261124). Keys 1106, 1107, 1112 appear in about 135 call sites.
Problem: Import takes 1124 then tag lock 1112; nothing else takes 1124; no cycle traced with the 1107-to-1112 order. Only record of the order is migration comments (C-16 deferred).
Fix: Do deferred C-16 now: list keys 1106, 1107, 1112, 1124 and their order in docs/architecture.md; require new RPCs to follow it.   Related: C-16

Handoffs
- Security: About image bytes returned to anon through a security-definer function with no per-IP limit (supabase/migrations/20261124010000_site_about_image.sql:90).
- Docs/process: `foundation` is not a required status check on main; pgTAP and browser were red for 3 days before #174 and #177.

Decision challenges
- ADR 0015 (one-time demo import in-schema): fine as a one-time tool, see ARCH-005 for a removal date. Decision itself not disputed.

Examined with no findings
- scripts/import-boundaries/import-boundaries.mjs read in full; rules consistent with the layout; no app imports from lower layers found.
- article_authority mode `correct` and TS mirror article-permissions.ts:37, pgTAP 069 and 089; set_article_correction replay/conflict handling serializes through lock_draft_actor.
- Grants and search_path on all new functions; demo helpers are invoker functions revoked from all roles.
- 20261125010000 get_member_profile_moderation and its docs entry.
- 20261127010000: optional keys, no backfill or lock risk; data-model note accurate (api-contracts.md:50).

Not examined
- db:types:check, pgTAP/Playwright runs, query plans; server action files in detail, frontend components, cron route bodies, scripts/demo-import, receipt retention policy (C-17 deferred).

Top five by priority: ARCH-001, ARCH-002, ARCH-003, ARCH-008, ARCH-004
