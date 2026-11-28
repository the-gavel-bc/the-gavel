# Area 7 testing review: taxonomy and tags

Code root: /private/tmp/the-gavel-uiux. Read only. Nothing executed.

TEST-001 | High | High | Confirmed
Title: Editor and merge_tags denials are never tested; only the author role is
Where: supabase/tests/063_taxonomy_create_and_tags.test.sql:31-39,103; supabase/tests/026_taxonomy_admin.test.sql:28; src/backend/taxonomy/taxonomy-curation/taxonomy-curation-action.test.ts:79-100
Problem: Denials cover author on create_taxonomy, rename_tag, delete_unused_tag, delete_taxonomy (063) and update_*_taxonomy (026). merge_tags has no denial at all. No role in any file is "editor", "inactive administrator", "inactive profile" or "ineligible identity" for the admin RPCs. Anonymous is checked only by a privilege check on create_taxonomy.
Path to failure: Someone loosens `private.is_active_administrator()` or the receipt-before-authority order in `manage_tag` and nothing fails for editors or for the one RPC (merge) that rewrites every article tag.
Checked and not mitigated by: the RPC code does deny (063 is the only proof); the action test mocks getCurrentAccess and only uses "author".
Impact: Authorization regression on a destructive tag operation would ship green.
Fix: Add tests only.
Test: pgTAP 063: as editor (profile active), as deactivated administrator, as ineligible identity, as anon-without-claim: each of create_taxonomy, rename_tag, merge_tags, delete_unused_tag, delete_taxonomy, update_section_taxonomy returns `code='forbidden'` and `count(*)` of tags, article_tags and audit_events is unchanged. Vitest curateTaxonomyAction and the update action: `it.each(["editor","author"])` for every command kind including mergeTags and deleteTaxonomy, `rpc` not called; also status `pending` and `signed_out`.
Verify: Flip is_active_administrator to true in a scratch copy; new tests fail.
Complexity: Small   Regression risk: Low

TEST-002 | High | Medium | Probable
Title: Request-id receipts do not prove actor scoping or ordering of denial versus replay
Where: supabase/migrations/20261116030000_taxonomy_create_and_tags.sql (receipt lookup before the administrator check); 063 lines 50-75
Problem: Receipt lookup is keyed `(actor_user_id, request_id)` and runs before `is_active_administrator()`. A demoted administrator replaying an old request id gets the stored success result, not `forbidden`. No test replays a receipt after the actor is demoted, nor reuses one request id across two different actors, nor reuses a request id across kinds (create vs delete).
Path to failure: Demote an admin, replay a cached merge: returns `{ok:true,replayed:true}` (harmless data-wise but contradicts the forbidden contract). Receipts for delete, merge and rename share one table, so a cross-operation id reuse relies on the payload hash only.
Checked and not mitigated by: 063 `replayed` and `request_conflict` assertions all use the same admin and the same operation family.
Impact: Contract drift undetected; possible replay information leak after demotion.
Fix: Decide intended behaviour (deny first or replay first); then pin it.
Test: pgTAP: merge as admin, demote to editor, replay same request id: assert the chosen result (`forbidden` recommended). Second admin using the first admin's request id performs a new operation (not a replay). Same request id with `delete_unused_tag` after `rename_tag` returns `request_conflict`.
Verify: run 063.
Complexity: Small   Regression risk: Low

TEST-003 | High | High | Confirmed
Title: Merge and delete effects on published articles, public tag pages and the sitemap are untested
Where: supabase/tests/063 lines 66-88; supabase/tests/041_public_tag_archives.test.sql; src/backend/reader/public-sitemap/public-sitemap.ts:126
Problem: 063 merges tags on two draft articles only (inserted with status draft). Nothing merges a tag used by a published article and then checks `list_public_articles('tag', <source slug>)` returns empty or invalid, `list_public_articles('tag', <target slug>)` includes the story once, or that `get_public_sitemap` stops listing `/tags/<source>` and lists the target. No test that article detail JSON shows the surviving tag after merge. The rename test checks the slug stays stable (line 70) but not that the public tag page still resolves under the old slug with the new label.
Path to failure: A change to merge (e.g. updating tag ids without the delete, or deleting before moving) breaks public archives or leaves a 404 in the sitemap; only a manual check would notice.
Checked and not mitigated by: 041 and 047 never call a taxonomy write RPC; no e2e covers merge.
Impact: Public pages and SEO listing for published content.
Fix: Add tests only.
Test: pgTAP (new file, rollback): publish article A with tag X, B with tags X and Y; merge X into Y; assert public tag list for Y has A and B once each, tag X list is empty or not found, sitemap paths contain `/tags/<y>` and not `/tags/<x>`, rename X keeps `/tags/<x-slug>` and returns the new name.
Verify: run the file.
Complexity: Medium   Regression risk: Low

