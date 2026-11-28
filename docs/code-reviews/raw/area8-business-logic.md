# Area 8 business-logic review: profiles and one-off credits

Code root: /private/tmp/the-gavel-uiux. Read-only static review; nothing executed. ID prefix LOGIC-. Not re-reported: C-10/C-11 (anonymous and authenticated `profiles` read policies), media/photo pipeline.

Assumptions: intended behavior is taken from `docs/api-contracts.md` "Contributor discovery and guest creation" (one-off credits, 2026-11-16) and `docs/data-model.md` line 231 (a one-off credit is its own row, never matched by name, never shown as a link). `docs/product-requirements.md` is silent on the five-credit cap and on one-off credits.

LOGIC-001 | High | High | Confirmed
Title: Text typed into a contributor box is not committed; the credit silently stays the previously selected person
Where: src/frontend/features/contributors/components/draft-contributor-fields/contributor-combobox.tsx:164-176 (and :105-111 `select`); draft-contributor-fields.tsx:172
Problem: `onChange` only does `setText(e.target.value)` and sets the search query. The credit changes only inside `select()`, which calls `onSelect`. There is no blur, submit or save handler that resolves the typed text, and `Enter` with no highlighted option does nothing (`active` is -1).
Path to failure: Editor clicks "Add contributor" (row is pre-filled with a person, see LOGIC-002), types "Jane Doe" in the box, does not click a result, clicks Save. The box still reads "Jane Doe" but the saved credit is the pre-filled person. The article is published with the wrong name. Nothing is flagged (`validateDraftSelections` only checks that the id is in the options list).
Checked and not mitigated by: validation in draft-selections.ts (id membership only), server (cannot know intent), tests (no test for typed-but-unselected text).
Impact: Wrong or missing public credit on published stories; hard to notice because the visible field text disagrees with stored state.
Fix: Track "text differs from selected label" per row; block save with an inline error ("Choose a result or add this name as a one-off credit") or revert the text on blur. Minimal: on blur, if text is not the selected label, reset it to the label and show the status line.
Test: component test: type "X" in row 1 without choosing; blur; assert text reverted or the save is blocked with the message.
Verify: browser: add contributor, type, click Save, confirm the credit list matches the visible names.
Complexity: Small   Regression risk: Low
Related: LOGIC-002

LOGIC-002 | Medium | High | Confirmed
Title: "Add contributor" pre-selects the alphabetically first profile of the whole site
Where: src/frontend/features/contributors/components/draft-contributor-fields/draft-contributor-fields.tsx:171-175 (`profileId: options[0]?.id ?? ""`); src/backend/articles/draft-options/draft-options.ts:46-53
Problem: A new row is created already crediting `options[0]`, the first active profile by display name. `options.contributors` is every active profile, including credit-only rows made for other articles (see LOGIC-003). The row looks complete, so an unchanged row is a valid credit.
Path to failure: Any editor adds a row and forgets to change it: the first-named person (often a one-off name from an unrelated article) is credited as writer. With zero profiles the id is "" and the user gets the generic "Choose up to 5 available contributors" message.
Checked and not mitigated by: validation (id exists in options), server (valid uuid).
Impact: Silent mis-credit; contradicts "one-off credit appears only on this article".
Fix: Add rows with no person selected (empty `profileId` state held in the row) and require a choice before save; do not default to any profile.
Test: add row; assert save is blocked until a person is chosen and the row has no default person.
Verify: unit test plus a manual add-and-save.
Complexity: Small   Regression risk: Low
Related: LOGIC-001, LOGIC-003

LOGIC-003 | Medium | High | Confirmed
Title: Draft options load every active profile, including all one-off credit rows, for every editor page view
Where: src/backend/articles/draft-options/draft-options.ts:46-53; RLS `profiles_authenticated_read` (`using (active or ...)`, supabase/migrations/20261017000000_foundation_identity.sql:94)
Problem: `readAll` pages through `profiles where active` with no `auth_user_id` filter. Since 20261116020000 each typed credit creates a permanent row, so the list grows with every credit ever typed and is sent to the browser on every editor load. It also hands every member the names of one-off credits from other authors' unpublished drafts. Search was restricted to account holders, but this list was not.
Path to failure: Any editor, any article: `getDraftOptions` runs. After a few thousand credits this is several 500-row reads per page plus a large client payload.
Checked and not mitigated by: `search_contributors` (restricted, but the options query is separate); no cleanup of orphans (docs/data-model.md:231 states they are kept).
Impact: Growing editor latency and payload; draft-credit names visible to all members; combobox must resolve selected labels from the full list.
Fix: Load only account-linked profiles plus the profiles already credited on this draft (join `article_contributors`); resolve labels for selected rows from that.
Test: seed 600 credit-only rows; `getDraftOptions` returns only linked profiles plus the draft's own credits, with no extra page reads.
Verify: row count of the options result against the seed.
Complexity: Medium   Regression risk: Medium (unavailable-selection handling reads the same list)
Related: LOGIC-002, LOGIC-004

