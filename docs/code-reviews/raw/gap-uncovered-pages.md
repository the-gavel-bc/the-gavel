# Gap review: pages no earlier reviewer examined (LOGIC-)

Code root: /private/tmp/the-gavel-uiux. Read-only. Not repeated: C-01 to C-39, D-01 to D-28, DEFERRED.md items (TEST-002 admin page tests, C-31 dialog focus, D-17 dashboard boundaries and notFound, D-21). C-03 is still present in this root (article-lifecycle-controls.tsx:216 calls `router.refresh()` after every success, so an editor who returns a draft lands on not found); not re-reported.
Paths below are relative to src/ unless noted. Assumption: "My articles" and the admin list are read by administrators who manage every article (product-requirements.md line 104).

LOGIC-001 | Medium | High | Confirmed
Title: Review queue silently hides an editor's newest publications once they exceed 100
Where: supabase/migrations/20261119020000_editor_role_review.sql:800-802; backend/articles/review-queue/review-queue.ts:42-52
Problem: `order by (a.status='draft') desc, coalesce(a.review_requested_at,a.published_at), a.id ... limit 100`. Drafts sort first, and published rows sort oldest first. The cap is shared across both lists and not shown anywhere.
Path to failure: An editor or administrator who has published more than about 100 articles (minus waiting drafts) sees only their oldest publications in "Published by you". The recent ones, which are the ones they would archive, never appear. With 100 or more waiting drafts the second list is empty and shows "You have not published anything yet." The component test does not cover the cap.
Checked and not mitigated by: the zod `.max(100)` only matches the SQL cap; no pagination, no count, no "showing first 100" text.
Impact: Wrong or empty list and a false empty-state message; archive-your-own workflow unreachable from this page.
Fix: Order published rows by `published_at desc`, give each list its own limit (for example 100 drafts oldest first, 50 publications newest first), and show a note when a list is at its cap.
Test: pgTAP, 101 publications by one editor: the newest is returned. Component test: the empty message is not shown when the cap is hit.
Verify: pgTAP run for list_review_articles; open /dashboard/review as that editor.
Complexity: Small   Regression risk: Low
Related: C-01

LOGIC-002 | Medium | High | Confirmed
Title: Media cleanup page says "Healthy" while article deletion is blocked as cleanup unavailable
Where: app/(dashboard)/dashboard/admin/media-cleanup/page.tsx:36,57,65; supabase/migrations/20261107041300_lock_cleanup_readiness.sql:19
Problem: `healthy = failedKeys === 0 && failedPrefixes === 0`. Deletion requires `last_healthy_at > clock_timestamp() - interval '48 hours'` and clears health at the start of each run. The page ignores `lastHealthyAt`.
Path to failure: Fresh install, or a cron that has not succeeded for over 48 hours: zero failures, so the chip reads "Healthy" and "Last healthy check: No successful check yet" shows beside it. Every delete then returns `cleanup_unavailable`. The administrator is sent to this page and told it is healthy.
Checked and not mitigated by: the delete message links here, but the page does not state the 48-hour rule or readiness.
Impact: Confusing, contradictory status for the one control that gates permanent deletion.
Fix: Compute `ready = lastHealthyAt && now - lastHealthyAt < 48h`. Show "Ready for deletion" or "Deletion blocked: run a check", and show a "Needs attention" state when the last healthy time is stale or missing. Put the 48-hour window in one shared constant or in the status RPC.
Test: page test with failures 0 and `lastHealthyAt` null or 72 hours old: chip is not "Healthy".
Verify: render with those fixtures.
Complexity: Small   Regression risk: Low

LOGIC-003 | Medium | High | Confirmed
Title: "Run cleanup check" can stay stuck on "Checking…" and gives one vague failure message
Where: frontend/features/media/components/media-cleanup/media-cleanup-control.tsx:13-22
Problem: `await retryMediaCleanupAction()` has no try/catch and `setPending(false)` comes after it. The sweep is time-boxed to about 40 s, but a platform timeout at the 60 s `maxDuration`, a network drop, or a thrown server-action error rejects the promise.
Path to failure: Click, the action rejects, `pending` stays true, the button stays disabled until reload, and the error is unhandled. The `ok:false` message always says "check the deployment configuration", including in preview deployments where the action deliberately refuses (cleanup-actions.ts:11-16) and for a partial sweep failure.
Checked and not mitigated by: the action's own try/catch only covers failures inside the server function, not transport.
Impact: Administrator cannot retry without reloading and gets misleading advice. The page does not tell them the run takes up to 40 s.
Fix: Wrap the call in try/catch/finally, reset `pending`, use a distinct "could not confirm; reload to see the latest status" message, and say the check can take under a minute. Keep `role="status"` on a container that is always mounted.
Test: control test with a rejecting action: button re-enabled and message shown.
Verify: component test.
Complexity: Small   Regression risk: Low
Related: LOGIC-002

