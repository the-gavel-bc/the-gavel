# Area 3 testing review: article lifecycle and drafts

Code root: /private/tmp/the-gavel-uiux (feat/publication-date, eb2f6ff). Read only. No suites run. Files read: about 35.

Coverage that exists and is solid (not repeated below): pgTAP 019 (publish/archive: other owner, credited, inactive, retry, stale, request reuse, rollback on audit failure), 020 (restore: owner, other, inactive, unready, stale, reuse, audit rollback), 067 (editor/author/admin matrix, note required, resubmit clears note, unfinished upload blocks submit), 070 (create/save validation, noon Eastern, administrator-only date change), 030 (deletion: author, inactive, unconfirmed, stale, audit rollback, replay, tombstone), concurrency scripts for publish/archive vs stale saves, restore vs published save, delete vs restore, delete vs slug.

TEST-001 | High | High | Confirmed
Title: Editor (and other non-admin) denial for SQL restore and delete is untested
Where: supabase/tests/020_restore_article.test.sql:42-58, supabase/tests/030_archived_deletion.test.sql:19-21, src/backend/articles/article-deletion/article-deletion-actions.test.ts:22
Problem: restore denial covers owner, "other" (user 3 is a plain author in this fixture) and inactive; delete denial covers inactive and author. No test calls `restore_article` or `delete_archived_article` as an active editor. The only editor/restore test is the Vitest action guard, which mocks the database. `transition_article` guards restore with `private.is_active_administrator()` and the delete function with the same call, but no pgTAP file asserts that an editor, the role added last, is refused. The deletion action test also covers only `author`, not editor, pending or signed out.
Path to failure: a later edit widens `is_active_administrator` or copies the editor `mode` branch into restore; nothing fails.
Checked and not mitigated by: 067 (never calls restore or delete), 069 (regex on function text only, see TEST-011).
Impact: AGENTS.md requires role denial tests for every write path; the editor role has no denial test on the two most destructive transitions.
Fix: none needed in code.
Test: pgTAP 020 and 030 additions: as editor (owner and non-owner, and as editor who published the article) `restore_article` returns `not_found` and `delete_archived_article` returns `forbidden`; status and row count unchanged. Vitest: `it.each(["author","editor"])` plus pending and signedOut for `deleteArticleAction`, asserting `rpc` not called.
Verify: temporarily make `is_active_administrator` return true for editors; the new tests must fail.
Complexity: Small   Regression risk: Low
Related: TEST-011

TEST-002 | High | Medium | Needs runtime check
Title: Editor returning an article they cannot read gets `conflict`, not `not_found`; no test pins either
Where: supabase/migrations/20261121010000_publication_date.sql:445-535 (mode `review` in `private.article_authority`, migration 20261119020000:~line 40), supabase/tests/067_editor_role_review.test.sql:67-68
Problem: `article_authority(...,'review')` is `m.role in ('administrator','editor')` with no article predicate. For `return`, the row lock query succeeds for any article, then the status/review check yields `conflict`. 067 tests that an editor gets `not_found` for save and publish of an unsubmitted draft (lines 65-66) but never calls `return` on an unsubmitted draft, a published or an archived article.
Path to failure: an editor calls `return_article` with any known article id and reads `conflict` (exists, wrong state) versus `not_found`, while read RLS says they should not see it.
Checked and not mitigated by: the `read` mode (RLS) hides the row, but the security-definer function does not use it for `return`.
Impact: minor existence and state disclosure to editors; more important, the matrix the tests claim ("editor cannot touch unsubmitted work") has a hole nobody checks.
Fix: use a review-scoped predicate (submitted draft) for `return`, or accept and document.
Test: pgTAP 067: editor `return` on unsubmitted draft a2, published article, and archived article asserts the same code as an unknown id (`not_found`). Decide expected value first; the test fails today if `not_found` is the policy.
Verify: run 067.
Complexity: Small   Regression risk: Low
Related: TEST-001

