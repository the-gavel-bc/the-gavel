# Area 6 homepage curation: testing review (TEST- prefix)

Code root: /private/tmp/the-gavel-uiux. Read-only; no suites run. Files read: 028 and 040 pgTAP, migrations 20261107020300, 20261109090000/100, 20261111020000, the five backend and shared Vitest files, the arrangement and editor tests, homepage-races, e2e/drafts/admin-homepage.spec.ts, the admin page.

## Coverage map (what exists)

- pgTAP 028 (124 lines): grants, inactive member and author denied on save, author denied on admin read, duplicates, over four featured, draft, unknown, null entry, odd bounds, valid save, replay, request_conflict, stale conflict, no-op, effective fallback, archived saved pick, audit-failure rollback, replay after later save.
- pgTAP 040 (108 lines): anon empty catalog, saved order, fallback reservation, archive and restore, single story, inactive section, unfinalized image pick, inactive owner, 100-section cap, 412-reference boundary.
- Vitest: action guard (author only), read guard (author only, with the guard mocked), library action (author only), image map, command schema, public reader schema, arrangement rules, editor component.
- Concurrency: one script, selection versus archive, both orders.
- e2e: one spec, stale (listed in DEFERRED.md row C-27 and the CI row).

## Findings

TEST-001 | High | High | Confirmed
Title: Editor, pending and ineligible-identity denial missing on both homepage RPCs (and the Vitest guards)
Where: supabase/tests/028_homepage_curation.test.sql:35-40; src/backend/homepage/homepage-curation/homepage-actions.test.ts:36-47; homepage-curation.test.ts:40-49; homepage-stories-action.test.ts:48-54
Problem: pgTAP denies only user 001 (inactive member, save only) and user 002 (author: save and read). AGENTS.md requires role and ownership denials. `save_homepage_selections` also has branches `not private.has_eligible_identity()`, `not is_active_administrator()` and `profiles.active` that nothing exercises. `get_admin_homepage_curation` is denied for the author only; no inactive, pending, editor or deactivated-administrator read. The three Vitest files each test only `role: "author"`. The editor role is the one most likely to be wrongly granted.
Path to failure: a refactor of `is_active_administrator` or of the role check in the action lets an editor curate; no test fails.
Checked and not mitigated by: DEFERRED.md row TEST-002 defers admin page denial tests but not RPC-level ones; 040:12 checks anon only.
Impact: Regression in the only authorization gate for a public-facing write goes unseen.
Fix: add the tests.
Test: pgTAP, as editor, pending member, inactive member, administrator with `profiles.active=false`, administrator with an ineligible (non bc.edu) identity: `save_homepage_selections(...)->>'code'='forbidden'` and `get_admin_homepage_curation()` throws 42501, and `homepage_curation.edit_version` and `audit_events` are unchanged. Vitest: `it.each([editor, author, pending, inactive, signed-out])` on `saveHomepageAction` (rpc not called), `listHomepageStoriesAction` (page query not called), `getAdminHomepageCuration` (use the real role check, not the mocked guard returning author only).
Verify: mutate the role check to include editor; the new tests fail.
Complexity: Small   Regression risk: Low

TEST-002 | High | Medium | Needs runtime check
Title: No test that a published article with a pending main image in Latest or a section group does not take the whole homepage down
Where: supabase/tests/040_public_homepage.test.sql:84-90; supabase/migrations/20261109090100_public_homepage.sql:10-24; 20261109090000:70-80
Problem: eligibility (`is_homepage_card_eligible`) is applied only to saved and fallback slots. `latest` (limit 3) and the per-section top four are selected without the finalized-image check, then pass through `homepage_card_map`, which returns null (so `kind:'unavailable'`) if any requested card has `bad_image`. 040 proves the unfinalized image only for a saved lead, which is the case the migration fixed.
Path to failure: a published article whose main image row points at a non-finalized asset (media change on a published article, admin only) sits in latest or its section top four; the whole homepage returns unavailable. Whether that state is reachable depends on the media guards; I did not trace them.
Checked and not mitigated by: no test; no filter in latest or sections.
Impact: Public homepage outage from one article.
Fix: if reachable, filter latest and sections with the eligibility function.
Test: pgTAP 040: make a newest published article have a pending main image, with no saved lead; assert `kind='ok'` and that the article is absent from latest and sections. Same for an inactive-owner article inside a section group.
Verify: `pnpm test:db` on a cleared database.
Complexity: Small   Regression risk: Low

