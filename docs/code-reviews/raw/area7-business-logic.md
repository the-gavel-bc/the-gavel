# Area 7 business-logic review: taxonomy and tags

Code root: /private/tmp/the-gavel-uiux. Read-only. Prefix LOGIC. Migration paths are under supabase/migrations/.

Intended behavior was taken from docs/api-contracts.md (lines 125, 127, 305), docs/data-model.md (78, 152), docs/security-and-permissions.md (82-86) and pgTAP 063. No finding below repeats C-10 (anonymous tags read) or anything in DEFERRED.md.

LOGIC-001 | Medium | Medium | Probable
Title: Any author can mint unlimited tags; nothing attributes, caps or cleans them, and every editor load reads the whole catalog
Where: 20261112050000_ensure_tag.sql:16-35; src/backend/articles/draft-options/draft-options.ts:25-38 (readAll loops until a short page), :60-64; src/frontend/features/taxonomy/components/draft-taxonomy-fields/draft-taxonomy-fields.tsx:58
Problem: ensure_tag is open to every active member (including authors). Its only control is `consume_draft_attempt` (30 per 60 s, shared with draft saves). There is no total cap, no `created_by` on `tags`, no audit event (`tag.created` is not in the audit constraint), and the row is created on "Add tag" before the draft is saved, so removing the chip or abandoning the draft leaves an orphan. `loadDraftOptions` fetches the entire tag table in 500-row pages on every editor load.
Path to failure: one author (or an honest typo habit) adds tags; roughly 1,800 per hour per user is possible. Each tag is permanent until an administrator deletes it by hand (see LOGIC-002). Editor open time and payload grow without bound, and tag adds also eat the save quota, so autosave can return rate_limited.
Checked and not mitigated by: the 120-char check; case-insensitive unique index (variants such as "sports", "sports." and "Sports 2" are distinct); RLS (ensure_tag is security definer); no cleanup job found in cron routes or migrations (docs/data-model.md:78 says cleanup is "a follow-up").
Impact: slow or failing editors for everyone, junk public tag pages (empty archives are served, not 404), and no way to trace who made a tag.
Fix: (1) Add `created_by` and `created_at` use; record a `tag.created` audit action. (2) Cap new tags per member per day (for example 20) in ensure_tag, separate from the draft quota. (3) Cap the editor catalog read (top N by usage plus type-ahead search by prefix) instead of loading all rows. (4) Daily job or admin action to delete tags with no article association older than 24 hours.
Test: pgTAP: an author calling ensure_tag 21 times with distinct names gets `rate_limited` on the 21st; an orphan tag older than the window is removed by the cleanup. Vitest: loadDraftOptions never reads more than the bound.
Verify: seed 5,000 tags, time the editor load before and after.
Complexity: Medium   Regression risk: Medium
Related: LOGIC-002, LOGIC-008

LOGIC-002 | Medium | High | Confirmed
Title: Administrator tag list cannot be searched or sorted, so junk cleanup and merging fail past 50 tags
Where: src/app/(dashboard)/dashboard/admin/taxonomy/page.tsx:30-33, :98, :134-137; 20261117020000_taxonomy_delete.sql (tag branch: `order by t.id`, `limit p_limit`, max 51)
Problem: tags are listed 50 at a time ordered by random UUID. The merge "into" menu offers only the other tags on the same page (`others={page.items.filter(...)}`), so a duplicate on another page cannot be a target. There is no search box. Also `nextOrder` for a new section or category is `max` over the current page only (page.tsx:98), so with more than one page it can reuse an existing order number (harmless but wrong).
Path to failure: 120 tags exist; "Sports" on page 1 and "sports." on page 3 cannot be merged; a junk tag cannot be found without paging through everything.
Checked and not mitigated by: the RPC accepts only `p_after_id`; no name filter, no `referenced` filter.
Impact: the documented cleanup path (rename, merge, delete unused) is unusable at realistic catalog sizes.
Fix: order tags by lower(name); add a name-prefix filter and an "unused only" filter to list_admin_taxonomy and the page; make the merge target a search field that queries the server.
Test: pgTAP: filtered list returns only matching names; e2e: merge a tag from page 1 into one on page 3.
Verify: with 120 seeded tags, find and merge two by search.
Complexity: Medium   Regression risk: Low
Related: LOGIC-001