TEST-003 | High | High | Confirmed
Title: Submit and return have no stale-version, replay, or request-reuse tests; no concurrency test at all
Where: supabase/tests/067_editor_role_review.test.sql:57-72 ("cannot submit twice" uses a fresh request id), scripts/draft-concurrency/ (no file references submit_article or return_article)
Problem: the receipt branch in `transition_article` (replay with matching fingerprint, `request_conflict` when the id is reused with another operation or a different note, fingerprint `'return:'||note`) is exercised for publish, archive, restore only (019, 020). For submit and return: no replay, no stale expected version (version bumps to N+1 on each), no reuse of a request id across operations, no changed-note reuse. Races never covered: author save versus editor return, author save versus submit (author edits while submit in flight), two editors returning or one returning while another publishes, submit double click from two tabs.
Path to failure: a lost response on submit or return is retried by the client; a regression in the fingerprint or in `article_authority(..,'replay')` would double-apply or reject the retry and nothing fails.
Checked and not mitigated by: 019/020 cover only other operations; draft-save-races covers save only.
Impact: the review workflow (the newest, least tested) has no retry or race safety net.
Fix: none needed in code.
Test: pgTAP 067: (a) submit with request R twice returns `replayed:true`, version unchanged; (b) same R on `return` returns `request_conflict`; (c) `return` with R and note A then note B returns `request_conflict`; (d) submit with stale expected version returns `conflict`. Concurrency `article-lifecycle-races`: author save holding the lock while editor `return` waits, after commit return gets `conflict` and `review_note` is unchanged; two concurrent publishes by editor and administrator produce one `article.published` audit row and one revision.
Verify: run 067 and `pnpm test:concurrency` (the scripts runner).
Complexity: Medium   Regression risk: Low
Related: TEST-004

TEST-004 | High | Medium | Probable
Title: Role demotion or deactivation while a lifecycle call waits on the row lock is untested
Where: scripts/draft-concurrency/draft-save-revocation/draft-save-revocation.test.ts:24-83, draft-revocation/draft-revocation.test.ts:28-58 (create and save only); article-lifecycle-races.test.ts, admin-restore-races.test.ts, article-deletion-races.test.ts
Problem: post-wait revocation cases exist for `create_article_draft` and `save_article_draft` (identity, membership, owner profile, section, category). None exist for publish, archive, restore, submit, return or delete. `transition_article` evaluates `article_authority` inside the `WHERE ... FOR UPDATE` (DEFERRED.md accepts the predicate not re-running; the version check is the stale guard). A demotion or deactivation commits with no version bump, so the version check cannot catch it.
Path to failure: administrator is demoted (or deactivated) while their publish waits behind a save; after the lock releases the version still matches, so the publish may succeed under the old role. `lock_draft_actor` may prevent this by locking the membership row; no test proves it for lifecycle calls.
Checked and not mitigated by: draft-save-revocation proves it for save only. Need a runtime check to settle.
Impact: privilege change races on the most privileged writes.
Fix: none until the test says otherwise.
Test: concurrency, two cases per operation (publish, archive, restore, delete, return): session A holds an uncommitted `update memberships set role='author'` (and `active=false`); session B calls the operation and waits (`waitForLock`); A commits; assert B returns `forbidden` or `not_found`, article unchanged, no audit row.
Verify: `pnpm test:concurrency` filtered to the new file.
Complexity: Medium   Regression risk: Low
Related: TEST-003