LOGIC-004 | Medium | Medium | Probable
Title: One-off credits take real author slugs permanently, so member author URLs get suffixes; orphans are never removed
Where: supabase/migrations/20261116020000_one_off_credits.sql (create_guest_contributor: `private.allocate_profile_slug(p_display_name,null)`), supabase/migrations/20261106020000_contributor_profile_storage.sql:50-64; guard trigger 20261106020200 freezes slugs on publish
Problem: Credit-only rows share the unique slug namespace with members. The allocator derives a readable slug from the name and never reuses one. Non-Latin names collapse to the base "author" (`profile_slug_base`).
Path to failure: An editor types "Sam Lee" as a one-off credit three times (two typo fixes included). Rows take sam-lee, sam-lee-2, sam-lee-3. A member Sam Lee claims an invitation later and gets sam-lee-4, which is frozen at first publication and is the public URL. Replacing or retyping a one-off credit (there is no rename) leaves the old row orphaned forever; creation also consumes the shared draft-write quota (30 per 60 s).
Checked and not mitigated by: public pages (credit-only slugs are hidden, but they still occupy the unique index), data-model note on orphans (accepted for revisions, but not for slugs).
Impact: Ugly or unpredictable member author URLs; slug space and the profiles table fill with unreachable rows; editors also see these slugs in the combobox label "Name (slug)".
Fix: Give credit-only rows a non-colliding slug such as `credit-<uuid>` and never derive it from the name; optionally delete credit-only rows with no `article_contributors` and no revision reference in the daily cleanup.
Test: pgTAP: create a one-off "Sam Lee", then claim a member "Sam Lee"; assert the member slug is `sam-lee`.
Verify: that test, plus existing 058 (which currently asserts `new-guest-3` and must be updated).
Complexity: Small (slug) / Medium (orphan cleanup)   Regression risk: Low
Related: LOGIC-003

LOGIC-005 | Medium | Medium | Probable
Title: After the contributor admin screens were removed, nobody can moderate or retract a member's public profile
Where: supabase/migrations/20261116020100_remove_contributor_admin.sql (drops list, save, deactivate and manage functions); only own-profile writers remain (save_own_public_profile, set/remove_own_profile_photo)
Problem: `profiles.active` is no longer set false anywhere (no remaining writer; `grep "update public.profiles"` shows only own-profile and photo writers). Membership deactivation does not touch the profile. A deactivated member cannot edit their own profile (membership must be active), so their biography, name and photo stay public indefinitely, and an administrator cannot edit, hide or remove them.
Path to failure: A member leaves, or writes an inappropriate biography; the administrator has no screen or function; the only path is hand-written SQL. No runbook covers it (docs/runbooks has none for profiles; the photo purge runbook is media-only).
Checked and not mitigated by: purge_article_image covers article images only; ADR/doc says inactive membership "does not retract" a biography (deliberate for journalism, but moderation is not addressed).
Impact: Public-facing content that staff cannot remove; the PRD (lines 44 and 104) still promises administrators manage contributors.
Fix: Decision needed. Either add a small admin-only function (deactivate public page, clear biography/photo) with audit, or write a runbook and update the PRD to say this is database-only.
Test: pgTAP: an administrator can clear another member's biography; an author cannot.
Verify: new pgTAP plus runbook rehearsal.
Complexity: Medium   Regression risk: Low
Related: LOGIC-006, LOGIC-009

LOGIC-006 | Low | Medium | Probable
Title: Deactivated or former members stay suggested for new credits
Where: supabase/migrations/20261116020000_one_off_credits.sql (search_contributors filters `active and auth_user_id is not null`, never membership state)
Problem: Membership deactivation leaves `profiles.active=true` (see LOGIC-005), so a deactivated person is still returned by `search_contributors`, listed in draft options and keeps a public author page.
Path to failure: Search "ana" after deactivating Ana in the staff list: she still appears.
Checked and not mitigated by: pgTAP 058 only tests the profile `active` flag, not membership.
Impact: Possibly intended for alumni; if not, new credits and links go to people who left. Product decision, not a clear defect.
Fix: Decide. If former staff should be creditable, document it; otherwise join `memberships` for suggestions only (published credits and pages stay).
Test: pgTAP: deactivate membership; assert search result (matches the decision).
Verify: same.
Complexity: Small   Regression risk: Low
Related: LOGIC-005

