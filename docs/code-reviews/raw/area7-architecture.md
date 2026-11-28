# Area 7 architecture review: taxonomy design

Code root: /private/tmp/the-gavel-uiux. Read-only; nothing executed. Prefix ARCH-. Line numbers are in the named migration files unless a path says otherwise. Not repeated: C-10 (anonymous tags read), C-16 to C-18 (lock-order documentation, receipt retention), C-21 (constraint splicing), C-25 (slow-query measurement), all in DEFERRED.md.

## Verdict on the flagged tag merge versus article save deadlock

Mostly refuted. The exact orders, read from the live definitions:

- Save (create at publication_date.sql:201, draft save :296, published save via `is_publication_ready` in 20261104010000:21): locks the article row `FOR UPDATE`, then `check_draft_references` (20261022010100:77-80) takes `FOR SHARE` on the section, categories, tags (`order by id`) and profiles, and only then deletes and re-inserts `article_tags` (:312, :321, :408, :418). Save takes neither advisory lock 1107 nor 1112.
- `manage_tag` (20261116030000): advisory 1107, advisory 1112, receipt row, then tag source `FOR UPDATE` (:124), then target `FOR UPDATE` (:136), then insert/delete on `article_tags` (:141), then `delete from tags`.

The feared cycle (save deletes its own `article_tags` rows, then needs a key-share on the tag that merge holds, while merge waits on those deleted rows) cannot form: any tag in the new draft is share-locked before any `article_tags` row is touched, so the writer that holds the tag lock either wins everything or waits holding no association rows. Tags removed by the save are not share-locked, but then save never waits on the tag, so merge simply waits on save's row locks and save finishes.

What remains is a narrower cycle, see ARCH-002 (source and target locked in caller order, save locks in id order).

## Findings

ARCH-001 | High | High | Confirmed
Title: Tag merge targets are limited to the 50 tags on the current page, and pages are in random UUID order
Where: src/app/(dashboard)/dashboard/admin/taxonomy/page.tsx:31-35 and :134-136; 20261117020000_taxonomy_delete.sql:97 (`order by t.id`)
Problem: The tag list is a keyset page of at most 50 rows ordered by `id` (random uuid). Each row's "Merge into" select is built from `others={page.items.filter(...)}`, the same page only. There is no search, no alphabetical order and no full tag source for the select.
Path to failure: Once there are more than 50 tags (any member can create one through `ensure_tag`), a duplicate pair such as "BC" and "Boston College" lands on the same page only by chance. Merge, the point of the feature, cannot be performed for most pairs. Delete of unused tags is also hard to find.
Checked and not mitigated by: the page comment "show a larger page so merging has targets" admits the limit; no pgTAP or unit test covers more than one page.
Impact: Tag curation silently stops working as the catalog grows.
Fix: Order tags by `lower(name), id` (cursor on both), add a name filter, and load merge targets through a lookup (search as you type, limit 20) instead of the page. Keep the cursor contract (version, kind, id) and extend it with name.
Test: Seed 120 tags; the merge target control for tag 1 lists tag 120; list order is alphabetical.
Verify: Playwright or a Vitest of the page with two pages of tags.
Complexity: Medium   Regression risk: Low
Related: ARCH-004

ARCH-002 | Low | High | Confirmed (by lock reading; Needs runtime check to see the abort)
Title: Residual merge versus save deadlock: source and target locked in caller order, save locks in id order
Where: 20261116030000:124 and :136 against 20261022010100:79
Problem: Merge locks `tags` source then target `FOR UPDATE`. Save share-locks all draft tags in `order by id`. A draft carrying both tags is exactly the article a merge has to deduplicate.
Path to failure: Source X, target T with T.id < X.id. Save locks T (share) and is about to lock X; merge already holds X and requests T. Each waits on the other; Postgres aborts one after deadlock_timeout (1 s). If merge aborts, `manage_tag` has no `when others` handler (only `unique_violation`), so the admin sees a generic "unavailable"; if save aborts its handler returns `unavailable`. No data is corrupted; retry succeeds.
Checked and not mitigated by: advisory locks (save does not take them); the receipt is not written on abort so a retry is safe.
Impact: Rare, self-healing failure of one save or one merge.
Fix: In merge, lock both rows in one statement: `perform id from public.tags where id in (p_id,p_target_id) order by id for update;` then read them. Same id order as the save path.
Test: Add to scripts/draft-concurrency/taxonomy-races: two sessions, save with both tags (target id lower) against merge; assert both complete, no 40P01.
Verify: Run that race 50 times.
Complexity: Small   Regression risk: Low
Related: ARCH-007