TEST-005 | Medium | High | Confirmed
Title: Publication date: "today" boundary, DST, clear-after-publish, and date-to-today branches are unasserted
Where: supabase/tests/070_publication_date.test.sql:35-40, 70-94; supabase/migrations/20261121010000_publication_date.sql:11-26
Problem: 070 uses only 2026-01-15 and 2026-01-10 (both EST). Untested: `publicationDate` equal to today (the `<=` boundary of `publication_date_allowed`, and the `p_date = today then now()` branch of `published_at_for`); a past date on either side of DST (2026-03-08, 2026-11-01) expecting 12:00 Eastern; saving a published article with `publicationDate: null` (the function returns the existing fallback, so `published_at` keeps the old noon time while the field reads blank, which the migration comment defines as "the day it is published"); changing a published date to today or to the same day as the existing `published_at` (branch 1); `submit` with a future date (only publish is tested, line 81); `restore` after a backdated publish (020 uses a null date).
Path to failure: any edit of `published_at_for` or the `<=` passes 070 today.
Checked and not mitigated by: Vitest `publication-date.test.ts` covers the TypeScript mirror only, with an injected `today`.
Impact: ordering and displayed date of public articles.
Fix: none needed in code; decide the clear-date behaviour first.
Test: pgTAP 070: (1) create with `publicationDate` = Eastern today, publish, `published_at` within 60 s of now; (2) dates 2026-03-08 and 2026-11-01 publish at `12:00:00` Eastern; (3) `save_published` with null on a backdated article asserts the chosen `published_at`; (4) date set to today on a backdated article moves `published_at` to now; (5) `submit_article` with a direct-data future date returns `invalid_input`; (6) restore of a backdated article keeps `published_at` and `publication_date`.
Verify: run 070.
Complexity: Small   Regression risk: Low
Related: TEST-006