LOGIC-003 | Medium | High | Confirmed
Title: Tag merge silently changes articles with no revision, version bump, article audit event or clear editor error
Where: 20261116030000_taxonomy_create_and_tags.sql:137-146 (merge branch); check_draft_references in 20261022010100_draft_write_guards.sql:70-85
Problem: merge rewrites `article_tags` for every affected article (including published ones) and deletes the source tag. It does not touch `articles.edit_version`, does not write an `article_revisions` snapshot, and the one audit event is a `tag` event that names only the source id (the target is not recorded). The article activity view for each article shows nothing. An editor who has the article open keeps the old tag id in memory; their next save fails `check_draft_references` (tag count mismatch) and returns the generic `invalid_input`, not a conflict with a reload hint.
Path to failure: administrator merges "Hockey" into "Men's hockey"; editor saves an open draft that carries the old id and sees "invalid"; or an audit reader asks why a published article's tags changed and finds no record on the article.
Checked and not mitigated by: the row lock on the tag (it serializes saves already in progress, not stale browsers); revision capture exists only in draft and lifecycle functions.
Impact: undocumented edits to published articles; confusing save failure for editors.
Fix: in merge, insert a revision and bump `edit_version` for each changed article (or at minimum list affected article ids in the audit metadata); map `invalid_input` caused by a missing tag to a specific "A tag you chose was merged or deleted. Reload." message in the editor.
Test: pgTAP: after merge, an affected published article has a new revision and version; a save carrying the merged id returns a distinct code.
Verify: merge, then read the article's activity and try the stale save.
Complexity: Medium   Regression risk: Medium
Related: LOGIC-004, LOGIC-005

LOGIC-004 | Medium | Medium | Probable
Title: Merged or deleted tag URLs return 404 with no redirect; renamed tags keep an old slug
Where: 20261116030000_taxonomy_create_and_tags.sql:143, :149 (tag removal), :118-121 (rename keeps slug); docs/data-model.md:152 (`slug_redirects` described); no such table exists in any migration (grep of migrations is empty)
Problem: docs promise "previous public paths map to current destinations when slugs or routes change". The table was never built. `/tags/<slug>` of a merged tag becomes a real 404 (page.tsx calls notFound), so search-engine and shared links to the tag archive break. Rename leaves the slug (documented in api-contracts.md:127), so "Men's hockey" can live at /tags/hockey forever. The merge confirmation dialog (tag-controls.tsx:40-47) does not mention that the old address will stop working. Sections and categories behave the same way: slugs are frozen, which is safe, but a rename of a section never updates its URL.
Path to failure: merge a tag that has ranked in search; links 404.
Impact: lost inbound traffic and broken shared links; docs disagree with behavior.
Fix: on merge, store old slug to target slug (a small `tag_slug_redirects` table read by the tag route with a 308), and state in the merge dialog that the old address will redirect. Otherwise correct docs/data-model.md to say redirects are not implemented. (Decision for the owner; this touches public URLs, which AGENTS.md says needs discussion first.)
Test: Vitest: tag route for a merged slug redirects to the target; pgTAP: merge inserts the redirect row.
Verify: request the old tag URL after merge.
Complexity: Medium   Regression risk: Low
Related: LOGIC-003, LOGIC-010

LOGIC-005 | Medium | Medium | Probable
Title: Taxonomy audit events record no names or target, and no screen shows them
Where: 20261116030000_taxonomy_create_and_tags.sql:75-76, :154-155; 20261117020000_taxonomy_delete.sql:62-63; 20261106030100_taxonomy_admin_operations.sql:76-79 (`section.updated`); audit_events columns (20261021040000_content_history.sql:15-27: no metadata column)
Problem: events carry only actor, action, resource type, resource id and correlation id. `tag.merged` has no target id, `tag.renamed` has neither old nor new name, and `tag.deleted`, `section.deleted` and `category.deleted` point at rows that no longer exist, so the name is gone. `section.updated` does not say whether a deactivation or a rename occurred. A grep of src/ for these action strings in audit consumers finds none; the admin audit screens read article activity and membership only.
Path to failure: "who deactivated Sports and when" or "what was merged into what" cannot be answered afterward.
Impact: the audit requirement is met only on paper; no reviewer can reconstruct admin changes.
Fix: add a bounded `detail jsonb` column (allowlisted keys: name, previousName, targetId, active, order, slug) written by the same RPCs, and add a read-only "Taxonomy changes" list to the admin audit page.
Test: pgTAP: after rename, merge and delete, the event detail contains the expected keys and no others.
Verify: read events after each action.
Complexity: Medium   Regression risk: Low
Related: LOGIC-003

LOGIC-006 | Low | High | Confirmed
Title: Deleting an unused section also deletes its protected "Outside of BC" category
Where: 20261117020000_taxonomy_delete.sql:44-46 versus :50 (category branch guards the label; section branch does not)
Problem: the category branch refuses to delete `Outside of BC` (client label still unresolved per product-requirements.md:131), but the section branch runs `delete from public.categories where section_id=p_id` after checking only that no article uses the section. The list also reports the section's in_use without considering the protected category, so the Delete button is enabled.
Path to failure: administrator deletes an empty "Features" section (the seeded section holding On Campus, Outside of BC, Authentic Eagles); the protected category goes with it.
Impact: a category the owner marked as protected is removed; recreation would get a new id.
Fix: in the section branch, return `conflict` if any category of the section has lower(name)='outside of bc' (and set in_use true in list_admin_taxonomy for that section).
Test: pgTAP: delete_taxonomy on an unused section that has that category returns conflict.
Verify: run the test.
Complexity: Small   Regression risk: Low

