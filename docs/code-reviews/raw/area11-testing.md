# Area 11 testing review: Playwright suite (e2e/, playwright.config.ts)

Code root /private/tmp/the-gavel-uiux (eb2f6ff). Read only; nothing executed. "Cause proven" means a spec line contradicts current UI code; "Needs runtime check" means no static mismatch was found.

## Shared fixes (highest leverage, do these first)

S1. Editor user in the fixture: e2e/support/draft-list-fixture/draft-list-fixture.ts:73 (`users` object) and :134 (memberships insert uses `case when admin then administrator else author`). Add `editor: base + 6` (base+5 is the members suite pending user; windows of 40 never collide between projects) and map it to `'editor'::public.app_role`. Cleanup already deletes by `userIds`, so it needs no change. Helps: article-lifecycle, article-media (editor upload on a submitted article), new review-queue spec.
S2. Review-state helper on the fixture: `requestReview(n)` doing `update public.articles set review_requested_at=now() where id=...` (column from migration 20261119020000). Lets editor specs skip the author UI path; keep one UI spec for the real author submit.
S3. Confirm-dialog helper, new e2e/support/confirm-dialog/confirm-dialog.ts: `const d = page.getByRole("alertdialog")`; `confirmIn(page, label)` clicks `d.getByRole("button",{name:label,exact:true})`; `cancelIn(page, label)` same for the cancel label. Needed because the confirm button label often equals the trigger label ("Remove image"), so an unscoped `getByRole("button")` becomes a strict-mode violation. Labels (from src): publish "Publish", archive "Archive", submit "Submit for review"? (lifecycle uses `label.replace(" article","")`, so "Submit for review", "Publish", "Archive", "Restore"), return "Return to author" (needs a note, textarea "Note to the author"), deactivate "Deactivate", delete "Delete permanently", discard "Discard changes", conflict panel "Load saved version" / cancel "Keep my changes", remove main image "Remove image" / "Keep", discard upload "Discard upload". Pattern is already proven in admin-articles.spec.ts:57-63 (passes today).
S4. Role map for specs. Author: owns drafts, submits, cannot publish, cannot edit anything once published (page renders read-only view with `<h1>{title}</h1>`, page.tsx `viewOnly`). Editor: edits/publishes only articles in review or own drafts; cannot edit published (article-permissions.ts `edit`), archives only what they published. Administrator: everything. Any spec where an author edits, publishes or uploads on a published article must switch actor to administrator (or editor for publish).
S5. `window.dialog` handling: only `draft-navigation-guard.tsx:28` still uses native `window.confirm` (leaving a dirty editor) plus beforeunload. Specs for that path (draft-conflict-recovery test 3, and `page.once("dialog")` before a dirty `page.reload()`) stay valid; all others must move to S3.

## Per-spec diagnosis (13 stale specs)

Legend: cost S/M/L = under 1 hour / half a day / a day.

1. e2e/drafts/article-lifecycle.spec.ts (all 3 tests) | cause proven | M
 - L25-28,39,59,94: `page.once("dialog",...)`; the app uses an in-page alertdialog (use-confirm.tsx), so nothing is accepted and status never changes (`fixture.article(21).status` stays draft after dismiss, accept never fires).
 - L19-20: author is offered "Submit for review", not "Publish article" (article-permissions.ts `publish` is false for author; lifecycle-controls offers `capabilities`). `getByRole("button",{name:"Publish article"})` finds nothing.
 - L18: owner-author on `fixture(21)` still sees "Edit draft" heading (ok).
 - Change: test 1 becomes author submits (confirm "Submit for review"), status draft with `review_requested_at` set, author page becomes view-only; editor (S1) opens, clicks "Publish article" and confirms "Publish"; expected counts revisions 1/audits 1/receipts 1 may now be 2 after submit (submit writes a receipt), so recompute from a first run. Editor then archives (allowed because publishedByMe) and expects "This article is archived. Editing is unavailable.". Test 2 (unready draft) run as editor or admin on article 18 with S2; alert text "not ready to publish" still matches `failureMessage.invalid_input`. Other-owner check stays (404 is stronger than count 0). Test 3 (legacy published body) run as admin; view `unsupportedContent` renders controls when `capabilities.archive`.