LOGIC-004 | Medium | High | Confirmed
Title: Title search rejects ordinary punctuation, including the typographic apostrophe, and the admin page then drops the search form
Where: backend/articles/admin-article-queries/admin-article-queries.ts:13-17; backend/articles/draft-queries/draft-queries.ts:54,112 (shares `searchSchema`); app/(dashboard)/dashboard/admin/articles/page.tsx:25-38; app/(dashboard)/dashboard/page.tsx:35-52
Problem: `/^[\p{L}\p{N} '\-]+$/u` allows only letters, digits, space, straight apostrophe and hyphen. A search for "Q&A", "U.S.", "Sept. 11", "Gavel’s" (U+2019, the form most editors paste) or "Title: Subtitle" throws.
Path to failure: Submit the filter form. Admin page replaces the whole page, including the form, with "Unable to load articles. Check the filters or try again." and a Reset link. The dashboard shows the generic list error with no mention of search. The same strict object also rejects any unknown query key, such as `page=2`, or a repeated `status`.
Checked and not mitigated by: `maxLength=80` on the input only; no client pattern or hint; the comment says the charset exists to keep the `ilike` pattern safe, but `%` and `_` could be escaped instead.
Impact: Searching for common titles fails with an error page that looks like an outage.
Fix: Escape `\`, `%` and `_` for `ilike` and allow any printable text, or at least add `’ . , : & ? ! " ( )`. Keep the form rendered with an inline "Search contains characters we cannot match" message instead of replacing the page.
Test: unit test that `Gavel’s` and `Q&A` return a page; page test that an invalid status keeps the form visible.
Verify: manual search with those strings.
Complexity: Small   Regression risk: Low

LOGIC-005 | Low | High | Confirmed
Title: Administrators cannot see or filter "In review" drafts in the admin list; status shows "Draft"
Where: backend/articles/admin-article-queries/admin-article-queries.ts:32-42,54-55 (no `review_requested_at`); frontend/features/articles/components/admin-articles/admin-article-list.tsx:93-98,120-130; article-row-actions.tsx:57-65
Problem: The summary has no review fields, so `StatusBadge status={article.status}` shows "Draft" for a submitted draft, the Status select has no "In review" option, and the row offers "Edit draft" as for any draft. The same article shows "In review" on the author's own list and the queue.
Path to failure: Administrator opens article management to find what is waiting: submitted and private drafts are indistinguishable. Detail page also shows only "Draft" and "Edit article".
Checked and not mitigated by: the Review queue lists submitted drafts, but the admin list does not link to it.
Impact: Inconsistent status vocabulary across lists; an administrator may edit a draft an editor is mid-review of.
Fix: Select `review_requested_at`, pass `inReview`, show the "In review" badge, and add an "In review" filter (`status=draft` plus not-null). Also show returned note.
Test: query test with a submitted draft: `inReview` true; list test for the badge.
Verify: component test.
Complexity: Small   Regression risk: Low
Related: C-01

LOGIC-006 | Low | High | Confirmed
Title: Two delete paths with different confirmations and unstyled controls
Where: frontend/features/articles/components/article-deletion/article-deletion.tsx:76-100; article-row-actions.tsx:184-193
Problem: The detail page requires typing DELETE (case sensitive, no trim) plus a dialog. The list row deletes after one dialog click. Both end in the same irreversible action and the PRD only asks for "explicit confirmation". On the detail page the section and its button are plain `<button>` with no `Button variant="danger"`, unlike the row, and there is no CSS class on the section, while the row path styles it as danger.
Path to failure: An administrator deleting from the list has a lower bar than from the detail page; one mis-click in a dense list followed by Enter on the dialog is enough.
Checked and not mitigated by: the dialog is named "Permanently delete", the version check blocks stale rows only.
Impact: Inconsistent safety and visual language (design-system.md destructive pattern).
Fix: Pick one confirmation (the typed one is stronger, or remove the typing and keep the dialog on both) and use the shared `Button` variants.
Test: component test asserting the chosen behavior in both places.
Verify: visual check.
Complexity: Small   Regression risk: Low