TEST-003 | High | High | Confirmed
Title: The concurrency script covers only selection versus archive; no two-save, replay or revocation race
Where: scripts/draft-concurrency/homepage-races/homepage-races.test.ts:20-84
Problem: the save function takes `pg_advisory_xact_lock(72300320261107)`, then checks receipt, then version. None of that ordering is exercised concurrently. AGENTS.md asks for race safety, retry and conflict recovery.
Path to failure: a change that reads the version before the lock or the receipt after it would pass pgTAP (serial) and the one race.
Checked and not mitigated by: 028 is single-session.
Impact: lost update on public curation, or a double write on retry.
Fix: add races.
Test: (a) two administrators save with expected version 1 and different payloads at once: exactly one `ok:true version 2`, the other `code:'conflict'`, final selections equal the winner's, one audit row. (b) the same actor and request ID sent from two sessions: one writes, the other `replayed:true`, version 2, one audit row. (c) administrator demoted or deactivated in session A (uncommitted), save in B blocks on the membership share lock, then returns `forbidden` after A commits. (d) section deactivation versus save is not needed (saves do not check sections; see TEST-005).
Verify: `pnpm test:draft-concurrency`.
Complexity: Medium   Regression risk: Low

TEST-004 | Medium | High | Confirmed
Title: Slot rule boundaries are partly untested in SQL
Where: supabase/tests/028_homepage_curation.test.sql:42-58; supabase/migrations/20261107020300:11-17
Problem: tested: more than four featured, duplicates across groups, null entry, array bounds. Not tested: more than four read_this; exactly four featured and four read_this succeed; duplicate inside one group (`{a,a}`); lead also in read_this; a multidimensional array; empty arrays that clear all slots (is the "no selection clears curation" path with `changed=true`); `p_expected_version` 0, null and negative; null request ID; `current_version=2147483647` returns `conflict` (the code branch exists, no test); in_review, draft and deleted articles (only a draft is tested).
Path to failure: boundary regression (`>4` to `>=4`, or `<1` to `<0`) unnoticed.
Checked and not mitigated by: Vitest schema tests cover the TypeScript layer only (homepage-command.test.ts:12-16 covers five featured, not five read-this or duplicate within a row).
Impact: wrong slot caps reach the public page.
Fix: add rows to 028.
Test: pgTAP: `read_this` of five is `invalid_input`; four plus four plus lead (nine articles) saves with version 2 and `get_admin_homepage_curation()` returns them in order; `{a,a}` is `invalid_input`; version 0 and null are `invalid_input`; with `edit_version` set to 2147483647 a changed save returns `conflict` and an unchanged save succeeds; deleted and in_review articles `invalid_input`; saving all-empty after a saved state returns `changed:true` and empties selections.
Verify: `pnpm test:db:clean`.
Complexity: Small   Regression risk: Low

TEST-005 | Medium | High | Confirmed
Title: No test of saving a pick whose section or owner is inactive, nor of the admin reader showing what the public page will drop
Where: supabase/tests/028_homepage_curation.test.sql (no case); supabase/migrations/20261107020300:34-36
Problem: save checks only `status='published'`. A published article in a deactivated section or with an inactive owner is accepted and saved, but `resolve_homepage_slots` skips it publicly. 040 proves the public side; 028 never proves the admin side (does `effective` match public, and does the editor warn). The library offers published stories without filtering these either.
Path to failure: an administrator curates a story that silently never appears; the admin preview and public page disagree.
Checked and not mitigated by: 040:50 compares admin effective to public only for the all-eligible case.
Impact: curation that has no effect, with no signal.
Fix: decide (reject at save or show as ineligible), then pin it.
Test: pgTAP: deactivate the section of a saved lead; assert `get_admin_homepage_curation()#>>'{effective,lead,id}'` equals `get_public_homepage()#>>'{lead,id}'` and `saved.lead` still shows the pick; and a save of a story in an inactive section returns the decided code.
Verify: `pnpm test:db:clean`.
Complexity: Small   Regression risk: Low