TEST-004 | High | High | Confirmed
Title: Concurrency suite covers only section deactivation versus publish; tag merge, rename, delete and ensure_tag races have none
Where: scripts/draft-concurrency/taxonomy-races/taxonomy-races.test.ts:11,55; migration comment "Same lock as tag creation, so a tag cannot gain a user mid-operation"
Problem: The comment in `manage_tag` states a cross-function lock rule (72300320261112 shared with ensure_tag) and a delete-when-unused guarantee. Neither is exercised. Not tested: save_article_draft adding tag T while `delete_unused_tag(T)` runs (a story must not end up with a dangling or deleted tag); two merges A into B and B into A (lock order, deadlock); merge X into Y while Y is concurrently deleted; two admins creating the same section name (second gets `conflict`, one row); two concurrent `ensure_tag` for the same name (one `created:true`).
Path to failure: A refactor drops the advisory lock or reorders row locks; single-session pgTAP cannot see it.
Checked and not mitigated by: pgTAP is single connection; 056/063 are sequential.
Impact: Orphaned or deleted tags on live articles, deadlocks under two administrators.
Fix: Add tests only.
Test: taxonomy-races.test.ts, using the existing two-session helpers and `waitForLock`: (1) session a holds ensure_tag open, session b runs delete_unused_tag on the same name and must wait then return `conflict` or `not_found`, never leaving an `article_tags` row without a tag; (2) cross merges finish with exactly one survivor and no error 40P01; (3) concurrent create_taxonomy same name yields exactly one `ok` and one `conflict`.
Verify: `pnpm test:concurrency` (orchestrator-run).
Complexity: Medium   Regression risk: Low

TEST-005 | Medium | High | Confirmed
Title: Merge and delete edge cases missing
Where: supabase/tests/063 lines 72-88
Problem: Tested: self-merge (74), exact replay (77), delete used (84), delete twice (89, new request id -> not_found). Missing: merge twice with a different request id (source gone -> `not_found`); merge into a nonexistent target (`not_found`, and source must survive, since the source row is locked before the target check); merge where source and target both on the same article (covered only by the count at line 79, which cannot fail if `on conflict do nothing` is removed because delete runs afterward... it can; but `moved` value is never asserted); `moved` count; rename to the same name (`changed=false`, no audit, no version bump); case-only rename ("beta" to "Beta" must succeed and change the stored name); Unicode and combining characters ("Café" vs "Cafe"; non-Latin names yield slug "article", see TEST-008); delete of Outside of BC via section delete (see TEST-006).
Path to failure: Regression in not_found ordering would delete the source tag and leave articles untagged when the target is missing.
Checked and not mitigated by: nothing.
Impact: Lost tag links.
Fix: Add tests only.
Test: pgTAP: merge_tags(source, random uuid) returns `not_found` and `count(article_tags where tag_id=source)` unchanged; second merge with fresh request id returns `not_found`; `moved` equals expected; rename_tag same name returns `changed:false` and audit count unchanged; rename 'beta' to 'Beta' returns `changed:true`.
Verify: run 063.
Complexity: Small   Regression risk: Low

TEST-006 | Medium | High | Confirmed
Title: delete_taxonomy guards untested: Outside of BC through section deletion, inactive items, receipts for denied calls
Where: supabase/migrations/20261117020000_taxonomy_delete.sql:41-55 versus 063 lines 91-103
Problem: The category branch refuses a category named "outside of bc" (026 protects renaming it too). The section branch deletes all categories of an unused section with `delete from public.categories where section_id=p_id` and does not apply that guard, so a section containing Outside of BC can be deleted. No test either way. Also untested: deleting an inactive section, a category used only by an archived or deleted-status article, a section used only through `article_categories.section_id` (second condition at line 40), deleting a category that has a published story (conflict), and `request_conflict` and replay for delete_taxonomy. The "section a story uses" test (line 91) uses a draft story only.
Path to failure: Guard drift deletes the protected label unnoticed.
Checked and not mitigated by: 063 uses ordinary slugs only.
Impact: Protected label removal, public navigation change.
Fix: Decide intended behaviour; then test it.
Test: pgTAP: section with 'Outside of BC' category and no stories: assert the chosen result (`conflict` if protected); category used by archived story returns `conflict`; replay same id returns `replayed:true`; same id with another target returns `request_conflict`; delete of a published-in-use section returns `conflict` and `get_public_site_navigation` still lists it.
Verify: run 063.
Complexity: Small   Regression risk: Low