LOGIC-007 | Low | Medium | Probable
Title: After a successful delete the detail form is live again until navigation completes
Where: frontend/features/articles/components/article-deletion/article-deletion.tsx:49-67
Problem: `busy.current = false; setPending(false);` run before `router.push(...)`, and `confirmation` is still "DELETE", so the button is enabled while the push is in flight.
Path to failure: A second click creates a new `requestId`, gets `not_found`, and the alert reads "This article is no longer available" for a deletion that succeeded. The receipt replay only protects an identical request id.
Checked and not mitigated by: the DB is idempotent per request id only.
Impact: Brief false error and a possible double click; no data loss.
Fix: Do not reset `pending` when `next.ok`; keep the controls disabled until the page navigates.
Test: after an ok result the button stays disabled.
Verify: component test.
Complexity: Small   Regression risk: Low
Related: C-34

LOGIC-008 | Low | Medium | Probable
Title: Row action feedback is not announced after the row disappears or changes
Where: frontend/features/articles/components/article-row-actions/article-row-actions.tsx:157-199
Problem: `Working…` (`role="status"`) and the failure `role="alert"` are mounted with their text rather than updated in a live region that already exists. On success `router.refresh()` removes or reclassifies the row (archive on a filtered list, restore from the archive filter, delete), with no success message and focus left on a removed button.
Path to failure: A screen reader user archives an article and hears nothing; focus falls to the document body.
Checked and not mitigated by: the dialog, which closes on confirm. The `?deleted=1` banner exists only for the detail path (admin/articles/page.tsx:41-46).
Impact: Accessibility (WCAG 4.1.3 status messages, 2.4.3 focus); no confirmation for sighted users either.
Fix: One always-mounted `aria-live="polite"` region at the top of each list with "Archived: Title" and move focus to it or to the next row.
Test: row action test asserts the live region text after success.
Verify: screen reader pass.
Complexity: Medium   Regression risk: Low
Related: C-31, D-20

LOGIC-009 | Low | High | Confirmed
Title: New authors see "No articles on this page." and the filter-error retry drops filters
Where: frontend/features/articles/components/article-list/article-list.tsx:84-88; app/(dashboard)/dashboard/page.tsx:41-55
Problem: With no filters and no rows (first sign-in), the message is "No articles on this page.", which reads like a pagination fault. The error path's retry link keeps only the cursor, not status or search. Nothing names a returned article differently from a draft in the filter (no "Returned" filter).
Path to failure: First visit of any author or an editor with no own articles. Or a filtered search that errors then "Try again" resets the filters.
Checked and not mitigated by: the "Create draft" button is shown above, but the empty text does not point to it.
Impact: Poor first-run experience; minor.
Fix: Use "You have no articles yet. Create a draft to get started." when unfiltered and no cursor; keep filters in `retryHref`.
Test: list test for the unfiltered empty state.
Verify: component test.
Complexity: Small   Regression risk: Low

LOGIC-010 | Low | High | Confirmed
Title: Admin list has no way back to the newest page and no archived date
Where: frontend/features/articles/components/admin-articles/admin-article-list.tsx:93-98,134-141
Problem: The dashboard list has a "Newest articles" link after the first page, the admin list only has "Next page". The query returns `publishedAt` and `archivedAt` but `AdminArticleMeta` shows only Updated, so in the archive filter an administrator cannot tell when an article was archived or published, or find its public URL (`slug`).
Path to failure: Administrator pages three deep and must use browser Back or edit the URL.
Checked and not mitigated by: the filter form resets the cursor when reapplied.
Impact: Friction only.
Fix: Add a "First page" link when a cursor is present, and show archived and published dates in the meta list.
Test: list test for both.
Verify: component test.
Complexity: Small   Regression risk: Low

