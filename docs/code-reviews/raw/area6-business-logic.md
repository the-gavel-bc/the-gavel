# Area 6 homepage curation: business-logic review (LOGIC-)

Code root: /private/tmp/the-gavel-uiux (1491a5c). Read-only. Nothing was executed.
Intended behavior taken from: docs/product-requirements.md:23, docs/api-contracts.md:129-131 and 253-255, docs/security-and-permissions.md:88-90 and 305-307, plan 2026-11-07-homepage-curation.md, and DEFERRED.md. Findings already deferred (C-10, C-11, C-17, C-18, C-23) are not repeated.

Summary of what holds: slot counts (1 lead, 4 featured, 4 read this), global uniqueness, ordering and the administrator-only rule agree across the pure arrangement rules (homepage-arrangement.ts), the Zod command (homepage-command.ts) and SQL (save_homepage_selections). Versioning, request receipts (payload hash, replay before version check), the advisory plus row lock order, and the scoped delete are sound. The problems are in what the editor treats as "saved" and in eligibility parity.

```text
LOGIC-001 | Medium | High | Confirmed
Title: Editor starts from the fallback-filled view, so the first save freezes automatic stories into permanent picks
Where: src/app/(dashboard)/dashboard/admin/homepage/page.tsx:28-61; src/backend/homepage/homepage-curation/homepage-curation.ts (saved is parsed but unused); src/frontend/features/homepage/components/admin-homepage/homepage-editor.tsx:58,153
Problem: The page passes `curation.effective` (saved picks plus newest-published filler) as the editor's `saved` prop, and the editor uses it as both the working choices and the Discard baseline. The raw `saved` block returned by get_admin_homepage_curation is never read. save() then sends all slots.
Path to failure: Only a lead is curated; the page shows that lead plus 4 Featured and 4 Read This filler stories. The admin swaps one Featured story and saves. The payload holds 9 ids, so SQL stores 9 explicit picks (changed=true). From then on, newly published stories no longer enter Featured or Read This until an admin empties those slots. Docs (product-requirements:23) say missing selections fall back to the newest stories, which implies automatic slots stay automatic. The same mechanism silently drops saved picks that are currently ineligible (archived, section or owner deactivated): they are invisible in the editor and are deleted by the next save, so restoring the article later does not bring it back to its slot, contrary to "later archival retains the saved link" (api-contracts:131).
Checked and not mitigated by: SQL compares against raw saved rows, so it cannot tell filler from picks; no UI marks a card as automatic; dirty check compares against the effective baseline.
Impact: The homepage silently stops refreshing in slots the admin never chose; admins cannot tell chosen from automatic.
Fix: Needs an owner decision (see Decision challenges). Smallest: load the editor from `saved` limited to published stories, render the effective fallback as read-only "automatic" placeholders, and send only chosen stories.
Test: Vitest page test: saved has only a lead, effective has 9; assert the editor shows 1 choice and the save payload has featured=[] and readThis=[]. pgTAP: archive a saved pick, save an unrelated change, restore it, assert behavior per the decision.
Verify: Curate only the lead, publish a new story, confirm it appears in Featured without any admin action.
Complexity: Medium   Regression risk: Medium
Related: LOGIC-002

LOGIC-002 | Medium | High | Confirmed
Title: Save accepts published stories that the public homepage will skip (inactive section or owner, unfinalized main image); the library offers them
Where: supabase/migrations/20261107020300_homepage_scoped_delete.sql:36 (status='published' only); supabase/migrations/20261111020000_homepage_eligible_slots.sql (private.is_homepage_card_eligible); src/backend/homepage/homepage-curation/homepage-stories-action.ts:27-30
Problem: Slot resolution (and so the live page and the admin preview) requires a published article, an active section, an active owner and no unfinalized main image. Save validation and the story library check only status='published'.
Path to failure: A story in a deactivated section appears in the library; the admin places it as lead and saves; save returns ok and the UI shows "Homepage selections saved" with the story in the lead slot (baseline = choices, never reloaded). The live homepage shows a different lead. After a reload the story is gone from the editor. No message explains why. Same for an article whose owner profile was deactivated.
Checked and not mitigated by: pgTAP 040 tests the fall-through on the read side only; nothing tests that save refuses or flags ineligible picks.
Impact: Admin believes a story is on the homepage when it is not.
Fix: In save_homepage_selections count eligible rows with private.is_homepage_card_eligible and return invalid_input otherwise; have the library action mark or exclude ineligible stories (needs a small RPC or a join on section and owner).
Test: pgTAP: deactivate the section, save that article as lead, expect invalid_input; same for inactive owner. Vitest: library item flagged ineligible disables its Add buttons.
Verify: Repeat the scenario; save is refused with a clear message.
Complexity: Small (SQL) to Medium (library)   Regression risk: Low
Related: LOGIC-001, LOGIC-003

LOGIC-003 | Low | High | Confirmed
Title: A stale pick fails the whole save with a message that names no story and points at archived picks the editor cannot show
Where: src/frontend/features/homepage/components/admin-homepage/homepage-editor.tsx:34-36,160-163; story-library.tsx (pages cached in state, never refreshed after save); SQL invalid_input at 20261107020300:36-37
Problem: invalid_input carries no ids. The message says "Remove archived selections before saving", but the editor only ever holds published stories (see LOGIC-001), so the admin has nothing visible to remove. The cached library pages keep showing stories another administrator archived.
Path to failure: Admin A archives a story; admin B (library already loaded) adds it and saves; the whole payload is rejected; the only recovery offered is "Reload selections", which discards all of B's unsaved edits.
Checked and not mitigated by: the client status check (homepage-editor.tsx:160) compares a status that is hard-coded to "published" for slot stories and loaded once for library stories.
Impact: Friction and lost edits in a two-administrator setting; no data harm.
Fix: Return the rejected ids from SQL (add `invalidIds` to the result) and have the editor drop or mark exactly those; or refetch library statuses on invalid_input. Reword the message.
Test: Vitest: invalid_input with invalidIds removes only those stories and keeps other edits.
Verify: Archive a staged story in another tab, save; only that card is flagged.
Complexity: Medium   Regression risk: Low
Related: LOGIC-001

LOGIC-004 | Low | Medium | Probable
Title: Retry and replay states can mislead or trap the editor
Where: src/frontend/features/homepage/components/admin-homepage/homepage-editor.tsx:144-156,176-198
Problem: (a) `setRetry(... code==="unavailable" || retry!==null ? command : null)` keeps the retry (and blocked=true) after a retried command returns any failure, and the Reload button is shown only for conflict, request_conflict and invalid_input. After a persistent "unavailable" the admin has Retry only, no Discard or Reload (the navigation guard also stays on). (b) A replayed receipt returns the original version; if another admin saved in between, the UI still shows "Homepage selections saved" and sets baseline to its own choices though the live arrangement is the other admin's. The next save then conflicts.
Path to failure: (a) Server unavailable for several minutes: admin cannot discard or leave without the browser's leave prompt. (b) Save times out client-side but commits; admin B saves; admin A retries and sees success.
Checked and not mitigated by: receipt logic itself is correct (hash compared, replay before version check; pgTAP 028 covers replay after a later change). Probable only because the browser behavior was not executed.
Impact: Low; recovery exists (hard reload).
Fix: Show Reload (and Discard) whenever retry is set; on a replay with a version lower than the current one, refetch instead of reporting saved.
Test: Vitest: unavailable twice shows Reload; replayed=true triggers a refresh of saved state.
Verify: Simulate failing action; confirm Reload offered.
Complexity: Small   Regression risk: Low
Related: none

LOGIC-005 | Low | Low | Needs runtime check
Title: Latest strip and section rows use weaker eligibility than the slots, and one bad card blanks the whole homepage
Where: supabase/migrations/20261109090100_public_homepage.sql:10-23 (latest, sections); supabase/migrations/20261109090000_homepage_projection_helpers.sql (homepage_card_map returns null if any card has an unfinalized main image); contrast 20261111020000 (slots use is_homepage_card_eligible)
Problem: Slots fall through when a story has an unfinalized main image, but latest and per-section lists do not apply that test. If such a story is among the newest three or the newest four of a section, card_map returns null and get_public_homepage returns kind "unavailable" for everyone.
Path to failure: A main-image link pointing at an asset not in status finalized. Normal flows prevent it (mark_article_image_for_removal refuses linked assets, editor_role_review.sql:332-335), so it needs the purge_article_image takedown tool or a data fault.
Checked and not mitigated by: the 040 test covers slots only.
Impact: Whole public homepage down until the data is fixed. Low likelihood.
Fix: Apply private.is_homepage_card_eligible in the latest and section selects.
Test: pgTAP: purge a main image of a newest story that is not a pick; expect kind "ok".
Verify: Run the new pgTAP case.
Complexity: Small   Regression risk: Low
Related: LOGIC-002

LOGIC-006 | Low | High | Confirmed
Title: Story library is ordered by last edit and its search rejects ordinary headline punctuation
Where: src/backend/articles/admin-article-queries/admin-article-queries.ts:158-159 (order updated_at desc); story-library.tsx:11 and admin-article-queries.ts:13-17 (letters, digits, space, apostrophe, hyphen only)
Problem: Curation wants newest published stories, but the library shows stories by most recent edit, so a typo fix on an old story floats it to the top. Searches containing a colon, comma, question mark, ampersand or a typographic apostrophe are refused with a notice, so a title cannot be searched by pasting it.
Path to failure: Paste "Why BC's budget: what changed?" into Search; the notice says only letters, numbers, spaces, apostrophes and hyphens are accepted.
Checked and not mitigated by: the restriction is shared with the admin list, so it is deliberate for LIKE safety, but not for a title search.
Impact: Friction when picking stories; no data risk.
Fix: For the library, order by published_at desc,id desc (cursor needs the new key) and escape % and _ so more punctuation is allowed.
Test: Vitest: a search with a colon is accepted; ordering follows published_at.
Verify: Manual search with a punctuated title.
Complexity: Medium   Regression risk: Low
Related: none

LOGIC-007 | Low | High | Confirmed
Title: Dropping or adding a library story onto an occupied lead silently discards the old lead; dragging a row story swaps it
Where: src/frontend/features/homepage/components/admin-homepage/homepage-arrangement.ts:122 and addStory (lead branch); placeStory swap branch for slot-to-lead moves
Problem: Two different rules for the same gesture. Library to lead replaces and drops the previous lead from the arrangement; row to lead moves the previous lead into the vacated slot. The announcement only says "X placed in Lead story".
Path to failure: Admin drags a library card onto the lead; the previous lead vanishes (and, with LOGIC-001, the lead is persisted without it).
Checked and not mitigated by: the unit tests assert only the swap case.
Impact: Minor surprise; reversible with Discard before saving.
Fix: Either move the displaced lead to the first free Featured slot (or refuse when full) or announce "replaced X".
Test: Vitest on placeStory/addStory: library story onto occupied lead keeps or announces the old lead.
Verify: Unit test.
Complexity: Small   Regression risk: Low
Related: none

LOGIC-008 | Informational | High | Confirmed
Title: The homepage audit event records that something changed, not what
Where: supabase/migrations/20261107020300_homepage_scoped_delete.sql (audit insert: actor, action, resource, correlation id only)
Problem: homepage.updated has no before or after ids, so the audit log cannot show which story was displaced, and a curated link removed by article deletion (20261107041300:31-37) writes the same bare event.
Impact: Weak accountability for a front-page editorial decision; no present harm.
Fix: Add bounded metadata (counts, or the three id lists, max 9 ids) if the audit table has a metadata column; otherwise accept.
Test: pgTAP: save writes an event whose metadata lists the new lead id.
Complexity: Small   Regression risk: Low
Related: none

LOGIC-009 | Informational | High | Confirmed
Title: Test and documentation gaps for the curation concurrency and the stale contract text
Where: scripts/draft-concurrency/homepage-races/homepage-races.test.ts (only selection versus archive); docs/api-contracts.md:131 ("Public composition remains planned"); docs/security-and-permissions.md:90
Problem: No concurrency test for two administrators saving at the same expected version with different request ids (one must win, one must get conflict), nor save versus delete_archived_article of a selected story. Lock order reads as consistent (save: advisory lock, curation row, article share; delete: curation row, article update) but is unproven. The contract text still says public composition is planned although it is implemented (api-contracts.md:255), and no doc states that the editor shows the effective view (LOGIC-001).
Impact: Regressions in lock order would not be caught.
Fix: Add the two race cases to homepage-races and correct the stale sentences.
Test: Race test: two Promise.all saves at version N with different request ids give exactly one ok and one conflict; save versus delete leaves no selection row for the deleted article.
Complexity: Small   Regression risk: Low
Related: none
```