TEST-006 | Medium | High | Confirmed
Title: Public ordering tests use identical `published_at`, so backdated and future publication dates are unproven
Where: supabase/tests/040_public_homepage.test.sql:21-23,36
Problem: 12 stories share `published_at` `2026-11-01T00:00:00.123456Z`; "latest uses timestamp and UUID ties" only proves the UUID tie-break, not the timestamp order. The publication-date feature (`private.published_at_for`) now lets an article publish with a past date; 070 has no homepage assertion (grep finds none).
Path to failure: ordering changed to `created_at` or `updated_at` passes.
Checked and not mitigated by: 028:24 uses distinct 2090 dates for fallback only.
Impact: homepage freshness wrong for backdated stories.
Fix: add rows.
Test: pgTAP 040: publish a story today with `publication_date` three years back; with no saved picks it is not lead, not in the first latest slots, and appears after newer ones in its section group; a story with a later `published_at` than another outranks it in latest even though it was created earlier. Also state whether a future-dated published story may lead (needs product answer).
Verify: `pnpm test:db`.
Complexity: Small   Regression risk: Low

TEST-007 | Medium | High | Confirmed
Title: Stale-version recovery and replay edge cases thin in SQL and component tests
Where: supabase/tests/028:69-71,114-120; homepage-editor.test.tsx:41-80,82-98
Problem: untested: the same request ID replayed by a different administrator (receipt is keyed by actor; a different actor reusing an ID must write, not replay or conflict); replay of a request that returned `conflict` or `invalid_input` (are failures stored? they are not, which is right, but unasserted); an old receipt replayed when the version since moved and the payload hash differs from a changed state. In the editor: `request_conflict` (messages.ts:39) and `invalid_input` from the server are never rendered in a test; after `conflict` the "Reload selections" test only clicks "Keep editing", so the actual reload (refresh and baseline reset) is not proven; double click while pending (`busy` ref, line 134) is untested.
Path to failure: a duplicate-click or reload regression sends two saves with different request IDs and the second returns `conflict`.
Checked and not mitigated by: mocks.save resolves immediately, so concurrency in the component never occurs.
Impact: confusing conflict loops for administrators; double writes.
Fix: add tests.
Test: Vitest: save mock held on a promise, click Save twice, `expect(mocks.save).toHaveBeenCalledTimes(1)`; `conflict` then confirm "Reload" calls `router.refresh` and discards edits; `request_conflict` shows its message and no Retry button. pgTAP: admin B calls with admin A's request ID and a different payload: `ok:true` (not `request_conflict`).
Verify: run the two files.
Complexity: Small   Regression risk: Low

TEST-008 | Medium | High | Confirmed
Title: Library eligibility and pagination are asserted against a mocked query
Where: src/backend/homepage/homepage-curation/homepage-stories-action.test.ts:14-31; story-library.tsx
Problem: `getAdminArticlesPage` is mocked, so the test only proves the action passes `status:'published', pageSize:12`. Nothing proves the library excludes archived, draft and deleted stories, includes backdated ones, or that the cursor round-trips across a page whose items were archived in between. Editor "More stories" test (homepage-editor.test.tsx:82-101) is also pure mock. The library offers published stories in inactive sections (TEST-005). The page test for 13+ stories (second page) does not exist; nextCursor non-null with exactly 12 items, and empty page with a cursor, are untested.
Path to failure: if `getAdminArticlesPage` ignores `status`, the Vitest test still passes (mock) and the library lists drafts; the SQL save then rejects them.
Checked and not mitigated by: admin-article-queries has its own tests (not read) but not for the homepage call.
Impact: administrators pick stories the save will refuse.
Fix: one integration-level test with the real query helper and a stubbed HTTP client (`queryTestClient`, as homepage-curation.test.ts already does).
Test: action test using `queryTestClient`: assert the outgoing request carries the published filter and a limit of 13 (or the page size contract), and that a 12-item reply with a cursor yields `nextCursor`; pgTAP 051 case: archived article absent from the published page.
Verify: Vitest run.
Complexity: Small   Regression risk: Low

