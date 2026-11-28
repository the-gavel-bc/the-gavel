# Area 3 business logic review: article lifecycle and drafts

Code root: /private/tmp/the-gavel-uiux (eb2f6ff). Read only. Prefix LOGIC-. Items in DEFERRED.md were not repeated.

The SQL state machine itself held up: transitions, per-role authority, versioning, receipts and replay, slug allocation and freezing, the publication date rules, and archived deletion all agree with the product requirements and ADRs 0008, 0012 and 0013. The defects are in what the state leaves behind and in the interface layer.

LOGIC-001 | Medium | High | Confirmed
Title: Publishing never clears `review_requested_at`, so published articles keep showing as "in review"
Where: supabase/migrations/20261121010000_publication_date.sql:521-523 (also 20261119020000:733-736); src/frontend/features/articles/components/article-list/article-list.tsx:95; src/app/(dashboard)/dashboard/articles/[id]/page.tsx:48; src/frontend/features/articles/components/draft-form/draft-form.tsx:337; src/backend/articles/review-queue/review-queue.ts (`at: submitted_at ?? published_at`); list_review_articles (20261119020000:794-801)
Problem: The publish branch sets `status='published', published_at=..., review_note=null, published_by_profile_id=...` but leaves `review_requested_at` non-null. Only `return` clears it. The UI treats `review_requested_at` alone as "in review".
Path to failure: An author submits, an editor publishes. The author's My Articles badge reads `article.inReview ? "inReview" : article.status`, so it shows "In review" for a live article. The author's view-only page says "This article is in review. An editor will publish it...". An administrator editing the published article sees the banner "In review. Copy-edit this article...". The review queue shows the old submit time and sorts by it (`coalesce(review_requested_at, published_at)`).
Checked and not mitigated by: SQL 'read' and 'edit' use `status='draft'`, so permissions are right and only presentation is wrong. pgTAP 067 never asserts the column after publish. Capability code guards with `draft &&`, but the badge, page text and banner do not.
Impact: Every reviewed article shows a wrong status to its author, and editors get a misleading queue timestamp.
Fix: Set `review_requested_at=null` in the publish update (keep the submit time in the audit and revision). Add a one-line data fix `update articles set review_requested_at=null where status<>'draft'`. Optionally also gate the UI on `status==='draft' && inReview`.
Test: pgTAP 067: after an editor publishes a submitted article, `review_requested_at is null`. Vitest: the article list does not show "In review" for a published row.
Verify: Submit as author, publish as editor, then reload the author's list.
Complexity: Small   Regression risk: Low
Related: LOGIC-007

LOGIC-002 | Medium | High | Confirmed
Title: Editor's own list offers Archive on articles they did not publish; the database then answers "no longer available"
Where: src/frontend/features/articles/components/article-row-actions/article-row-actions.tsx:53-58, 153; SQL private.article_authority 'archive' (20261120030000:27-28)
Problem: The row builds capabilities with `publishedByMe: role === "editor"` (always true), so any published article the editor owns gets an Archive button. SQL allows archive only when `published_by_profile_id = me`.
Path to failure: An editor writes an article, an administrator publishes it (or it was published before the editor role, so `published_by` is null). The editor's row shows Archive. The click returns `not_found`, shown as "This article is no longer available."
Checked and not mitigated by: the SQL denial is correct and safe. Only the interface disagrees.
Impact: A permission denial that reads like a deleted article. No access gain.
Fix: Select `published_by_profile_id` in the list query and pass the real `publishedByMe`.
Test: Vitest for the row: an editor-owned published article published by someone else has no Archive button.
Verify: Same scenario in a browser.
Complexity: Small   Regression risk: Low

LOGIC-003 | Low | High | Confirmed
Title: Submit refused because of an unfinished upload returns `conflict`, shown as "changed elsewhere"
Where: 20261121010000_publication_date.sql:493-494 (submit adds the `media_assets ... status in ('pending','uploading')` test to the same `conflict` return); src/frontend/features/articles/components/article-lifecycle-controls/article-lifecycle-controls.tsx failureMessage.conflict
Problem: The pending-upload refusal shares the version-conflict code, and the interface answers "This article changed elsewhere. Reload...". Reloading cannot help. The upload row can last up to one day (reaper) and can be left by another tab or an abandoned upload.
Checked and not mitigated by: the in-tab `mediaBusy` guard disables the button only for uploads started in this tab.
Impact: An author cannot tell why Submit fails, and cannot fix it.
Fix: Return a distinct code (for example `uploads_pending`) and map it to "Finish or cancel the image upload, then submit." Add the code to DRAFT_ERROR_CODES and the Zod enum in article-lifecycle.ts.
Test: pgTAP: submit with an uploading asset returns the new code; Vitest: the message is shown.
Verify: Start an upload in tab A, submit from tab B.
Complexity: Small   Regression risk: Low

LOGIC-004 | Low | High | Confirmed
Title: One generic `invalid_input` message covers every readiness failure and the return note
Where: article-lifecycle-controls.tsx failureMessage.invalid_input; SQL transition returns bare `{"ok":false,"code":"invalid_input"}` (20261121010000:497-510, 513); `return` note validation (20261121010000:~466)
Problem: Submit, publish and restore fail with the same text ("not ready to publish. Add a supported body, active selections, and finalized images...") for these causes: empty body, inactive category/tag/contributor, missing main image, alt text or credit, a body image that is not finalized, a deactivated owner or credit, or a date check. A return with a note over 500 characters also shows the publish text. Nothing names the cause; the editor UI does no pre-check, so the user finds out only at submit time.
Impact: Authors cannot tell which part to fix, and editors cannot tell why a publish was refused. This is friction, not corruption.
Fix: Have `is_publication_ready` return a short reason code (for example `no_body`, `no_main_image`, `inactive_reference`) in `fieldErrors` or `reason`, and map it. Show the return-note failure as its own message.
Test: pgTAP per reason; Vitest message mapping.
Verify: Try to submit with each gap.
Complexity: Medium   Regression risk: Low