2. e2e/drafts/published-edit.spec.ts (tests 1 and 3; test 2 archived read-only likely passes) | cause proven | M
 - L16-31: author opens "Edit published article" and edits. Author is read-only on published (`<h1>{title}</h1>` view). Heading/Save article/Title fields absent.
 - L26-29: `Edit article: ...` link exists in author's "My articles" but leads to the read-only view; admin's own list excludes other owners' articles, so the admin path must be `/dashboard/admin/articles/{id}` or a direct URL.
 - L101: `page.once("dialog")` for "Load latest saved version" is now the in-page confirm (S3, confirm label "Load saved version").
 - Test 3 (L113-): author uploads/replaces main image on a published article; media changes on published articles are administrator-only (DEFERRED.md decided item, ADR 0012). Change actor to admin.
 - Change: both "owner" and "administrator" contexts become two administrator sessions (same user `users.admin` in two browser contexts) so the version-conflict flow remains. Editors cannot edit published, so no editor is needed here.

3. e2e/drafts/edit-drafts.spec.ts (test 4 only fails) | cause proven | S
 - L196-205: `publishedPage.getByLabel("Title (required)")` and "Save article" as author on published article 20. Author now sees the read-only view. Change: assert the author sees "Editors and administrators make changes to published articles." and no Save button; add an admin context asserting Title enabled and "Save article" visible. Other tests in the file (format/save, unsafe paste, admin saves author draft, unapproved, near-limit action) match the current UI.

4. e2e/drafts/draft-conflict-recovery.spec.ts (tests 1 and 5; test 2 uses dialog accept that is now unused but harmless; tests 3 and 4 still valid by S5) | cause proven | M
 - L68, L75: native dismiss/accept around "Load latest saved version"; now an alertdialog titled "Load the saved version of ...?" with buttons "Keep my changes" and "Load saved version" (draft-conflict-panel.tsx:82-88). Replace with cancelIn/confirmIn. The assertion after dismissal (title unchanged) is a real check; keep it.
 - L263-272: `admin.once("dialog")` before "Publish article" now needs confirmIn "Publish"; `page.once("dialog")` for "Load latest saved version" needs confirmIn "Load saved version".
 - L276-: after the admin publishes, the author reloads into the published article and expects an editable form ("Edit published article", Title field, "Save article"). Author is now view-only there. Change: run the "reload into published mode and save" half as the admin (or end the test at the "now published" notice, which is the recovery behavior under test).
 - `window.location.reload()` in the status-changed section is raw reload (no in-page confirm) and still raises beforeunload; the `page.once("dialog")` pairs at L288-293 therefore still apply.

5. e2e/drafts/draft-selections.spec.ts (test 1 fails; tests 2-4 match UI) | cause proven | M
 - L34-47: types a seeded credit-only profile name and clicks option `Synthetic X guest (task9-X-guest)`. Migration 20261116020000: contributor search (`search_contributors`) returns only profiles with `auth_user_id`, credit-only rows are not searchable or reusable, public pages removed. The option never appears.
 - Change: type a new name and click the option `Add 'NAME' as a one-off credit` (contributor-combobox.tsx, notice "One-off credit added..."). Second credit with the same name creates a second row (no reuse), so assert two distinct profile ids via `fixture.selections().credits`. After reload the combobox value is `NAME (slug)`; the `toHaveValue(/NAME/i)` regex still works. Remove the unused credit-only profile insert (id(94)) from `setupSelections` and its cleanup (draft-list-fixture.ts, `selectionsInstalled` block).