TEST-006 | Medium | Medium | Probable
Title: Midnight crossing and concurrent date change versus publish have no coverage; Eastern "today" is compared with the wall clock
Where: supabase/tests/070_publication_date.test.sql:35 (computes the "tomorrow" in the test itself), scripts/draft-concurrency/ (no date race)
Problem: the "future refused" cases derive tomorrow from `now()` inside the same transaction, so they cannot catch a clock or time zone mix-up. Nothing exercises the 00:00 Eastern rollover (client `easternToday()` says yesterday's date is the max while the database already moved on, or the reverse), and no test races `save_article_draft` (date change) against `publish_article`. The lock plus version check should serialize them, but the publish reads `article.publication_date` after the lock, and that rule is not pinned.
Path to failure: a refactor of the version check (for example skipping the bump when only the date changes, which 070 line 25 asserts today) would let publish use a stale date.
Checked and not mitigated by: draft-save-races covers titles, not the date.
Impact: wrong public date or a future-dated article published.
Fix: none needed in code.
Test: concurrency: A (owner) saves date D1 and holds the transaction; B (administrator) calls `publish_article` at the old version and waits; after A commits B returns `conflict`; then B publishes at the new version and `published_at` is noon Eastern of D1. Unit: `easternToday` at 2026-11-01T05:30:00Z (before the DST fall-back) and 2026-11-01T04:59:59Z, plus `publicationDateError` through a fake clock at 23:59:59 and 00:00:00 Eastern.
Verify: concurrency suite and `pnpm vitest src/shared/articles/publication-date`.
Complexity: Medium   Regression risk: Low
Related: TEST-005

TEST-007 | Medium | High | Confirmed
Title: Rate limits on lifecycle writes and replay-under-exhausted-quota are untested
Where: supabase/migrations/20261121010000_publication_date.sql:284, 381, 486 (and 20261119020000:119,214,298); only supabase/tests/013_create_validation.test.sql:22 and 014_save_noop.test.sql:29 assert `rate_limited`
Problem: `consume_draft_attempt` is called after the receipt replay check in `transition_article` and `save_published_article`, so retries must still succeed with an exhausted quota (the lost-response path). No test asserts that ordering, and no test asserts `rate_limited` for submit, return, publish, archive, restore or `save_published_article`. Deletion has no limit at all, undocumented in a test.
Path to failure: moving the replay check below the rate limit would make a lost response unrecoverable for a busy editor; nothing fails.
Checked and not mitigated by: none.
Impact: retry safety and abuse limit for the review workflow.
Fix: none needed in code.
Test: pgTAP: consume the quota (30 attempts, same method as 013), then `publish_article` with a new request id returns `rate_limited`, and a replay of an earlier successful request id returns `replayed:true`. Repeat for `return_article` and `save_published_article`.
Verify: run the new file.
Complexity: Small   Regression risk: Low
Related: TEST-003

TEST-008 | Medium | High | Confirmed
Title: Lifecycle action tests assert one operation, so the RPC name and expected-status mapping can be swapped unnoticed
Where: src/backend/articles/article-lifecycle/article-lifecycle-actions.ts:36-52, article-lifecycle-actions.test.ts:29-65
Problem: the nested ternary picks `submit_article`/`publish_article`/`archive_article`/`restore_article` and the expected result status (`archived` for archive, `draft` for submit and return, else `published`). The test file asserts the RPC name only for `return`; publish and archive actions have no test at all (not imported). There is no case for: RPC error returning `unavailable`, thrown exception, malformed data, status mismatch (publish returning `archived`), `revalidatePath` paths, a revalidation throw that must still return the committed result, or `restore` by an administrator reaching `restore_article`. Compare `draft-actions.test.ts:76-124`, which has these cases for save.
Path to failure: a refactor swaps `archive_article` and `publish_article`; every test still passes.
Checked and not mitigated by: pgTAP tests call the SQL directly and bypass this mapping.
Impact: wrong lifecycle transition from the UI after a refactor.
Fix: none needed in code.
Test: `it.each` over the five operations asserting the exact RPC name, args, parsed result, the three revalidated paths, and `unavailable` for rpc error, thrown error, and a result whose status disagrees (publish returning `archived`). Include `p_note` absence for non-return operations.
Verify: run the file; mutate the ternary to see failures.
Complexity: Small   Regression risk: Low
Related: TEST-001

TEST-009 | Medium | High | Confirmed
Title: Review queue has no unit test and its 100-row parse is a hard failure
Where: src/backend/articles/review-queue/review-queue.ts:44; supabase/tests/067_editor_role_review.test.sql:100-104
Problem: `getReviewQueue` has no Vitest file: no test for author redirect, rpc error throwing, row mapping (`submitted_at ?? published_at` with both null produces `undefined` cast to string), or the `.max(100)` parse. The SQL returns `limit 100`, so the boundary just holds, but the cap is two separate constants with no test linking them. pgTAP 067 covers the editor view and the author denial but not an inactive editor, a pending identity or an administrator.
Path to failure: raising the SQL limit or adding a row to the select breaks the queue page for editors with a thrown parse error.
Checked and not mitigated by: page tests under `src/app/(dashboard)/dashboard` do not cover `/dashboard/review`.
Impact: editors lose the review queue.
Fix: none needed in code.
Test: Vitest `review-queue.test.ts`: author redirects, rpc error throws "Unable to load the review queue.", 100 rows parse, 101 rows throw, null `submitted_at` uses `published_at`. pgTAP 067: inactive editor and ineligible identity get `42501`; 101 submitted drafts return 100 and drafts sort before publications.
Verify: run both.
Complexity: Small   Regression risk: Low
Related: none

TEST-010 | Medium | Medium | Confirmed
Title: The capability table mirrors SQL authority by hand, with no parity test
Where: src/shared/articles/article-permissions/article-permissions.ts:21-36, article-permissions.test.ts:18-68
Problem: the tests are four hand-picked examples. "gives administrators everything" (line 59) is a test name that overclaims: an administrator on an archived article gets `edit:false` in TypeScript while SQL `edit` mode is always true for administrators (the save then fails on status, so the visible effect is nil, but the two rule sets differ). No test enumerates role x ownership x status x inReview x publishedByMe and compares with SQL `article_authority`, so UI buttons can drift from what the database accepts (a button that always returns `not_found`, or a missing one).
Path to failure: a future change to `article_authority` (it has been rewritten in three migrations) leaves the UI offering wrong actions; only the e2e suite would notice and it is stale.
Checked and not mitigated by: 069 greps function text only.
Impact: wrong controls and confusing errors; not a security gap (the database decides).
Fix: none needed in code.
Test: pgTAP generates the full matrix (3 roles x owner/non-owner x draft/in review/published by me/published by other/archived) calling the five transitions and writes expected capability flags; a Vitest table test uses the same JSON fixture (a shared file) against `articleCapabilities`. Also rename the "everything" test or assert restore, edit on archived, and return.
Verify: run both; mutate one SQL mode branch to see the pgTAP side fail.
Complexity: Medium   Regression risk: Low
Related: TEST-001

TEST-011 | Medium | High | Confirmed
Title: pgTAP 069 proves authority use by regex on function source, which a comment can satisfy
Where: supabase/tests/069_article_authority_single_source.test.sql:5-21
Problem: assertions are `pg_get_functiondef(p.oid) !~ 'article_authority'`. A function that merely mentions the name in a comment passes. The "no function compares the owner to the actor inline" regex only matches the exact spelling `owner_profile_id =|<> actor`, so `a.owner_profile_id = actor_profile` or a reordered comparison escapes. It is a useful tripwire, but it is the only guard named in DEFERRED.md for the "single source" decision and is not backed by behaviour tests for the matrix (see TEST-010).
Path to failure: a new function copies an old inline rule with a different variable name.
Checked and not mitigated by: behaviour tests cover only today's roles and operations.
Impact: false assurance on the main authorization decision.
Fix: none needed in code.
Test: strip comments before matching (`regexp_replace(def,'--[^\n]*','','g')`) and match `article_authority\(`; add a behavioural parity test per TEST-010; broaden the owner regex to `owner_profile_id *(=|<>|is distinct from) *\w+`.
Verify: add a throwaway function that only comments the name; the test must fail.
Complexity: Small   Regression risk: Low
Related: TEST-010

TEST-012 | Medium | Medium | Probable
Title: Deletion edge cases: draft or in-review delete, unknown id, and tombstones for the non-created path are unasserted
Where: supabase/tests/030_archived_deletion.test.sql:19-25, supabase/migrations/20261107041300_lock_cleanup_readiness.sql (delete_archived_article)
Problem: 030 refuses a published article but not a draft or an in-review draft (the same `status<>'archived'` branch, tested through one status only); there is no unknown-id `not_found` case; request id replay by a different actor (receipts are per actor) and replay after the administrator is demoted (`forbidden` before the receipt lookup, which is correct but unasserted); `delete` of an archived article whose last audit trail shows a `published_by` profile; retention of `article.deleted` audit rows through `list_article_audit_events` is asserted only for the author-visible path. The 48 hour stale cleanup health case lives in 032, not here.
Path to failure: relaxing the status check to include drafts passes 030.
Checked and not mitigated by: 032/033 cover media ledger and upgrade guard only.
Impact: a draft or in-review article deletable without media and review cleanup.
Fix: none needed in code.
Test: pgTAP 030: as administrator, delete a draft and an in-review draft returns `conflict`; unknown id returns `not_found`; second administrator replaying the first one's request id gets `not_found` or a new deletion path (decide), demoted administrator replay returns `forbidden`.
Verify: run 030.
Complexity: Small   Regression risk: Low
Related: TEST-001

TEST-013 | Medium | Medium | Probable
Title: Review note rules are asserted only on the happy path
Where: supabase/tests/067_editor_role_review.test.sql:67-72, supabase/migrations/20261119020000_editor_role_review.sql:8-9
Problem: the table check (`btrim`, 1-500 chars) and the function trim are tested only by a missing note. No test for whitespace only, a 501 character note, a 500 character note (boundary), an inner-trim note, note visibility to an author who is not the owner (SELECT grant is column wide; RLS decides), note cleared by direct administrator publish (`review_note=null` in publish), note retained after an author save, and note not leaked through the public views. In Vitest the note path is `.trim().min(1).max(500)` in the command schema and again in SQL; neither side is tested at the boundaries (`article-lifecycle.test.ts` has no note case).
Path to failure: the length limit drifts between the Zod schema and the SQL check.
Checked and not mitigated by: draft-queries.test.ts only parses `review_note` for display.
Impact: lost or oversized review feedback; low security impact.
Fix: none needed in code.
Test: pgTAP 067: whitespace note `invalid_input`, 500 character ok, 501 `invalid_input`, administrator publish clears note, another author reads `null`. Vitest article-lifecycle: note of 500 passes, 501 fails, whitespace only fails, trimmed value is sent.
Verify: run both.
Complexity: Small   Regression risk: Low
Related: TEST-003

TEST-014 | Low | Medium | Confirmed
Title: Pending uploads are not covered by the submit readiness block, and readiness is exercised through publish only
Where: supabase/tests/067_editor_role_review.test.sql:96-99; supabase/migrations/20261121010000_publication_date.sql:494-499
Problem: the submit conflict test inserts one `uploading` asset; the SQL blocks `pending` and `uploading`. `pending`, `finalized` removal-pending and `failed` states are untested. Submit readiness (empty body, missing main image, inactive category or section, `unsupported_content`) is asserted for publish (019) but submit uses the same branch with `p_operation in ('submit','publish','restore')` and has no direct test; restore readiness is covered in 020.
Path to failure: an author submits an article that cannot be published; the editor then cannot fix it because the editor edit mode only allows content edits, not the missing image.
Checked and not mitigated by: none.
Impact: unpublishable submissions.
Fix: none needed in code.
Test: pgTAP 067: `pending` asset blocks submit with `conflict`; `failed` asset does not; submit with missing main image, empty body, inactive category returns `invalid_input` and leaves `review_requested_at` null with no revision or audit row.
Verify: run 067.
Complexity: Small   Regression risk: Low
Related: TEST-003

TEST-015 | Informational | High | Confirmed
Title: Stale e2e leaves these lifecycle flows with no browser coverage at all
Where: e2e/drafts/ (article-lifecycle, admin-deletion, published-edit, create-drafts, edit-drafts, draft-conflict-recovery, draft-selections, admin-audit, article-media), DEFERRED.md row "CI"
Problem: with these specs red, the following have no browser coverage: author submit, editor review banner and return with note, editor publish, archive and restore controls, administrator deletion with in-page confirmation, published edit by administrator, stale-version recovery UI, and the publication date field (DEFERRED.md). There never was an editor user in the e2e fixtures, so the review workflow has never had a browser test. Vitest component tests cover rendering only.
Path to failure: not applicable (coverage note).
Checked and not mitigated by: pgTAP and Vitest cover the database and the actions, not the wiring of the controls to request ids or retry after a lost response.
Impact: UI regressions in the review workflow are invisible to CI.
Fix: none needed in code.
Test: when the suite is repaired, one end-to-end spec first: author submits, editor returns with a note, author sees it and resubmits, editor publishes, the article appears publicly with the chosen date; second: double submit in two tabs shows one success and a conflict message.
Verify: `pnpm test:e2e` on the isolated local stack.
Complexity: Large   Regression risk: Low
Related: TEST-003

## Handoffs
- supabase/migrations/20261121010000_publication_date.sql:550 (restore does not call `publication_date_allowed`, only publish/submit do): database reviewer to confirm that is intended (restore of an article whose stored date was set to the future by direct data).
- Restore, archive and delete do not call `consume_draft_attempt` for delete (no rate limit on `delete_archived_article`): security reviewer, low.

## Decision challenges
None.

## Examined with no findings
- pgTAP 019 and 019_lifecycle_admin (read in full): publish and archive other-owner, credit, inactive, retry, stale, request reuse, audit rollback are well covered.
- pgTAP 020 (read the assertion list): restore flow solid apart from role gap in TEST-001.
- Concurrency: article-lifecycle-races and admin-restore-races read in full; they assert real lock waits, final version and revision counts. draft-save-races read by title only.
- No assertion that cannot fail was found in the files read; the weakest is 069 (TEST-011).

## Not examined
- 021, 045, 050-053 pgTAP bodies (audit reader, search mutations, upload admission, pagination, unused uploads) read by name only; admin-audit and admin-article-queries Vitest only by listing.
- draft-queries and draft-detail Vitest, draft-contract Vitest, front end lifecycle control tests (area 4).
- CI wiring of the concurrency suite (area 11).

## Top five by priority
1. TEST-001 (editor restore and delete denial)
2. TEST-003 (submit and return replay, reuse, races)
3. TEST-004 (revocation while waiting for lifecycle calls)
4. TEST-002 (editor return on unreadable article)
5. TEST-007 (rate limit and replay under exhaustion)