TEST-007 | Medium | High | Confirmed
Title: Audit assertions are count-only; metadata and failure paths are not checked
Where: supabase/tests/063:105-108; 026:70
Problem: One assertion `... - audit_before = 8` counts rows for seven actions. It does not check actor, `resource_id`, `correlation_id` equals the request id, or that replays and denials add no row (the count would be off, but compensating mistakes cancel). It also relies on a test-time fixed number of calls; a changed test body silently breaks it. The `no-op rename` and replay audit rules are asserted only for sections (026:70), not tags. Also the `audit_events_action_resource_check` extension from 20261117020000 (section.deleted, category.deleted) is exercised only through those two actions; the admin audit UI listing taxonomy events is untested here (area 9).
Path to failure: Audit action recorded with wrong resource type or correlation id; check constraint dropped by a later migration; no assertion fails.
Checked and not mitigated by: n/a.
Impact: Audit trail integrity.
Fix: Per-action assertions.
Test: pgTAP: after each write, `select actor_user_id, resource_type, resource_id, correlation_id from audit_events where action='tag.merged'` equals (admin, 'tag', source id, request id); after a replay and after a denial the count for that action is unchanged.
Verify: run 063.
Complexity: Small   Regression risk: Low

TEST-008 | Medium | Medium | Probable
Title: ensure_tag has no test for Unicode, control characters, slug fallback, or abuse caps
Where: supabase/tests/057_ensure_tag.test.sql:20-41; supabase/migrations/20261112050000_ensure_tag.sql
Problem: Tested: null, whitespace-only, 121 chars, collapse of spaces, case-insensitive reuse, slug suffixing, rate_limited after pre-setting `attempt_count=30`. Not tested: names with only non-ASCII characters (slug base falls back to "article" via `article_slug_base`, so every such tag is `article`, `article-2`...); accented names ("Résumé" slug via unaccent); a control or zero-width character (create_taxonomy rejects `[[:cntrl:]]`, ensure_tag does not check it); lowercase-collation behaviour of `lower(name)` for Turkish or German characters; the rate window reset (the limit is shared with draft saves via `consume_draft_attempt`, so a tag burst can block saving a draft; no test that denied calls consume attempts only once); no cap on total tag count or per-article tag count at the RPC level (the cap of ten lives in the UI and draft save, check the save RPC separately); no audit event for creation (no assertion either way). An author can still mint 30 junk public tags per window.
Path to failure: Abuse or accidental junk creates public tag pages and sitemap entries; slug fallback surprises editors.
Checked and not mitigated by: the 120-char and rate-limit asserts only.
Impact: Public tag pollution; sitemap bloat.
Fix: Decide caps, then test.
Test: pgTAP: `ensure_tag('日本語')->>'slug'` equals the documented fallback; `ensure_tag(E'bad​name')` and tab inside name behave as documented; after 30 successes the 31st is `rate_limited` and a draft save by the same actor is also limited (or not, document it); after the window passes the call succeeds again.
Verify: run 057 on a clean database.
Complexity: Small   Regression risk: Low

TEST-009 | Medium | High | Confirmed
Title: Reserved slugs and public route collisions for sections and categories untested
Where: supabase/tests/063:56-60 (only suffix collision); public routes in src/app/(public)
Problem: `create_taxonomy` slugs come from the name with no reserved-word list. No test creates a section named for an existing route segment (for example "Search", "Authors", "Tags", "Dashboard", "About") or a tag named like a reserved path and checks the public URL resolves to the right page, or that the RPC refuses. Per the review request this is a gap: either a documented rule or a test is missing.
Path to failure: Admin creates section "Search"; public `/search` or section routing shadows or is shadowed.
Checked and not mitigated by: nothing found in tests; whether routing makes it safe needs the route tree.
Impact: Broken public navigation.
Fix: Decide and test.
Test: pgTAP: `create_taxonomy('section', ..., 'Search', ...)` returns the documented outcome (`invalid_input` if reserved). Vitest on the public section page route listing reserved names.
Verify: run.
Complexity: Small   Regression risk: Low