LOGIC-011 | Low | High | Confirmed
Title: Letters and how-to-submit pages depend on a section named exactly "Letter to the Editor"
Where: shared/reader/section-link/section-link.ts:2-3; backend/public-articles/public-archive/public-archive.ts:46-52; app/(public)/letters/page.tsx:15-18
Problem: The letters archive finds its section by name. If an administrator renames it (the taxonomy rename UI allows it; D-09), `/letters` shows "Archive temporarily unavailable" with HTTP 200 (the in-code comment says missing taxonomy must stay 404), and the nav link and the "How to submit a letter" link stop appearing. The error text tells readers to retry, which will never succeed.
Path to failure: Rename the section to "Letters to the Editor". `/letters` and sitemaps degrade.
Checked and not mitigated by: no guard in the rename function or note in the taxonomy form.
Impact: Public page silently broken by a routine admin edit.
Fix: Return `notFound` for a missing letters section, and either block renaming that section or key it by a stable slug.
Test: archive test where no section matches: `notFound`.
Verify: public archive unit test.
Complexity: Small   Regression risk: Medium
Related: D-09

LOGIC-012 | Informational | High | Confirmed
Title: Dead and stale deletion messages
Where: frontend/features/articles/components/article-deletion/article-deletion.tsx:20-21; article-row-actions.tsx:23-24; shared/articles/article-deletion/article-deletion.ts:21
Problem: `media_cleanup_required` ("Permanent deletion is not available for it yet") was returned only by migration 20261107040000 (line 48). The current function (20261107041300) deletes media and returns no such code, so the message and enum entry are unreachable and tell administrators something false if ever shown. The same applies to the row copy "has media history, so it cannot be permanently deleted yet".
Fix: Remove the code and messages, or keep it in the enum for forward compatibility and word it neutrally.
Test: none needed.
Complexity: Small   Regression risk: Low

LOGIC-013 | Medium | High | Confirmed
Title: Test gaps for the pages in this lane
Where: app/(dashboard)/dashboard/review/page.tsx; backend/articles/review-queue/review-queue.ts; app/(dashboard)/dashboard/admin/media-cleanup/page.tsx; frontend/features/media/components/media-cleanup/media-cleanup-control.tsx; app/(public)/letters/page.tsx; app/(public)/letters/how-to-submit/page.tsx; app/(public)/letters/error.tsx
Problem: No test file next to any of these. Have tests: admin articles page and detail page, admin-article-list, article-deletion, review-queue component, dashboard page, about page, site-information. Gaps: review-queue backend (author redirect, 100-row parse, error path), review page error state, control behavior (LOGIC-003), letters metadata (noindex when no instructions), the not-admin branch of media-cleanup (DEFERRED TEST-002).
Impact: LOGIC-001 to LOGIC-003 and LOGIC-011 are untested behaviors.
Fix: Add the tests named in each finding first.
Complexity: Medium   Regression risk: Low

## Handoffs
- C-03 still reproduces here (lifecycle controls line 216); the fix plan marks it Fix now.
- Security lane: `getReviewQueue` redirects authors but the admin pages return 200 with "Administrator access required"; confirm this is the intended denial style (backend queries re-check roles, so no data exposure seen).
- Performance lane: admin list `ilike '%term%'` on `articles.title` has no trigram index; fine at today's size, measure with C-25.

## Decision challenges
None.

## Examined with no findings
- Admin detail page: guard order, uuid check, not-found path, archived controls (read fully).
- Admin query cursor encoding and decode, status and search binding (read fully; only the character set issue above).
- Dashboard My articles ownership filter (`owner_profile_id` equality, correct for every role) and pagination links; returned note rendering (only when not in review).
- About page and site-information component: paragraph splitting, plain-text rendering, mailto helper, empty and unavailable states, metadata gating on unset text (read fully, has tests).
- Deletion SQL path for audit (`article.deleted` event), receipt replay, homepage selection removal (read, no defect seen; media key retirement not traced).

## Not examined
- Media key retirement into the cleanup ledger on article deletion (trigger or function behind `delete from media_assets`).
- CSS modules, mobile layout, dark mode for these pages; no runtime or screen reader checks.
- `article-lifecycle-controls` beyond the refresh line; `get_media_cleanup_status` SQL body.

## Top five
1. LOGIC-002 (health chip contradicts deletion readiness)
2. LOGIC-001 (review queue cap hides newest publications)
3. LOGIC-003 (cleanup control stuck on failure)
4. LOGIC-004 (search rejects normal punctuation)
5. LOGIC-011 (letters page tied to a section name)