6. e2e/drafts/article-media.spec.ts | cause proven | S
 - L63-64: `getByRole("button",{name:"Remove image"}).click()` now opens an alertdialog ("Remove the main image?", confirm label "Remove image", article-media.tsx:462-470) and then "Image removed." never appears. Add confirmIn(page,"Remove image") (must scope to the dialog; two buttons share the name). Rest of the labels (Image file, Alt text, Image credit, Caption, Attach image, Update image details, "Image ready to attach.", "Attached image: ...") match article-media.tsx.
 - Add the deferred editor case (author submits, upload control locked, editor uploads) after S1/S2.

7. e2e/drafts/admin-deletion.spec.ts (test 1) | cause proven | S
 - L38-39: after typing DELETE, clicking "Permanently delete article" opens a confirm ("Permanently delete this article?", label "Delete permanently", article-deletion.tsx:84-95); no step confirms it, so the URL never changes to `?deleted=1`. Add confirmIn "Delete permanently".
 - L79: expects text `Deleted article ${id}`; admin-audit.tsx:107 renders only `<span>Deleted article</span>` (no id, article no longer exists). Change to count of events with chip "Deleted" on `?action=article.deleted`, or assert the list shows "Deleted article" and compare the count before and after.
 - Test 2 (author denied) is fine.

8. e2e/drafts/admin-members.spec.ts (test 1) | cause proven for four points | S-M
 - L54 `page.on("dialog")`: Deactivate now opens an in-page confirm ("Deactivate this member?", label "Deactivate", member-controls.tsx:134-143); add confirmIn.
 - L35 `browser.newContext()` has no baseURL, so `personPage.goto("/dashboard")` is a relative URL error (other specs pass `baseURL: "http://127.0.0.1:3100"`). Add it.
 - L45 `member.getByText("Author",{exact:true})` matches both the role badge and the `<option>Author</option>` in the role select, strict-mode violation (member-controls.tsx:183-185 and admin-member-list.tsx role span). Scope to `member.locator("[data-role]")`.
 - L60 `getByRole("link",{name: email})`: the member link text is `displayName ?? email` (admin-member-list.tsx:160-166), and the claimed person has a display name, so the link name is the name, not the email. Use the name or locate by the row. Also verify heading "Activity for ${email}" and text "Deactivated membership for ${email}" against members/audit/page.tsx (not read; Needs runtime check).
 - Also add an editor option to the role change step ("Editor") since the select now has three roles.

9. e2e/drafts/admin-audit.spec.ts | Needs runtime check | S (once cause found)
 - Read all three tests against admin-audit.tsx and audit/page.tsx; nav link "Article activity" (dashboard-nav.tsx:14), pills label Archived, "Next page", "Reset filter", alert "Administrator access required.", chip "Archived", actor label "Synthetic list member ·" all still exist. No static mismatch. Run one desktop pass and read the first failure; likely candidates: the audit list now includes events from other fixtures sorting ahead (seedAudit uses `now()+1 year`, so unlikely), or the nav click on mobile (nav is a horizontal scroll list; element may be off-screen, use `scrollIntoViewIfNeeded` or go to the URL directly).

10. e2e/drafts/admin-homepage.spec.ts (test 1, desktop only) | Needs runtime check | S-M
 - Labels match (`Set X as lead`, `Add X to Featured News`, region names "Lead story"/"Featured News"/"Published stories", Save has aria-label "Save homepage selections", "Homepage selections saved."). The library lists only the newest page of published stories from the admin article query (homepage-stories-action.ts); the spec clicks "Set ... own 20 as lead" without searching first, so on a database with other published rows it can fall off page one. Fix by searching for the fixture title before the first click, as the second step already does. Also `prepareHomepage` refuses to run if `homepage_selections` is non-empty (fixture L~220), so one aborted run poisons every rerun until cleanup.

11. e2e/drafts/create-drafts.spec.ts | Needs runtime check | S-M
 - Reading the labels (Title (required), Section (required), Excerpt, SEO keyphrase, Meta description, Create draft, Back to My articles, Retry original save, "Review the highlighted...", heading "New draft"/"Edit draft") finds no mismatch. Suspects: regex `getByLabel(/Title/)` and `/Section/` can now match more than one control (strict mode), the `toEqual` on `fixture.created()` (L58-67) is exact and the draft row gained `publication_date`/review columns; the Tab loop at L36-48 counts controls and the new publication date input and Cancel button change the stop count. Run once and read the error.