LOGIC-007 | Medium | High | Confirmed
Title: Names with no Latin letters or digits all get the slug "article" plus a counter
Where: 20261102000000_generated_article_slug_rules.sql:76-85 (`coalesce(nullif(normalized,''),'article')`); used by create_taxonomy (20261116030000...:53) and ensure_tag (20261112050000...:28)
Problem: the slug base lowercases, unaccents and replaces everything outside a-z0-9 with "-". A Chinese, Korean, Arabic or emoji-only name becomes `article`, the next one `article-2`, and so on. Slugs are then frozen forever. Names such as "C#" and "C++" collapse to "c" and "c-2".
Path to failure: a section or tag named in Chinese (plausible for a university paper) becomes /tags/article-3; collides with a real tag named "Article 3".
Impact: meaningless, unstable-looking public URLs for non-Latin names; accidental collisions.
Fix: for taxonomy use a different fallback: when the base is empty use a short hash of the name (for example `t-` plus 8 hex), or reject the name with a message asking for a Latin spelling. Keep article behavior unchanged.
Test: pgTAP: ensure_tag for two distinct non-Latin names yields two slugs that do not start with `article`.
Verify: run the test.
Complexity: Small   Regression risk: Low
Related: LOGIC-008

LOGIC-008 | Low | High | Confirmed
Title: Tag entry accepts control and invisible characters that rename and create reject; Unicode forms are not normalized
Where: 20261112050000_ensure_tag.sql:19-22; src/shared/taxonomy/ensure-tag/ensure-tag.ts:4-7 versus 20261116030000...:97 and taxonomy-curation.ts:7-11 (`\p{Cc}` / `[[:cntrl:]]` checks)
Problem: ensure_tag only collapses whitespace and checks length. Control characters, zero-width spaces and bidi overrides pass (tags_name_check only guards leading and trailing spaces). The admin rename, section and category creation reject control characters. "é" (one character) and "é" (two) are different names under `lower(name)`, so duplicates that look identical are allowed.
Path to failure: an author pastes a tag containing U+200B; it creates an invisible duplicate of "Sports" shown twice in the catalog.
Impact: duplicate-looking tags and confusing admin lists.
Fix: apply the same cntrl check and also reject format characters (`\p{Cf}`) in ensure_tag and its TypeScript schema; NFC-normalize names in TypeScript before sending and compare `normalize(name, NFC)` in SQL.
Test: Vitest and pgTAP: a name with U+200B or U+0007 returns invalid_input; NFC and NFD forms of one word reuse one tag.
Verify: run the tests.
Complexity: Small   Regression risk: Low
Related: LOGIC-001, LOGIC-007