TEST-010 | Medium | High | Confirmed
Title: Vitest server action tests mock the check they claim to prove
Where: src/backend/taxonomy/taxonomy-curation/taxonomy-curation-action.test.ts:12-22,79-100; src/backend/taxonomy/ensure-tag/ensure-tag-action.test.ts; src/backend/taxonomy/taxonomy-command/taxonomy-actions.test.ts:51
Problem: `getCurrentAccess` is mocked, so "blocks authors" only proves the `role !== "administrator"` branch, using the single value "author". There is no editor case, no `status: "inactive"`/`pending`, no `signed_out`, and no test that a rejected `rpc` error (e.g. `42501`) maps to a safe code. The `it.each` runs only five of six command kinds: `deleteTaxonomy` has no per-RPC mapping test (`p_kind`, `p_id`). `revalidatePath` is asserted only on success, not for replays, nor for `request_conflict`, and not for public paths (`/tags/<slug>`, navigation) that the change affects: the action revalidates only the admin page, so a rename or merge can leave public tag pages cached (see TEST-003; needs a runtime check).
Path to failure: Missing branch coverage hides a hole when roles are added.
Impact: Weak guarantees on the server-side gate.
Fix: Add cases.
Test: `it.each([editor, inactive administrator, pending, signed_out])` rpc never called; add deleteTaxonomy (section and category) mapping; `revalidatePath` called with `/` navigation or tag page after merge (once the intended behaviour is decided).
Verify: `pnpm test` (orchestrator).
Complexity: Small   Regression risk: Low

TEST-011 | Medium | Medium | Confirmed
Title: UI states for failure, retry and busy are thin
Where: src/frontend/features/taxonomy/components/admin-taxonomy/tag-controls.test.tsx:35-140; taxonomy-controls.test.tsx:36-110
Problem: Covered: rename with single spaces, merge confirm, delete unchanged-retry, create category, empty name, first category failure. Missing: every server code mapped to a message (`conflict`, `request_conflict`, `rate_limited`, `forbidden`, `not_found`, `unavailable`) is only partly asserted; the delete confirmation cancel path (no RPC call); merge with no target chosen or with source equal target in the select; double click while pending (`state.blocked` disables, no test asserts only one RPC); focus returned after confirm; a replayed success message; the "uncertain retry" path (same request id reused) is tested for delete and update only, not for create section, rename or merge.
Path to failure: A refactor regenerates the request id on retry and creates duplicates, undetected for create and rename.
Impact: Duplicate or lost operations after a lost response.
Fix: Add cases.
Test: for create section, rename and merge: first call rejects with `unavailable`, retry is called with the identical `requestId`; double click yields one `curateTaxonomyAction` call; cancel on delete confirm yields zero.
Verify: `pnpm test`.
Complexity: Small   Regression risk: Low

TEST-012 | Medium | High | Confirmed
Title: Browser coverage is only edit-existing; create, rename, merge and delete are absent and the file is stale
Where: e2e/drafts/admin-taxonomy.spec.ts:14,58
Problem: Two tests: administrator edits existing taxonomy and sees gated tags; author denied plus cursor reset. The spec predates the create, tag rename/merge/delete controls (20261116/17). It is part of the known red suite (C-27). No editor denial for `/dashboard/admin/taxonomy`. No flow: create a tag in the editor, publish, view public tag page, merge in admin, check redirect or empty state on the old tag URL, check navigation.
Path to failure: UI wiring regressions on the whole admin flow go unseen.
Checked and not mitigated by: Vitest renders components with mocked actions.
Impact: Admin workflow unverified end to end.
Fix: Repair with the C-27 batch.
Test: Playwright as administrator: create section then category, deactivate unused section, merge two tags, delete unused tag, assert each confirm dialog and the public tag page; as editor: `/dashboard/admin/taxonomy` shows not-allowed.
Verify: `pnpm test:e2e` on the local stack.
Complexity: Large   Regression risk: Low
Related: C-27, TEST-002 in DEFERRED (admin page denial tests, still open for taxonomy)