12. e2e/public-authors/public-authors.spec.ts | cause proven | M
 - L24-46 fixture: three credit-only profiles with `auth_user_id null` ("Guest Writer", "Empty Writer"), credited on every story; links, `/authors/{guest}` pages, biography and archive are the subject of the tests. After migration 20261116020000 credit-only profiles have no public page (anon `profiles_public_read` requires `auth_user_id is not null`), bylines are plain text with no slug. Clicking the "Guest Writer" link (L97-104, L206-210) finds no link; `/authors/{prefix}-guest` and `-empty` are 404.
 - Change: credit the member profile (id 301) on all stories so the link and the 12-article/older-articles/cursor assertions still run against `/authors/{prefix}-member`; keep the inactive and missing 404s; replace the guest/empty/biography blocks with two new assertions: byline shows "Guest Writer" as non-link text and `/authors/{prefix}-guest` is 404. Biography escaping check moves to the member profile (set biography with the script text).

13. e2e/public-search/public-search.spec.ts (the `test.fail` case L176-193 reported red) | Needs runtime check | S
 - Deferral allows exactly this case to fail (docs/superpowers/plans/2026-11-11-resource-404-framework-fix.md). CI red means either an unexpected pass (Next fixed or the not-found shell changed; then remove `test.fail`) or the serial group failed earlier (plan notes "Search temporarily unavailable" from the shared `private.public_search_budget`, 128 tickets/minute, shared by desktop, mobile and every public spec). Determine by running `pnpm exec playwright test e2e/public-search --project desktop` once. If the earlier test failed, the throttle is the cause, see TEST-009.

## Findings

TEST-001 | High | High | Confirmed
Title: No editor user anywhere in browser tests; editor role, review queue and submit flow have zero browser coverage
Where: e2e/support/draft-list-fixture/draft-list-fixture.ts:73,134; e2e/global-setup/global-setup.ts (users 1-5); no spec mentions the editor role or /dashboard/review (grep over e2e/ finds only contributor role strings)
Problem: fixtures create author and administrator only. The editor role (migrations 20261119010000/020000/20261120030000), the review queue page, "Submit for review", "Return to author" with a note, editor-only publish and the read scope exist only in pgTAP and Vitest.
Path to failure: a UI regression in lifecycle-controls capabilities (e.g. editor offered Publish on an unsubmitted draft, or author offered Publish) passes every layer except a browser.
Checked and not mitigated by: article-permissions.test.ts covers the pure function; lifecycle-controls and review-queue have component tests; pgTAP covers authority. Nothing proves the wired page.
Impact: the main new workflow of the redesign is untested end to end.
Fix: S1 + S2 (editor fixture, review helper), then specs: author submit locks editing and upload; editor sees it in /dashboard/review, edits, returns with note, publishes; author denied publish buttons; editor denied edit on published.
Test: `editor publishes a submitted article` (status published, publishedBy = editor), `author sees no Publish button and no editable form after submit`, `editor cannot open a draft that is not in review (404)`.
Verify: run both projects.
Complexity: Medium   Regression risk: Low
Related: TEST-002