LOGIC-005 | Low | Medium | Probable
Title: A stale client that omits `publicationDate` silently erases the stored date
Where: 20261121010000_publication_date.sql:297-316 (draft save), :413 (published save); `check_draft_input` strips null and absent alike
Problem: Absent and null both normalize to "no date". A save from an older client or a stale tab, which has no key, differs from the stored input (`publicationDate` present), so `changed` is true and `publication_date` is set to null. The revision and the audit event record it as a normal update.
Path to failure: During a rollout, or from a tab opened before deploy, an author or administrator saves an article whose date was set by someone on the new client. Expected version must match, so this needs the stale tab to hold the latest version (a save by the new client bumps the version, which gives `conflict`). The window is therefore narrow: the date set in the same session, or a save that did not change the version.
Checked and not mitigated by: the version check blocks most cases, which is why this is Low. Probable because the exact tab sequence was not run.
Impact: A backdate is lost without an error.
Fix: Accept the current behaviour and note it, or have the server treat an absent key as "keep" for clients that do not declare schema support.
Test: pgTAP: a save without the key leaves the date unchanged (if "keep" is chosen).
Verify: Needs runtime check: save once with the key, then once without, at the same version via the RPC.
Complexity: Small   Regression risk: Medium

LOGIC-006 | Low | High | Confirmed
Title: Clearing the date on a published article leaves the backdated `published_at`
Where: 20261121010000_publication_date.sql:19-26 (`published_at_for(null, fallback)` returns the fallback), :413; docs/decisions/0013 ("blank means the publish day")
Problem: On publish, a blank date stores `publication_date=null` and `published_at=now()`. On a published article, an administrator who clears a past date gets `publication_date=null` but `published_at` stays at the old noon. The form then shows blank while readers see the old date, so "blank means the day it is published" is false after the edit. The same blank-with-a-real-date state appears for every article published with a blank date.
Impact: A confusing form that does not match the public page; the administrator cannot restore the original publish time.
Fix: Store `publication_date = (published_at at time zone 'America/New_York')::date` when publishing, and refuse or ignore clearing on a published article. Or state the rule in the field hint.
Test: pgTAP: publish with a blank date sets `publication_date` to today (Eastern); an edit that clears it is refused or ignored.
Verify: Publish blank, back-date, clear, then compare the form with the public page.
Complexity: Small   Regression risk: Low

LOGIC-007 | Low | High | Confirmed
Title: After an editor returns a draft, the page refreshes into a 404
Where: article-lifecycle-controls.tsx (`router.refresh()` on success); src/app/(dashboard)/dashboard/articles/[id]/page.tsx:36 (`notFound()`); article_authority 'read' (20261120030000:19-22)
Problem: Return sets `review_requested_at=null`. An editor can read only drafts in review or articles they published, so the article that was just returned is no longer readable to the editor who returned it. The success message "Returned to the author. Refreshing..." is followed by a Not Found page. This is the same read-scope rule that was made deliberately (editor_read_scope), so only the redirect is missing.
Impact: Looks like a failure after a successful action.
Fix: After a successful `return` navigate to `/dashboard/review` instead of refreshing.
Test: Vitest: a return success navigates to the review queue.
Verify: Return a draft as an editor.
Complexity: Small   Regression risk: Low

## Handoffs
- Area 5: public pages are `force-dynamic`, so lifecycle actions need no public revalidation. The lifecycle actions also do not revalidate `/dashboard/admin/*`; confirm those pages are dynamic.
- Area 4: lifecycle controls keep a sticky `retry` command (`setRetry(... retry !== null)`), so after a retry fails with a non-`unavailable` code the stale original command stays until the page remounts.
- Area 10: `list_review_articles` is capped at 100 rows with drafts first; own publications can fall off silently.

## Decision challenges
- DECISION-CHALLENGE (Low): product requirements and ADR 0013 say the editor sets the publication date, but SQL `edit` mode lets any owner (including authors) set a past date on their own draft; nothing shows the editor that a date was set. Confirm whether authors may backdate, or hide the field for authors.

## Examined with no findings
- SQL state machine (submit, return, publish, archive, restore) in 20261119020000 and 20261121010000: authority modes, expected-version and status guards, receipts, replay (by fingerprint, with a replay authority check), rate limit (30 per 60 s per actor, consumed only for non-replay), and audit/revision writes. The TypeScript capability table matches SQL except LOGIC-002.
- Slug allocation: title-derived on drafts, frozen once the status leaves draft (draft and published saves never touch the slug), retired slugs reserved after deletion, advisory-lock serialization.
- Publication date helpers: Eastern "today", noon Eastern for earlier dates, DST-safe, future dates refused at save, submit and publish; date edits on published articles are administrator-only because editors cannot edit published articles.
- `delete_archived_article`: administrator only, archived only, expected version, confirmation, cleanup-health gate, receipt replay, slug retired, homepage selection cleaned, revisions and media rows removed, audit retained.
- Unfinished-upload and media status guards for archived articles.

## Not examined
- pgTAP and e2e test content beyond 067; the admin article pages and audit reader; draft-editor body behaviour (area 4); the effect of a deactivated owner on public credits (area 5).

## Top five by priority
1. LOGIC-001 (review state survives publication)
2. LOGIC-002 (Archive offered to editors who may not archive)
3. LOGIC-003 (unfinished upload shown as "changed elsewhere")
4. LOGIC-004 (no reason given for readiness failures)
5. LOGIC-007 (404 after a successful return)