TEST-013 | Medium | High | Confirmed
Title: Which assertions in 056, 057 and 058-adjacent files depend on leftover data
Where: supabase/tests/056_live_site_taxonomy.test.sql:6-24; supabase/tests/057_ensure_tag.test.sql:16-45
Problem: (056) Asserts the whole `public.sections where active` and `categories` list equals the live menu exactly, so any extra active section or category on a long-lived database (created by e2e, concurrency fixtures, or admin use) fails lines 6-8, 11-19 and the navigation count at line 22 (`= 6`) and category index at line 23. It only passes on a database holding exactly the seed. (057) Passes only if: no tag already named or slugged "a-typed-collision", "a-typed-collision-2", "a-typed-collision-2-2", "typed tag name", or `z`x120 (slug asserts at lines 31-33 expect fresh suffixes); the auth user with id `...0002` still ineligible and its email 'typed-tags@bc.edu' not taken by another auth user; no leftover row in `private.draft_write_limits` for that actor (line 40 resets it but the attempt counts earlier in the file also consume it); `before_tag_creation` counts are compared within one transaction so those are safe. 063 is safer (own UUIDs) but its slug assertions ('new-section', 'fresh-category') fail if a committed section with slug `new-section` already exists, and `a1..a3` ids rely on being unused.
Path to failure: Fails on the long-lived local database, as known.
Impact: CI is fine on a clean DB; local runs are noisy and mask real failures.
Fix: Compare relative to a baseline (rows created by the test), or query seed-only rows by slug set.
Test: rewrite 056 as `select is_empty(seed slugs except actual)` plus order check restricted to seed slugs; make 057 slug asserts use unique per-run suffixes.
Verify: `pnpm test:db:clean` and the long-lived database both pass.
Complexity: Small   Regression risk: Low

TEST-014 | Low | Medium | Probable
Title: Draft-side taxonomy fields lack tests for the section/category deactivation and stale-catalog server paths
Where: src/frontend/features/taxonomy/components/draft-taxonomy-fields/draft-taxonomy-fields.test.tsx:40-150; supabase/tests/004, 006, 007
Problem: Component tests cover retained unavailable ids, cap, create, duplicates and catalog replacement. Not tested end to end: saving a draft whose tag was merged away or deleted since the editor loaded (the save RPC should return a clear conflict, and the UI should show recovery); saving with a tag id now deleted (foreign key) after `ensure_tag` returned it; a category whose section was deactivated after the form loaded. 004 and 007 test constraints at table level only. The ten-tag cap per article is exercised in the UI test only; no pgTAP asserts the draft save RPC rejects eleven tags.
Path to failure: Merge during an open editor session yields an unclear error.
Impact: Author data loss risk on save is bounded (revisions) but the error state is unverified.
Fix: Add tests.
Test: pgTAP: `save_article_draft` with a tag id that was just merged returns a defined error code and stores no partial selection; with eleven tag ids returns `invalid_input`. Vitest: editor shows the mapped message on that code.
Verify: run pgTAP and Vitest.
Complexity: Medium   Regression risk: Low

TEST-015 | Low | Medium | Probable
Title: Anonymous reads of tags and public pages after changes are only pinned at policy level
Where: supabase/tests/041_public_tag_archives.test.sql:36; docs/code-reviews/DEFERRED.md C-10
Problem: 041 line 36 asserts anonymous can read tag labels (policy) and treats it as correct. When C-10 is implemented, this assertion must flip; there is no test that anonymous cannot read tags used only by drafts. (Reference only; do not re-report the policy.)
Fix: When C-10 lands, replace with `anon` sees zero tags that have no published article.
Complexity: Small   Regression risk: Low
Related: C-10

## Handoffs
- Public taxonomy cache: `curateTaxonomyAction` revalidates only `/dashboard/admin/taxonomy`; public tag pages and navigation may serve stale names after rename or merge (src/backend/taxonomy/taxonomy-curation/taxonomy-curation-action.ts:63). Needs a runtime check (architecture or logic lane).
- `delete_taxonomy` section branch bypasses the Outside of BC guard of the category branch (20261117020000_taxonomy_delete.sql:44-55): logic lane.
- Non-Latin tag and section names all fall back to the slug "article" (20261102000000_generated_article_slug_rules.sql:84): logic lane.
- ensure_tag shares the draft save attempt budget (`consume_draft_attempt`), so tag creation can throttle saving (ensure_tag migration): logic lane.

## Examined with no findings
- 026 update_section/category RPC denial, replay, request_conflict, stale version, no-op and audit: covered well for sections; read in full.
- src/shared/taxonomy contract tests: skimmed.

## Not examined
- Public section, category and tag page component tests, navigation component tests, public-tag-archive tests beyond file existence.
- 004, 006 and 007 beyond the lines quoted; admin-taxonomy reader unit test internals; `scripts/*-check` and CI wiring for the taxonomy scripts.
- Whether the 056/057 failures on a used database are exactly the lines listed (reasoned from the SQL, not run).

## Top five
TEST-001, TEST-004, TEST-003, TEST-006, TEST-002