TEST-009 | Medium | Medium | Confirmed
Title: Admin page seeds the editor from `effective` (fallback-filled) and hard-codes `status:"published"`; no page test
Where: src/app/(dashboard)/dashboard/admin/homepage/page.tsx:46-60; no test file in that directory
Problem: `saved` passed to the editor is `curation.effective`, so fallback stories appear as selections and the first Save persists them as curated (and an archived saved pick is replaced by the fallback so the editor's "Remove archived selections" path is unreachable from the page, only from the component test at homepage-editor.test.tsx:105-120). No test asserts either behavior. DEFERRED.md TEST-002 covers admin page denial only.
Path to failure: unexpected change in what "Save" freezes; nobody notices.
Checked and not mitigated by: component test feeds `saved` directly.
Impact: unintended permanent curation, and a dead warning path.
Fix: pin the intended behavior in a page test.
Test: page test (mock the two readers): effective with fallbacks and saved empty, assert the editor receives them and whether Save is enabled (dirty) or not; author, editor and pending get the "Administrator access required." alert and no reader is called; reader failure renders the retry link.
Verify: Vitest.
Complexity: Small   Regression risk: Low

TEST-010 | Medium | High | Confirmed
Title: Keyboard-only and arrow behavior thin in component tests; drag tests do not cover several branches
Where: homepage-editor.test.tsx:41-80,148-212; homepage-arrangement.test.ts
Problem: arrow "move left" is tested on Featured only, never "move right", never Read This, and never the lead (no arrows exist for moving between rows, so keyboard users cannot move a story between rows or into the lead except remove and re-add; this is an accessibility gap with no test). Drag tests: drop on the lead from the library when a lead exists (the old lead is dropped, not swapped, with no test), drag lead to a full row (refusal path, arrangement.ts line 98-99 `to.group` full check only reached for row-to-row), drop onto its own position (no-op and dirty flag), dragEnd without drop clearing drag state, drop of a library story already selected (error message path exists at arrangement.test.ts:112 but not in the component), and drag disabled while saving (`draggable: enabled`). `fireEvent.drop` on a `li` stands in for the real DataTransfer, so the drag source is read from component state, not the event; a stale drag source after a library page change is untested.
Path to failure: a change to `placeStory` index math for `from.index` after removal passes (`Math.min` clamps hide off-by-one).
Checked and not mitigated by: pure arrangement tests have only one row-reorder case moving down-to-up; moving up-to-down (`items.splice(to.index)` after removal) is not tested.
Impact: reordering bugs reach production; keyboard users have no tested path.
Fix: add the cases.
Test: arrangement: reorder index 0 to 2 in a row of three yields [s2,s3,s1] (down move); lead dragged to a full row refused with the lead unchanged; library story dropped on an occupied lead replaces it. Editor: "Move Story 1 right in Read This" enabled only when not last; pressing Save is disabled while pending; keyboard "Add ... to Featured News" refuses a fifth with the "up to four" alert.
Verify: Vitest.
Complexity: Small   Regression risk: Low

TEST-011 | Medium | Medium | Confirmed
Title: Several tests mock the layer they claim to prove
Where: homepage-curation.test.ts:11-15 (access guard mocked, returns `access` with role overridden); homepage-actions.test.ts:7-17; public-homepage.test.ts:1-5; scripts/draft-concurrency/homepage-races (real)
Problem: (1) `getAdminHomepageCuration` test names "bounded safe saved and fallback projections" but only parses a canned object; whether it is bounded is a property of SQL. (2) The public reader test proves zod rejects duplicates and oversized arrays on a canned payload; DEFERRED C-26 already notes there is no database-backed parse of real RPC output, so a drift between `get_public_homepage` JSON and the zod schema (for example `publishedAt` format `to_char(... .US"Z")`) is untested. (3) `saveHomepageAction` test never exercises the real RPC result shape (`replayed`, `changed`) against `parseHomepageResult` except through a mock that returns exactly the schema.
Path to failure: renaming a JSON key in SQL makes the page show "unavailable" in production while unit and pgTAP tests pass.
Checked and not mitigated by: C-26 is deferred.
Impact: contract drift between SQL and TypeScript.
Fix: reuse the deferred C-26 suite for homepage.
Test: DB-backed Vitest (in scripts/draft-concurrency or a new check): call `get_public_homepage()` and `get_admin_homepage_curation()` against the seeded database and pass the raw JSON through `getPublicHomepage`'s schema and `curationSchema`; assert both parse.
Verify: run in CI after `supabase start`.
Complexity: Medium   Regression risk: Low

TEST-012 | Medium | High | Confirmed
Title: Browser coverage for homepage is stale: lost assertions
Where: e2e/drafts/admin-homepage.spec.ts:1-77; DEFERRED.md last row (admin-homepage red)
Problem: the spec is red and deferred. What is lost end to end: save then reload persistence, search in the library, mobile add, the author denial message, and nothing ever covered: public homepage reflecting a saved lead, archive of a curated story removing it from the public page, drag and drop in a real browser, the sticky save bar on a phone width, keyboard reorder.
Path to failure: UI refactors of the curation page are unguarded in a browser.
Checked and not mitigated by: component tests use jsdom only (no real drag events, no layout).
Impact: regressions in the visible admin workflow and public homepage.
Fix: repair after the C-27 stack work.
Test: Playwright (desktop): admin saves lead and two featured, reloads, order persists; opens `/` and sees the lead in the hero; archives the lead from the admin list; `/` no longer shows it. Editor and author sessions: `/dashboard/admin/homepage` shows the denial and no save control.
Verify: `pnpm test:e2e` on the isolated stack.
Complexity: Medium   Regression risk: Low

TEST-013 | Low | High | Confirmed
Title: Homepage tests depend on database state or are non-hermetic
Where: homepage-races.test.ts:25-33; 028:21-24; 040:7-9
Problem: the race script refuses to run unless homepage selections are empty and version is 1, then cleans up in `finally`, but a crash between prepare and cleanup leaves the receipts and a version bump so later runs throw "requires an empty local curation". 028 sets `edit_version=1` and deletes all selections inside a transaction (safe), and 040 archives every published article inside its transaction (safe, rolls back). The race script is the fragile one; it also deletes receipts only for ADMIN.
Path to failure: one failed CI run poisons the next local run.
Checked and not mitigated by: only `finally` cleanup.
Impact: flaky local runs; a developer loosens the guard.
Fix: reset selections and version at the start of the test, not only the end.
Test: none needed; add a `beforeAll` reset and a test that runs the script twice in a row.
Verify: run `pnpm test:draft-concurrency` twice.
Complexity: Small   Regression risk: Low

TEST-014 | Low | Medium | Confirmed
Title: Audit assertions are shallow
Where: supabase/tests/028_homepage_curation.test.sql:93-94
Problem: only a count of one audit row per changed save. Not asserted: no audit row on no-op or replay; the actor, resource_id and action; no audit row on denied saves.
Path to failure: wrong actor recorded.
Checked and not mitigated by: none.
Impact: audit trail correctness unproven for the public page's curation.
Fix: add assertions.
Test: pgTAP: the audit row has `actor_user_id`=administrator, `action='homepage.updated'`, `resource_id='00000000-0000-0000-0000-000000000001'`; count stays 1 after the replay and no-op, and is 0 for the author and inactive-member attempts.
Verify: `pnpm test:db`.
Complexity: Small   Regression risk: Low

TEST-015 | Informational | High | Confirmed
Title: Empty and partial public curation is well covered in SQL; frontend rendering partial groups is covered in `(home)/page.test.tsx`
Where: 040:10-14,56-59; src/app/(home)/page.test.tsx:44-100
Problem: none; recorded so it is not re-reviewed. One residual: a read-this shorter than four on the public page combined with the footer read-this reader (049) is in another file.
Fix: none.
Test: none.
Complexity: Small   Regression risk: Low

## Handoffs

- Possible product defect behind TEST-002 and TEST-005: latest and section groups skip the eligibility function used for slots (public_homepage.sql:10-24); owner of area 6 logic review should confirm reachability.
- Admin page seeds the editor with `effective` and hard-codes `status:"published"` (page.tsx:52-60); a UX and logic reviewer should decide whether this is intended.
- Keyboard users cannot move a story between rows or into the lead except by remove and add (story-card.tsx, slot-board.tsx): accessibility lane.

## Decision challenges

None.

## Examined with no findings

- homepage-command.test.ts (shared schema): adequate for caps, duplicates and extra keys (read in full).
- homepage-images.test.ts: adequate for mapping and degradation.
- Public-reader schema tests (public-homepage.test.ts): good coverage of rejection cases; limited only by being mock-based (TEST-011).
- pgTAP 028 audit-failure rollback and 040 boundary cases (100 sections, 412 references): present and strong.

## Not examined

- `src/app/(home)` components other than the page test titles; story-library.tsx, slot-board.tsx and story-card.tsx source details beyond grep; admin-article-queries tests; pgTAP 049 and 030 homepage parts; media guards that decide whether TEST-002's state is reachable; CI step ordering beyond grep.

## Top five

1. TEST-001 (role, pending and identity denial everywhere)
2. TEST-003 (two-admin, replay and revocation races)
3. TEST-002 (pending image in latest or sections)
4. TEST-004 (slot boundaries)
5. TEST-005 (ineligible saved picks versus admin preview)