## Handoffs
- src/app/(dashboard)/dashboard/admin/homepage/page.tsx:30: library images use the public media route for effective cards; an unfinalized main image would show a broken tile (UI lane).
- Design/accessibility of drag and drop, sticky save bar and the keyboard path were not reviewed (area 12).

## Decision challenges
- DECISION-CHALLENGE on LOGIC-001: product-requirements.md:23 and the plan say "missing selections fall back to newest stories". Please confirm whether filler shown in the editor should become permanent picks on save (current behavior) or stay automatic.

## Examined with no findings
- Slot counts, uniqueness and ordering across arrangement.ts, command schema and SQL (read in full; parity holds).
- Versioned write, receipts, replay, max-version guard, scoped delete, lock order versus delete_archived_article (migrations read in full).
- Public resolver and homepage reader behavior for archived, deactivated section and owner, empty and partial curation, and the no-curation fallback (read; matches docs and pgTAP 040).
- Publication date and backdating: published_at stays the single ordering key (publication_date migration), so a backdated curated story keeps its slot and a backdated fallback story sinks; consistent with ADR 0013. Restore keeps published_at.
- Administrator-only rule: page, server actions and SQL (is_active_administrator includes eligible identity) all enforce it.
- Public homepage page is force-dynamic and the reader client is no-store, so saves are live on the next request.

## Not examined
- Playwright admin-homepage spec (stale), CSS, SlotCard keyboard and ARIA details, pgTAP 028 and 040 beyond targeted lines, homepage-editor and arrangement unit tests beyond titles, home hero/featured components rendering, audit UI rendering of homepage events.

## Top five by priority
1. LOGIC-001  2. LOGIC-002  3. LOGIC-003  4. LOGIC-005  5. LOGIC-004