ARCH-003 | Medium | Medium | Probable
Title: Merge and delete change article content with no version bump, revision or per-article trace, and strand open editors
Where: 20261116030000:136-145
Problem: Merge rewrites `article_tags` for published and draft articles without bumping `edit_version` or `updated_at`, writing a revision, or recording an audit row per article (one `tag.merged` row for the tag only). The source tag and its slug are removed, so its public page `/tags/<slug>` becomes a 404 with no redirect.
Path to failure: An editor has an article open (stored tag X, draft contains X). Admin merges X into T. The editor saves: `check_draft_references` finds X missing and returns `invalid_input` ("invalid"), not `conflict`, so the form cannot tell the person to reload. Published articles change their public tag list and revision history silently; old snapshots hold the dead tag id. Any bookmarked or indexed tag URL breaks.
Checked and not mitigated by: draft-options reload after save (does not run on failure); version check happens before the reference check only for matching versions.
Impact: Confusing save failure for editors; unexplained public changes; broken public URLs (AGENTS.md lists public URL changes as needing discussion first).
Fix: Short term, return a distinct code (for example `reference_unavailable`) when a selected tag no longer exists so the editor can refresh the options. Decide with the owner whether merge keeps a redirect row (tag alias) and whether touched articles get `updated_at` and an audit entry.
Test: pgTAP: after merge, a save carrying the source id returns the distinct code; unit test mapping it to a reload message.
Verify: pgTAP plus the editor test for the message.
Complexity: Medium   Regression risk: Medium
Related: C-08 (distinct error codes)

ARCH-004 | Medium | Medium | Probable
Title: The editor option loader reads the entire tag and contributor catalogs, serially, on every editor page load
Where: src/backend/articles/draft-options/draft-options.ts:41-80 (`readAll`, 500-row pages), callers draft-queries.ts:195 and :294
Problem: `loadDraftOptions` loops `.range(start, start+499)` until a short page for tags (`order by name, id`) and for active profiles. Pages are awaited one after another and use OFFSET, so each page re-sorts the table. There is no index on `tags(name)` (only `lower(name)`), so every page is a full sort. Offset paging across separate requests is not a snapshot: a tag created between pages shifts rows and can duplicate or drop one, and the zod parse does not deduplicate. The full lists go into the page payload.
Path to failure: Growth is unbounded because any member can create tags (rate limit 30 per 60 s per person, no ownership, no expiry). At 5,000 tags an editor load costs 10 round trips and 10 sorts; at 50,000 it costs 100. The note "below max_rows=1000" is respected; the issue is that nothing caps the total.
Checked and not mitigated by: the 64-tag per-article database cap and 10-tag editor cap limit writes, not catalog size.
Impact: Editor page latency and payload grow with the catalog; rare duplicate option keys.
Fix: Load only the tags already on the article plus a search endpoint (name prefix, limit 20) for the picker, as `search_contributors` already does for profiles. Until then add an index on `tags(name, id)` and a hard cap with a visible "too many, use search" state.
Test: Vitest: loader with 3 pages including a duplicate id returns unique rows or fails closed.
Verify: Seed 5,000 tags, time the editor load before and after.
Complexity: Medium   Regression risk: Medium
Related: ARCH-001

ARCH-005 | Low | High | Confirmed
Title: Deleting a section deletes its protected "Outside of BC" category
Where: 20261117020000:42-45 against :50-52 (category branch)
Problem: Category delete refuses `lower(name)='outside of bc'`; section delete only checks articles and `article_categories` of the section, then runs `delete from public.categories where section_id=p_id`, which removes every category including the protected one. The guard is a name string repeated in `update_existing_taxonomy`, `delete_taxonomy`, `list_admin_taxonomy` and taxonomy-controls.tsx:129. A new category named "Outside of BC" in any section becomes undeletable and un-renamable.
Path to failure: Admin deletes an unused section containing the label, or creates a lookalike category.
Impact: Bypassed documented protection; labelled still as an unresolved owner decision in data-model.md.
Fix: In the section branch, also refuse when a category with that name exists, or protect by the seeded row id or a boolean column instead of the name.
Test: pgTAP: delete a section containing "Outside of BC" returns `conflict`.
Verify: Run pgTAP 063.
Complexity: Small   Regression risk: Low
Related: none

ARCH-006 | Low | Medium | Probable
Title: Section "in use" probe scans `article_categories` by an unindexed column
Where: 20261117020000:42 and :80-82 (reader); index list in 20261021020000 (`(category_id, section_id)`, primary key `(article_id, category_id)`)
Problem: `exists(select 1 from article_categories ac where ac.section_id=s.id)` has no usable index (section_id is the second column of one index and the third column of none). The composite foreign key already forces each link's section to equal its article's section, so the `articles.section_id` check beside it (indexed by `articles_section_id_idx`) already covers it.
Impact: Per section row, a scan of all links, up to 50 sections per page; small now, grows with articles.
Fix: Drop the redundant `article_categories` clause in both places.
Test: existing pgTAP 063 delete cases still pass.
Verify: `EXPLAIN` on the reader against seeded data (see C-25).
Complexity: Small   Regression risk: Low
Related: C-25

ARCH-007 | Low | High | Confirmed
Title: No concurrency test covers merge, rename, delete or create against saves or tag creation
Where: scripts/draft-concurrency/taxonomy-races/taxonomy-races.test.ts (two tests, both section deactivation)
Problem: The only races covered are publication versus section deactivation. Merge and save, delete tag and save adding that tag, merge and `ensure_tag`, and two admins on one request id are untested.
Impact: ARCH-002 was undetected; the lock-order claim in the migrations is unverified.
Fix: Add the four races. Test: save adding X while delete_unused_tag(X) runs: either the delete returns `conflict` or the save returns `invalid_input`, never a dangling link. Verify: run the suite.
Complexity: Medium   Regression risk: Low
Related: ARCH-002