LOGIC-009 | Low | High | Confirmed
Title: One `conflict` code and one message cover six different causes
Where: 20261116030000...:62-63, :115, :119, :150; 20261117020000...:41, :50; 20261111050100_admin_input_guards.sql:49-60; src/frontend/features/taxonomy/components/admin-taxonomy/use-curation.ts:14-15
Problem: `conflict` means duplicate name, stale version, parent inactive, protected label rename, deactivation blocked by published or archived stories, delete blocked by use, and tag duplicate on rename. The administrator sees: "That name is taken, or the item changed or is in use. Reload to review it." A reload is the wrong advice for a duplicate name. The `unavailable` message ("The result is uncertain") is also shown for plain database errors from update (`when others`).
Impact: administrators cannot tell what to fix; support burden.
Fix: add result codes (`name_taken`, `in_use`, `stale`, `parent_inactive`, `protected`) to the contract (needs owner approval per C-08's precedent) or return a `reason` field with the same `conflict` code, and map each to its own message.
Test: pgTAP and Vitest: each cause returns its own reason; UI shows its own text.
Verify: trigger each cause.
Complexity: Medium   Regression risk: Low
Related: DEFERRED C-08

LOGIC-010 | Low | High | Confirmed
Title: Three docs still say tags are read-only and cleanup is a follow-up
Where: docs/api-contracts.md:125 ("Tags are read-only pending an approved normalization rule"); docs/data-model.md:78 ("Tags remain read-only in the administrator catalog; cleanup of unused tags is a follow-up"); docs/security-and-permissions.md:82 ("no application insert/update/delete grants" is true for grants but line 86 repeats "Tags are read-only... Unused-tag cleanup is a follow-up"); docs/data-model.md:152 (slug_redirects not built)
Problem: since 20261116030000 administrators rename, merge and delete tags and create and delete sections and categories (api-contracts.md:127 is right; the lines above contradict it). security-and-permissions.md has no entry for who may delete taxonomy.
Fix: update the three passages, add `delete_taxonomy` to the API contract and permission matrix, and mark slug_redirects as proposed.
Test: none. Verify: read the docs against the RPC list.
Complexity: Small   Regression risk: Low

LOGIC-011 | Low | Medium | Probable
Title: Deactivating a section or category used only by drafts or in-review stories makes those stories unsaveable and unpublishable with a generic error
Where: 20261117020000...; 20261111050100_admin_input_guards.sql:46-60 (blocks only published and archived); check_draft_references (20261022010100_draft_write_guards.sql:81-82, requires active section and in-section active categories); is_publication_ready (20261104010000_published_article_edit.sql:21)
Problem: drafts and in-review articles do not block deactivation, but every save of them then fails `check_draft_references`, so even an unrelated edit returns `invalid_input`. The UI warning (taxonomy-controls.tsx:110-111, "will need repair before saving") does not say how many stories or who owns them, and the author sees only a generic save failure.
Path to failure: administrator hides a category; an author mid-draft clicks Save and loses confidence in autosave.
Impact: bounded to drafts, recoverable by choosing a different category, but confusing.
Fix: show the count of draft and in-review stories on the deactivate confirmation; give the editor a specific message when its section or category is inactive.
Test: Vitest: the editor shows the inactive-selection message on `invalid_input` when the selected section is inactive.
Verify: deactivate a category used by a draft and save the draft.
Complexity: Small   Regression risk: Low

LOGIC-012 | Low | Medium | Probable
Title: Creating more than 100 active sections or 1,000 active categories blanks the whole public navigation
Where: 20261112010000_site_social_links.sql:94-98 (fails rather than truncates); create_taxonomy has no cap (20261116030000...:21-73)
Problem: create_taxonomy accepts unlimited rows, while the public navigation projection returns unavailable past the bounds, which removes the menu and footer for all readers.
Impact: administrator-only trigger, large blast radius.
Fix: reject creation with a clear message at 100 sections and 1,000 categories.
Test: pgTAP: the 101st active section returns a limit code.
Verify: run the test.
Complexity: Small   Regression risk: Low

LOGIC-013 | Low | Medium | Probable
Title: Retrying an uncertain "create section" drops the first category the administrator asked for
Where: src/frontend/features/taxonomy/components/admin-taxonomy/create-taxonomy-form.tsx:60-74; use-curation.ts:46-48 (retry runs the stored command only)
Problem: the first category is created as a second call after createSection succeeds. If the first call returns `unavailable`, the form shows "Retry original request"; the retry replays only createSection, and the category step never runs. The form was already reset by `onDone` only on success, so the typed category stays visible but is not submitted.
Impact: a section is created without the category and no message says so.
Fix: make the retry re-enter submit (or create section and first category in one RPC).
Test: Vitest: after an `unavailable` then successful retry, createCategory is called.
Verify: run the test.
Complexity: Small   Regression risk: Low

## Handoffs
- 20261112050000_ensure_tag.sql:16: ensure_tag shares the draft-save quota, so abusive tag adds can starve autosave (security reviewer: rate-limit design).
- src/backend/articles/draft-options/draft-options.ts:32: unbounded catalog read per editor load (performance reviewer).

## Decision challenges
None.

## Examined with no findings
- Request receipts, fingerprints and retry replay for create, update, rename, merge and delete: read in full, consistent (replay before auth re-check only returns the actor's own result). Versioned updates and stale-version conflicts: correct, with an overflow guard.
- Advisory lock ordering (taxonomy lock then tag-creation lock) between ensure_tag, merge, delete and draft saves: read, no inversion found.
- Administrator-only enforcement in the server actions and SQL (action checks role, RPC re-checks active administrator and profile): no gap found.
- Search after tag rename or merge: names are read at query time (20261110010200_private_search_candidates.sql:32), so results update immediately.
- Public navigation order is deterministic (order, then slug).
- Deactivation of a section or category with published or archived stories is blocked and serialized with publication (taxonomy-races.test.ts).

## Not examined
- Public section, category and tag page components beyond the 404 and noindex behavior; sitemap tag handling beyond docs.
- pgTAP files 056, 057 and the draft-taxonomy-fields tests were only grepped.
- No runtime checks were run (no database, no tests).

## Top five by priority
1. LOGIC-001 (unbounded tag minting and whole-catalog editor load)
2. LOGIC-002 (admin tag list unusable for cleanup past 50 tags)
3. LOGIC-003 (merge changes published articles without a record)
4. LOGIC-005 (audit events carry no detail and are not shown)
5. LOGIC-007 (non-Latin names get slug "article")