LOGIC-007 | Low | Medium | Confirmed
Title: An article is listed on its owner's author page even when the owner is not named anywhere on it
Where: supabase/migrations/20261109030000_public_article_list.sql:69 (`when 'author' then p.slug=p_primary or exists (...)`) versus src/frontend/features/reader/components/article-header/article-header.tsx:8-13 and article-credits.tsx (owner shown only when no writer is credited)
Problem: The archive matches owner OR any credited role (writer, editor, creative). The byline and credit lines show the owner only when there is no writer. With one-off writers this is now common (an editor owns a draft written by a typed name).
Path to failure: Editor Pat owns an article credited to one-off writer "Jo". Pat's author page lists the article; the article page never names Pat. Also, someone credited only as photographer is listed as an author.
Checked and not mitigated by: api-contracts.md:9 documents "owner-or-contributor" scope, so this is documented behavior, but reader-facing it contradicts the byline.
Impact: Readers see stories under people who are not credited on them; the owner (a staff member) is publicly associated without a credit.
Fix: Decision. Either restrict the archive to writer credits plus owner only when no writer (as the byline does), or show owner in the credits.
Test: pgTAP: article owned by A with writer credit B; archive for A is empty, for B has it.
Verify: same.
Complexity: Small   Regression risk: Medium (changes archive counts and sitemap authors)
Related: none

LOGIC-008 | Low | Medium | Probable
Title: Five-credit cap exists only in the interface; one error message covers four different failures
Where: src/frontend/features/articles/draft-selections/draft-selections.ts:4,30-46; src/shared/articles/draft-contract/draft-contract.ts:336 and supabase/migrations/20261121010000_publication_date.sql:96 (limit 32); draft-contributor-fields.tsx:163
Problem: The server, the contract and SQL accept 32; the interface rejects more than 5 and disables "Add contributor". The cap is in no document (commit 3058112 only). The same message "Choose up to 5 available contributors, each with a different role for the same person" shows for overflow, unavailable person, duplicate pair and bad role.
Path to failure: An article already holding more than 5 credits (older article, another client, or seed) cannot be saved from the editor for any edit until credits are removed, and the message does not say which problem applies.
Checked and not mitigated by: no pgTAP/TS test for the 5 versus 32 gap.
Impact: Blocked saves on legacy articles; confusing guidance. Large desks (many creatives) hit the cap.
Fix: Pick one limit and document it in the PRD; show separate messages; allow saving an over-cap legacy article (warn, do not block) or raise the cap.
Test: draft with 6 credits: save is allowed or gets a count-specific message.
Verify: unit test of `validateDraftSelections`.
Complexity: Small   Regression risk: Low
Related: none

LOGIC-009 | Medium | High | Confirmed
Title: Documentation still describes removed guest and administrator behavior
Where: docs/api-contracts.md:311 ("a case-insensitive active name match returns created:false"; "administrator three-argument operation remains available"); docs/data-model.md:62,233 ("reuses an active case-insensitive match"; administrators "retain profile editing/deactivation"); docs/security-and-permissions.md:65,337 ("Case-insensitive existing names are returned for selection"; "Administrators alone edit or deactivate other contributors"); docs/api-contracts.md:34 ("Active guests ... remain valid"); docs/product-requirements.md:44,104 (administrators manage contributor profiles)
Problem: SQL (20261116020000) always creates a new row, drops the administrator operation, hides guest pages, and pgTAP 058 asserts `created` true for repeated names. `created`/`replayed` in `guestContributorResultSchema` (src/shared/contributors/guest-contributor/guest-contributor.ts) are therefore a stale contract.
Path to failure: A future change follows the docs and re-adds name reuse or the admin screen, or an editor believes typing an existing name links the existing person.
Checked and not mitigated by: AGENTS.md says docs must be updated with code; line 115-117 and 309 were updated, the rest were not. Found no dangling routes, links or tests for the removed admin screens (grep for `admin/contributors` and the four dropped functions finds only the docs line 117 and generated types are not affected).
Impact: Misleading authoritative docs, including the PRD.
Fix: Edit the listed lines; remove the "reuses match" sentences; update the PRD; keep `created` or drop it from the schema deliberately.
Test: none (documentation); optionally a doc grep check.
Verify: grep for "created:false", "three-argument", "Administrators alone edit" returns nothing.
Complexity: Small   Regression risk: Low
Related: LOGIC-005