ARCH-008 | Low | Medium | Probable
Title: Tag and section name rules differ by entry path
Where: 20261112050000:25-33 (`ensure_tag`) against 20261116030000:65-70 and :86-91 (rename); src/shared/taxonomy/ensure-tag/ensure-tag.ts:5-8
Problem: `ensure_tag` and its schema collapse whitespace but accept control characters other than whitespace; rename rejects `[[:cntrl:]]` and create (sections, categories) does not collapse inner whitespace. The database constraints (`tags_name_check` and siblings) check only length and edge whitespace. A tag created by `ensure_tag` with a control character cannot be resubmitted to rename unchanged. Names with no Latin letters give the slug `article`, `article-2`, and so on.
Fix: Put the shared rule in one function (collapse, reject control characters) used by all five entry points, and add the control-character check to the table constraints with `not valid` then `validate`.
Test: pgTAP: `ensure_tag(E'a\x07b')` returns `invalid_input`.
Verify: pgTAP 057.
Complexity: Small   Regression risk: Low
Related: none

ARCH-009 | Low | High | Confirmed
Title: Documentation lags the implementation
Where: docs/data-model.md:74-78, :87, :116; docs/api-contracts.md:125 versus :127; docs/architecture.md (no lock inventory)
Problem: data-model.md says "No real publication taxonomy is seeded" and "Tags remain read-only in the administrator catalog" (migration 20261112020000 seeds six sections and thirteen categories; tags are now renamed, merged, deleted). It says no tag-entry or link-mutation interface exists, which is stale. api-contracts.md:125 says "Tags are read-only" two lines before :127 says they are curatable. `delete_taxonomy`, `create_taxonomy` error codes, the `in_use` column added to `list_admin_taxonomy`, and the definition of `referenced_live` per kind (published or archived for sections and categories; any article for tags) are not documented. The two advisory locks (72300320261107, 72300320261112), their order and the fact that save does not take them are written nowhere.
Fix: Update those paragraphs; add a lock table to docs/architecture.md (cover C-16).
Test: none. Verify: read-through against the migrations.
Complexity: Small   Regression risk: Low
Related: C-16

ARCH-010 | Informational | Medium | Probable
Title: One global admin lock plus function redefinition history
Where: 20261106030100:30, 20261116030000, 20261117020000
Problem: Advisory lock 72300320261107 serializes all administrator writes (membership, staff, profiles, homepage, site, taxonomy) behind one lock; tag merge also holds 1112. Hold times here are short (indexed loops, a bounded merge) so there is no present harm, but a merge of a very common tag holds both locks while it rewrites rows. `list_admin_taxonomy` has been defined four times (create, `create or replace`, then `drop` and create with a changed return type in 20261117020000), and its generated return type marks `active`, `edit_version` and `navigation_order` non-null although the tag branch returns null (database.types.ts:929-940); the zod row schema is what actually guards this. Receipts have no retention (C-18).
Fix: None now. Keep the zod guard; when more admin tables grow, scope the lock per resource.
Complexity: n/a   Regression risk: n/a
Related: C-16, C-18

## Handoffs

- Frontend: src/app/(dashboard)/dashboard/admin/taxonomy/page.tsx:31 loads at most 50 active sections for the category create form; the public navigation tolerates 100, so the two limits disagree (UI reviewer).
- Public tag URL removal on merge (ARCH-003) needs an owner decision on redirects.
- Security: `ensure_tag` lets any active member create unlimited permanent public tags (30 per minute); relates to C-10.

## Decision challenges

None.

## Examined with no findings

- Schema and constraints of sections, categories, tags, `article_categories` (composite foreign keys, restrict deletes), `article_tags`: read in full; all reverse-lookup indexes exist for tag and category directions.
- Delete and deactivate versus save races for sections and categories: traced, row locks (`FOR SHARE` in `check_draft_references` against `FOR UPDATE` in delete and update) are consistent.
- Receipts and idempotency (`taxonomy_write_receipts`, replay before authority recheck, fingerprint including operation): consistent in all five functions.
- Advisory lock order 1107 then 1112 against `ensure_tag` (only 1112, after the draft limits row): no cycle found.
- Admin reader keyset paging, limits (1 to 51) and cursor validation: sound.

## Not examined

- src/frontend/features/taxonomy draft-taxonomy-fields and create forms in depth; public section, category, tag pages and navigation; pgTAP 056, 057, 063 bodies; runtime query plans (needs seeded data).

## Top five

1. ARCH-001 merge targets limited to the current page
2. ARCH-004 whole-catalog option loader
3. ARCH-003 silent article changes and `invalid_input` for stale tags
4. ARCH-002 residual lock-order cycle (small fix)
5. ARCH-005 section delete bypasses the protected category