TEST-002 | High | High | Confirmed
Title: 13 stale browser specs keep CI red and mask the dependency scan
Where: e2e/drafts/* (listed above); .github/workflows/ci.yml:76-84
Problem: the e2e step fails, and steps after it (`pnpm audit --prod`, `pnpm audit`) have no `if: always()`, so they are skipped. CI also retries (retries: 2) each failing test, tripling time on 13 specs x 2 projects.
Path to failure: any PR is red; real e2e regressions and audit results are hidden among known failures; people learn to ignore red.
Checked and not mitigated by: DEFERRED.md records it; nothing makes the failing set explicit or non-blocking.
Impact: no usable browser signal; slows every CI run toward the 30-minute job limit.
Fix: repair the specs in the order given in "Order of work" below; until then do not delete them (see "Coverage if deleted"). Add `if: always()` to the two audit steps.
Test: CI green on both projects.
Verify: `pnpm test:e2e` on a reset local stack.
Complexity: Large (about 2 days total)   Regression risk: Low
Related: TEST-001

TEST-003 | High | High | Confirmed
Title: Specs still use native dialog handlers for in-page confirmations
Where: article-lifecycle.spec.ts:25,28,39,59,94; draft-conflict-recovery.spec.ts:68,75,128,263,272,288,293; published-edit.spec.ts:101; admin-members.spec.ts:54; draft-selections.spec.ts:177 (valid, beforeunload)
Problem: `page.once("dialog", d => d.accept())` never fires for use-confirm.tsx (role alertdialog). Worse, a dismiss-then-assert-unchanged pair (article-lifecycle L25-27, conflict L68-72) now passes vacuously if the click did nothing.
Impact: stale or, in the dismiss case, assertions that cannot fail.
Fix: S3 helper `confirmIn`/`cancelIn`; also assert the dialog appeared (`await expect(page.getByRole("alertdialog")).toBeVisible()`) before cancelling, so the cancel branch is not vacuous.
Test: in lifecycle, `cancel keeps status draft and edit_version unchanged` asserts the dialog was visible.
Complexity: Small (helper) + per spec   Regression risk: Low

TEST-004 | Medium | High | Confirmed
Title: Specs encode the old role model (author publishes and edits published articles)
Where: article-lifecycle.spec.ts:19-45, published-edit.spec.ts:16-100,113-, edit-drafts.spec.ts:196-205, draft-conflict-recovery.spec.ts:276-300
Fix: see S4 and per-spec notes. These are not selector fixes; the intended behavior changed. Rewritten tests must also assert the new denials (author gets no Publish/Save article on published; editor cannot edit published), which are the "role and ownership denials" AGENTS.md requires.
Complexity: Medium   Regression risk: Low

TEST-005 | Medium | High | Confirmed
Title: Contributor/guest tests still assume a searchable credit directory
Where: draft-selections.spec.ts:34-47; public-authors.spec.ts:24-46,97-110,206-210; draft-list-fixture.ts `setupSelections` guest profile
Fix: see specs 5 and 12; also add an assertion that a typed credit-only name is not offered on a second article (no reuse) and that guest `/authors/x` is 404.
Complexity: Medium   Regression risk: Low

TEST-006 | Medium | High | Confirmed
Title: Playwright webServer has no explicit timeout; production build plus start must finish in the 60 s default
Where: playwright.config.ts:26-27 (`command: "pnpm build && pnpm start --port 3100"`, no `timeout`)
Problem: docs/testing.md records "58.2 seconds including configured production build/start" on a fast machine; a slower CI runner or colder cache exceeds 60 s and the whole suite fails before any test, indistinguishable from a product failure.
Fix: add `timeout: 180_000` to `webServer`.
Test: none; verify with a CI run on a cold cache.
Complexity: Small   Regression risk: Low

TEST-007 | Medium | High | Confirmed
Title: CI skips two documented check scripts
Where: package.json:23-24 (`test:search-index`, `test:public-search`) vs .github/workflows/ci.yml:45-84 which runs format:check, lint, typecheck, test, gitleaks, supabase reset, test:db, db lint, db:types:check, draft-contract, draft-editor, draft-concurrency, e2e, audit
Problem: the search index and public search checks (the only guard for search ranking and throttle behavior outside the browser spec) never run in CI. `scripts/import-boundaries` and `media-cache-backfill` have no script entry (import-boundaries may run inside `pnpm test`; not verified).
Fix: add the two scripts to ci.yml after `test:draft-concurrency` if they run on a plain local stack; otherwise document them as manual in docs/testing.md.
Test: CI log shows both steps.
Complexity: Small   Regression risk: Low

TEST-008 | Medium | Medium | Probable
Title: Singleton data written by specs is never restored, so reruns on a long-lived local database fail
Where: admin-site-information.spec.ts:15-20 (writes mission; `ensureSiteUnset` throws if not empty, draft-list-fixture.ts:157), admin-homepage.spec.ts:8-12 and fixture `prepareHomepage` (refuses non-empty homepage_selections; cleanup restores edit_version only if it deleted rows), admin-deletion.spec.ts:30-40 (mobile skipped for shared cleanup health)
Problem: CI starts from a reset database so it passes there; locally the second run throws "Site settings are not empty" or the homepage refusal. Combined with fixed IDs and the "Reserved ... already exist" guards, any aborted run (Ctrl-C skips afterAll) blocks the next one with a SQL exception until manual cleanup.
Fix: make `afterAll` reset `site_information` to its empty row and `homepage_curation`, or have setup clear rows owned by the reserved IDs first; document `supabase db reset` before `pnpm test:e2e` in docs/testing.md.
Test: run the suite twice back to back, expect green.
Complexity: Small   Regression risk: Low

TEST-009 | Medium | Medium | Needs runtime check
Title: Shared public-search ticket budget and parallel projects can throttle unrelated specs
Where: e2e/public-search/public-search.spec.ts:221 (`waitForTimeout(1200)`), playwright.config.ts:7-8 (`workers: 2`, `fullyParallel: true`), plan note "Search temporarily unavailable"
Problem: `private.public_search_budget` allows 128 tickets per minute for the whole database; desktop and mobile search specs plus the header search box on every public page spend from it, and the throttle test mutates the sequence (`setval`) while another worker may be rendering. A fixed 1.2 s sleep is the only proof that prefetch did not run.
Fix: gate the throttle test behind the existing `SEARCH_BROWSER_WORKDIR` single-worker run (already the case for the body of the test; keep it that way), and replace the sleep with `expect.poll` on the counter staying at 1 for a bounded window.
Test: run `pnpm exec playwright test e2e/public-search --repeat-each=3`.
Complexity: Small   Regression risk: Low

TEST-010 | Medium | Medium | Probable
Title: Mobile viewport: sticky save bar can cover lifecycle buttons the new specs click
Where: draft-form.tsx saveBar (`data-draft-save-bar`) contains the compact lifecycle buttons; DEFERRED.md row on the unconfirmed iPhone Save tap; body-images mobile fix
Problem: specs click "Publish article", "Submit for review" and "Save draft" inside the sticky bar; Playwright scrolls to the element, but a toolbar or banner overlay (as with body images) makes clicks land on the wrong element on iPhone 13 emulation.
Fix: after rewriting, run the lifecycle and media specs under the `mobile` project first; if a click is intercepted, fix the layout (not the test) as was done for body images.
Complexity: Small   Regression risk: Low

TEST-011 | Low | High | Confirmed
Title: Failure evidence is not kept in CI
Where: playwright.config.ts:17-18 (`reporter: "list"`, `trace: "on-first-retry"`), ci.yml (no upload-artifact step)
Problem: traces are written to test-results/ on the runner and discarded; with 13 failing specs and no artifact, fixing requires reproducing locally.
Fix: add `actions/upload-artifact` for `test-results/` with `if: failure()` (pin by SHA like the other actions).
Complexity: Small   Regression risk: Low

TEST-012 | Low | High | Confirmed
Title: Container name `supabase_db_the-gavel` hard-coded in three places
Where: e2e/global-setup/global-setup.ts:11, e2e/support/draft-list-fixture/draft-list-fixture.ts:`sql()`, public-authors.spec.ts:26, public-search.spec.ts:11, public-metadata/metadata-fixture.ts (not read)
Problem: depends on `project_id = "the-gavel"` in supabase/config.toml:5 and Docker naming. Works in CI; breaks in any worktree with a different project id (the review checkout /private/tmp/the-gavel-uiux shares the name, which is also why two stacks collide).
Fix: one `dbContainer()` in local-supabase.ts used by all callers.
Complexity: Small   Regression risk: Low

## Coverage if the stale specs were deleted (browser layer)

Would have no browser test at all: author submit/lock and editor publish (already none today); draft conflict review and deliberate adopt (draft-conflict-recovery); published-article edit and published photo replacement with public rendering (published-edit); main image upload/attach/unlink (article-media); permanent deletion with late-upload cleanup (admin-deletion; only pgTAP and concurrency would remain); membership list, claim on first sign-in, role change and deactivation (admin-members); article activity filter and paging (admin-audit); homepage curation save (admin-homepage); category, tag and one-off credit selection round trip (draft-selections); create draft with lost response retry (create-drafts); public author pages and credits (public-authors); no-JS resource 404 marker (public-search). Remaining passing specs cover: access boundary, security headers/CSP, my-articles list, save recovery, taxonomy, own profile, site info, body images, admin article management, public pages. So deletion would remove every lifecycle, media and publish journey; do not delete.

## package.json vs CI

Run by CI: format:check, lint, typecheck, test, test:db, db lint, db:types:check, test:draft-contract, test:draft-editor, test:draft-concurrency, test:e2e, audit x2. Not run by CI: test:search-index, test:public-search (TEST-007), test:db:clean (equivalent to reset plus test:db, fine). `test:db` in CI follows a fresh reset, so the local 027/056-058 failures (leftover data) do not appear there.

## Flakiness summary

- Fixed waits: public-search.spec.ts:221 (1200 ms), security-headers.spec.ts:96 (300 ms). Everything else uses web-first assertions.
- Parallelism: `fullyParallel` with `describe.configure({mode:"serial"})` in each fixture file, separate user and article ID windows per project and per suite; sound. Shared singletons: site_information, homepage_curation, media cleanup health, public search budget (handled by skip on mobile except the budget).
- `retries: 2` in CI with serial suites: a retry re-runs `beforeAll`; the earlier `afterAll` has run so IDs are free, but a worker crash mid-suite leaves rows and the retry then fails the "Reserved ... already exist" guard.
- Native docker `execFileSync` psql per helper call: slow (each call a process) but deterministic.

## Estimated fix effort (after S1-S3 land, about half a day for the shared helpers)

admin-deletion S, article-media S, edit-drafts S, public-search S (after one run), admin-audit S (after one run), create-drafts S-M (after one run), admin-members S-M, admin-homepage S-M, draft-selections M, draft-conflict-recovery M, article-lifecycle M, published-edit M, public-authors M. Total about 2 working days including a first local run to read real failures; the three "Needs runtime check" specs are the only ones whose cause is not provable from source.

Order of work: S1+S2+S3, then admin-deletion, article-media, edit-drafts, admin-members, draft-conflict-recovery, draft-selections, article-lifecycle (with new editor specs), published-edit, public-authors, then the three runtime-check specs, then TEST-006/007/011 config changes.

## Handoffs

- Dashboard nav on mobile is a horizontal scroll list (dashboard-nav.tsx); a test clicking admin links off-screen may need scroll. Frontend/UX lane.
- `draft-navigation-guard.tsx:28` uses native `window.confirm` while every other confirm is in-page; inconsistent UX and a test-handling split. UI lane.
- admin-audit.tsx:107 shows "Deleted article" with no identifier, so deleted-article events are indistinguishable in the list. Product/UI lane.

## Decision challenges

None.

## Examined with no findings

access-boundary, security-headers (CSP assertions present), own-profile, admin-taxonomy, drafts.spec, draft-save-recovery, body-images, admin-articles: skimmed by test names and labels only (pass today per the deferred list).

## Not examined

public-metadata, public-article, public-tags, public-archives, public-information, public-shell, reader-shell specs and metadata-fixture.ts (not on the stale list); members/audit/page.tsx heading text; scripts/*-check content; `pnpm test` import-boundaries coverage.

## Top five

TEST-001, TEST-002, TEST-003, TEST-006, TEST-004