LOGIC-010 | Low | High | Confirmed
Title: Own-profile validation and retry handling are coarse
Where: src/frontend/features/profiles/components/profile/own-profile-form.tsx:46-55,62-72,115-130
Problem: (a) Any rejection (trailing space, control character, empty, 5,001 characters) shows "Check the display name and biography" and a trailing space is rejected rather than trimmed. (b) A whitespace-only biography passes (`biography || null` only maps the empty string) and is stored as blank text. (c) After an "unavailable" result, the form is locked (`blocked`); if the retry then returns `invalid_input` or `forbidden`, `retry` stays set, inputs stay disabled and only "Retry original request" is shown; the Reload button exists only for conflict and request_conflict.
Path to failure: Type a name with a trailing space and save; or lose network once, then get forbidden on retry.
Checked and not mitigated by: SQL checks match, so no bad data is stored beyond (b).
Impact: Friction; a stuck form that needs a manual page refresh.
Fix: Trim name and biography before submit; show field-specific messages; clear `retry` (or show Reload) for any non-unavailable failure.
Test: component test: forbidden on retry unlocks the fields or shows Reload; whitespace biography stores null.
Verify: unit tests.
Complexity: Small   Regression risk: Low
Related: none

LOGIC-011 | Low | Medium | Confirmed
Title: Contributor search ranks alphabetically, not by relevance, and caps at ten
Where: supabase/migrations/20261116020000_one_off_credits.sql (search_contributors `order by display_name,id limit 10`, `position(lower(q) in lower(display_name))>0`); contributor-combobox.tsx:90-93
Problem: Substring matches sort by name only; a prefix or exact match is not preferred. Short queries ("an") return the first ten alphabetical containing it, so the intended member may be missing. The "Add as one-off credit" option is hidden only when an exact name is among those ten results, so a member beyond ten can be duplicated as a one-off with the same name (plain text, no link, no author-page credit).
Path to failure: A desk with 30 members; type "al"; the wanted person is eleventh.
Checked and not mitigated by: the user can type more; no test for ordering beyond ten.
Impact: Some members credited as unlinked one-offs by mistake.
Fix: Order by exact match, then prefix, then substring, then name; make the create-option check call the server (or a second exact-name query).
Test: pgTAP: 12 names containing "al"; exact "Al Lee" sorts first.
Verify: same.
Complexity: Small   Regression risk: Low
Related: none

## Handoffs
- Security: `profiles` readable by every authenticated member with `auth_user_id` and biography (already C-10/C-11); `create_guest_contributor` lets any member create unbounded permanent rows at 30 per minute (shared draft quota), no total cap.
- Accessibility: contributor combobox sets `aria-expanded` but never clears `aria-activedescendant` when options change; status paragraph is announced twice (contributor-combobox.tsx near line 205).
- Architecture: `private.manage_contributor_profile` removal leaves `profile_write_receipts.operation` values for 'create'/'deactivate' unused; check for a cleanup note.

## Decision challenges
None. The one-off credit design (own row per credit, no link) is accepted; LOGIC-004 only asks for a separate slug namespace.

## Examined with no findings
- Reader rendering of credits (article-header.tsx, article-credits.tsx, card projection patch in 20261116020000): null slug handled in byline, credit lines and Zod schemas; detail, cards, homepage cards, author archive and sitemap are all patched and none is redefined later (checked migrations after 20261116020000). Medium depth.
- Public author page route and anonymous profile policy for credit-only rows (404 via policy). Medium depth.
- Own-profile SQL (save_own_public_profile): version check, receipt replay, slug freeze, lock order and error path. Medium depth.
- `guard_published_profile_references` trigger: slug freeze and inactive block remain coherent now that no profile can be deactivated. Light depth.
- Draft contract parity for credits (TypeScript contract versus SQL: role set, duplicate pair rule, displayOrder range, 32 cap, canonical sort): matches. Medium depth.
- Removal of contributor admin screens: no remaining routes, nav links, actions, e2e references or tests; only docs (LOGIC-009).

## Not examined
- Published-article credit edits (20261104010000 save_published function) and archived/deleted articles' credits; revision snapshot restore with credits.
- pgTAP 027 and 064 content; e2e specs (stale and known red).
- Public search candidates function's use of credit names (assumed to use the patched card projection).
- profile-photo actions (media lane).

## Top five by priority
1. LOGIC-001 typed text is not committed (wrong person credited).
2. LOGIC-002 "Add contributor" defaults to an arbitrary profile.
3. LOGIC-004 one-off rows take member author slugs; orphans stay.
4. LOGIC-003 options load every profile including all one-off rows.
5. LOGIC-005 no way to moderate or retract a member's public profile.
