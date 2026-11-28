# Area 9 testing review: site information and admin audit log

Code root /private/tmp/the-gavel-uiux. Read-only; nothing run. Layers: pgTAP 008/021/029/065, Vitest (site-information command/actions/form, admin-audit backend/UI/page), e2e (stale, red).

Coverage confirmed good (not repeated below): SQL site-information save rejects markup, email, unsafe socials, oversize; replay, request_conflict, stale, no-op, audit-failure rollback (029); anonymous/author/inactive denial for audit reader (021); audit table update/delete/insert denied to anon, inactive, author, active administrator (008:120-186); audit search matching and wildcard `%` (065); public reader hides unsafe stored values (037:33-58).

TEST-001 | High | High | Confirmed
Title: No editor-role denial for site information writes or audit reads in any layer
Where: supabase/tests/029_site_information.test.sql:12-18 (users 1,2,4 only); supabase/tests/021_article_audit_read.test.sql:25-30; src/backend/site-information/site-information/site-information-actions.test.ts:28; src/backend/articles/admin-audit/admin-audit.test.ts:102; supabase/tests/067_editor_role_review.test.sql (no audit or site_information reference)
Problem: Editor role was added (20261119020000) after these tests. Only author and inactive are denied. The code gate is `role !== "administrator"`, and the SQL gate is `private.is_active_administrator()`, so the likely behaviour is correct, but nothing would fail if an editor were let in (for example by a new `is_staff` helper).
Path to failure: A future refactor widens the gate to editors; no test fails.
Checked and not mitigated by: grep for "editor" in the four test files returns nothing relevant.
Impact: Authorization regression on administrator-only settings and the audit trail goes unnoticed.
Fix: Add tests only.
Test: pgTAP 029: as an active editor, `save_site_information(...)->>'code' = 'forbidden'` and `count(get_site_information())=0`. pgTAP 021/065: editor `throws_ok list_article_audit_events()` 42501 (also with a search term). Vitest: editor in actions test returns forbidden with `rpc` not called; `getSiteInformation` and `listAuditEvents` reject for editor.
Verify: Temporarily make the gate accept `editor`; the new tests fail.
Complexity: Small   Regression risk: Low

TEST-002 | High | High | Confirmed
Title: Admin page tests missing for site and members audit (TEST-002 in DEFERRED.md confirmed); audit page lacks editor and pending cases
Where: src/app/(dashboard)/dashboard/admin/site/page.tsx (no page.test.tsx); src/app/(dashboard)/dashboard/admin/members/audit/page.tsx (no page.test.tsx); src/app/(dashboard)/dashboard/admin/audit/page.test.tsx:25 (author only)
Problem: The site page's denial branch (`access.role !== "administrator"` renders an alert and no form), its load-failure branch ("Unable to load site information.", retry link) and the happy path render are untested. Members audit page the same. Audit page covers author but not editor.
Path to failure: A change to the role check renders the form or loads data for non-administrators; only the backend (which throws) would stop it, and that is also untested for editors.
Checked and not mitigated by: `git ls-files` shows no test beside either page; e2e specs are stale.
Impact: Page-level access control and error states unguarded.
Fix: Add tests only.
Test: Vitest `site/page.test.tsx`: for author, editor, and pending-style access, expect alert "Administrator access required." and `getSiteInformation` not called; administrator renders `SiteInformationForm` with the fetched value; `getSiteInformation` rejecting renders "Unable to load site information." with a retry link; a `NEXT_REDIRECT` error is rethrown (`unstable_rethrow`). Same shape for members/audit. Add editor case to audit page test.
Verify: Run the new test files.
Complexity: Small   Regression risk: Low
Related: TEST-001

TEST-003 | Medium | High | Confirmed
Title: `getSiteInformation` (admin read) has no unit test
Where: src/backend/site-information/site-information/site-information.ts:24-50 (directory holds only the actions test)
Problem: Role guard, `z.array(rowSchema).length(1)` (zero or two rows must fail), field mapping (snake to camel, all three social fields), and RPC error masking have no test.
Path to failure: A mapping slip (for example `facebookUrl` read from `linkedin_url`) is invisible; the form would then save the wrong link back on the next save.
Checked and not mitigated by: form test passes a hand-built `information`; actions test mocks only the save.
Impact: Wrong or leaked settings; silent data swap.
Fix: Add test only.
Test: Vitest `site-information.test.ts`: author or editor rejects "Administrator access required." with no RPC; RPC row with distinct values per field maps to the expected object; empty array and two rows reject; RPC `error` rejects with a generic message.
Verify: Swap two fields in the mapper; the test fails.
Complexity: Small   Regression risk: Low

TEST-004 | Medium | High | Confirmed
Title: URL and scheme validation cases are thin; SQL and Vitest cover different subsets
Where: src/shared/site-information/site-information/site-information-command.test.ts:35-46 (only `javascript:` and `instagram.com.evil.test`, instagram only); supabase/tests/029_site_information.test.sql:26-33 (no instagram variants beyond one host trick, no data: or protocol-relative)
Problem: No case for `data:`, `//instagram.com/x` (protocol-relative), `http://` instagram, uppercase `HTTPS://`, userinfo `https://instagram.com@evil.test/`, port, Unicode lookalike host (`https://ınstagram.com/x`), non-ASCII path, whitespace or newline inside or trailing the URL, `..` in spotify and facebook paths (regex class allows `.` and `/`), and exactly 255 versus 256 characters in TypeScript. Social kinds spotify, linkedin and facebook have no Vitest negative cases at all, only a positive save and forwarding.
Path to failure: A loosened regex in either layer (they must stay in sync, per the comment "mirrors SQL private.is_valid_social_url") ships without a failing test; the two layers could drift unnoticed.
Checked and not mitigated by: the public reader also filters (037:33-58), but that is the last line, not a guard on save.
Impact: Unsafe or lookalike links stored and rendered in the public footer.
Fix: Add table-driven cases; add a parity list used by both layers.
Test: Vitest `it.each` over {instagram, spotify, linkedin, facebook} x {`data:text/html,x`, `//host/x`, `http://...`, `HTTPS://...`, `https://x@evil.test/`, `https://host:8080/`, `https://ınstagram.com/x`, `https://instagram.com/a b`, `https://instagram.com/a\n`, 256-char URL} all `success === false`; pgTAP `is(... ->>'code','invalid_input')` for the same list through `save_site_information`, plus accept at exactly 255.
Verify: Loosen each regex by one character in a scratch branch; a case fails.
Complexity: Small   Regression risk: Low

TEST-005 | Medium | Medium | Probable
Title: Text-length and Unicode boundaries untested across TypeScript and SQL
Where: src/shared/site-information/site-information/site-information-command.ts:6-16 (`.max(5000)` counts UTF-16 units); supabase/tests/029:41 (rejects 5001 only)
Problem: No test accepts exactly 5000 characters; none uses astral characters (emoji count 2 in JS, 1 in `char_length`), accented, right-to-left, or `\r`/NUL/tab/newline control characters. A 3,000-emoji mission passes SQL but fails the TypeScript schema with a generic invalid message. Unverified link: whether SQL counts code points (`char_length`) or bytes.
Path to failure: Staff paste emoji or non-English text near the limit and get an unexplained rejection; or a SQL change to `length()` (bytes) silently shrinks the cap.
Checked and not mitigated by: reader test retains long Unicode (reader only); form sets `maxLength=5000` in the browser, which also counts UTF-16.
Impact: Confusing failures for legitimate copy; drift between layers.
Fix: Add tests, then decide which count is authoritative.
Test: Vitest: 5000 ASCII accepted; 5001 rejected; 2,501 emoji (5,002 units, 2,501 code points) documents the intended result; `"a\u0000b"`, `"a\rb"` rejected; `"a\tb\nc"` accepted. pgTAP: same through the RPC.
Verify: Run both layers with the same fixtures.
Complexity: Small   Regression risk: Low

TEST-006 | Medium | High | Confirmed
Title: Audit events have no test for several administrative actions
Where: supabase/tests (grep per action)
Problem: Actions with a SQL emitter in migrations but no assertion that an event row is written: `article.submitted`, `article.returned` (019 lifecycle tests assert published and archived only), `membership.role_changed` (emitter in 20261119020000:963, 20261111110000:189; 022 asserts approval and deactivation only), `profile.deactivated`, `profile.updated` for admin-edited profiles (027 asserts the own-profile count by resource only, not the action), `category.updated` (026 covers section only), `article.updated` after a lifecycle-time edit by an editor, and the media-related events if any. Audit-failure rollback (audit insert fails so the write rolls back and a safe error returns) exists only for site information (029:48-51) and deletion (030:27); none for taxonomy, homepage, membership, profile, publish/return.
Path to failure: A refactor drops or mislabels an event (for example role change logged as deactivation, which the case expression at line 963 already toggles) and no test fails; the trail the administrator reads is incomplete.
Checked and not mitigated by: the action list constraint only limits permitted values, not emission.
Impact: Missing or wrong accountability records.
Fix: Add per-action assertions and rollback tests.
Test: pgTAP, for each action above: after the operation, `count(*) from audit_events where action=<a> and resource_id=<id> and actor_user_id=<actor>` equals 1, and a replay or no-op adds zero. For role change: promoting author to editor yields `membership.role_changed`, demotion likewise, and neither yields `membership.deactivated`. Add `task_force_failure` constraint pattern (as 029:48) for homepage, taxonomy, membership, lifecycle: the RPC returns `unavailable` and the data is unchanged.
Verify: Comment out each audit insert in a scratch migration; the matching test fails.
Complexity: Medium   Regression risk: Low

TEST-007 | Medium | High | Confirmed
Title: Audit search and pagination edge cases untested in SQL
Where: supabase/tests/065_article_audit_search.test.sql:23-33; supabase/tests/021:44-48
Problem: Not covered: `_` and backslash literal (the code escapes `\`, `%`, `_`; only `%` is tested); combination of search with action filter and with a cursor; events sharing the same `created_at` (keyset `(created_at,id) <` tie-break); event date near Eastern-time midnight (an event at 2031-03-10T03:00Z is March 9 in New York; the fixture uses 15:00Z only) and across daylight-saving change (2031-03-09 is itself a US DST start day, so the fixture is the single interesting day but untested for the boundary); title with accents, mixed case Unicode, or a search at exactly 80 characters (81 rejected, 80 accepted not asserted); match on a "Former member" actor (profile deleted) with the term "former"; search of an article that was deleted (title gone).
Path to failure: An `escape` change makes `_` a wildcard (search "a_b" matches "axb"); a tie in `created_at` skips or repeats an event across pages; the Eastern-time conversion shifts a day.
Checked and not mitigated by: 065 asserts one fixed row only; backend test mocks the RPC.
Impact: Missing or duplicated audit rows during review; wrong date matches.
Fix: Add pgTAP cases.
Test: `hits('a_b')` is 0 for title "axb" and 1 for title "a_b"; `hits('\')` is 0 for a title without backslash; two events with identical `created_at`: page of limit 1 then cursor returns the other exactly once; event 2031-03-10T03:00Z matches `'3/9/2031'` and not `'3/10/2031'`; 80-char search lives, 81 throws 22023; search plus `p_action` returns the intersection.
Verify: Run 065.
Complexity: Small   Regression risk: Low

TEST-008 | Medium | Medium | Probable
Title: Audit immutability not asserted for the roles that matter beyond anon/authenticated, nor by constraint
Where: supabase/tests/008_content_history.test.sql:120-186; supabase/migrations/20261021040000_content_history.sql:37-40
Problem: Update and delete denial is proven for anon, inactive, author, administrator (as `authenticated`). There is no test of grant state (`has_table_privilege('authenticated','public.audit_events','UPDATE'/'DELETE'/'INSERT')` false, `service_role` and `public`), no `truncate` check, and no trigger-level immutability, so the table owner and `service_role` (default Supabase grants) can still rewrite history; nothing asserts or documents that. Editor not included in the loop. Unverified link: whether `service_role` retains table privileges after `revoke all ... from public, anon, authenticated` (it does by default grants on Supabase unless changed).
Path to failure: A later `grant ... to authenticated` or a policy change passes unless an explicit behavioural test runs for that role; a service-role code path could edit audit rows.
Checked and not mitigated by: 008 only exercises current roles.
Impact: Tamper-evidence of the audit log.
Fix: Add privilege assertions; decide whether a `before update or delete` trigger is wanted (design decision, not a test).
Test: pgTAP: `ok(not has_table_privilege(r,'public.audit_events',p))` for r in (anon, authenticated, public) and p in (INSERT, UPDATE, DELETE, TRUNCATE); editor update and delete via `throws_ok ... 42501`; if a trigger is adopted, `throws_ok` for the owner.
Verify: Run 008.
Complexity: Small   Regression risk: Low

TEST-009 | Medium | High | Confirmed
Title: Site information form tests replace the real confirm dialog with `window.confirm` and cover only 3 of 7 result states
Where: src/frontend/features/site-information/components/admin-site/site-information-form.test.tsx:3-6, 58-77; form messages at site-information-form.tsx:14-21
Problem: The test aliases `use-confirm` to `use-confirm.window`, so the in-page dialog the form actually renders (title "Reload site information?", Keep editing, focus) is never exercised here. States `forbidden`, `invalid_input` (and client-side invalid at line 111), `request_conflict`, and the idle/pending disabled state are untested; the "replayed true" success wording and "unchanged" (changed false) result message are untested; `noscript` text untested.
Path to failure: A broken message map or disabled-while-saving flag lets double submits through (a double click sends two requests with different ids) without a failing test.
Checked and not mitigated by: backend actions test checks codes, not UI text.
Impact: Admin sees wrong or no feedback; double submit.
Fix: Add component tests using the real dialog for one case.
Test: Vitest: each result code renders `messages[code]` with `role` alert or status; while the save promise is pending the Save button is disabled and a second click calls `save` once; `changed:false` shows the no-change message; Reload uses the real dialog: choose "Keep editing" leaves values and does not call `location.reload`.
Verify: Run the file.
Complexity: Small   Regression risk: Low

TEST-010 | Medium | Medium | Probable
Title: Request-id lifecycle in the form: new id after a changed edit, same id on retry, no reuse across successful saves
Where: src/frontend/features/site-information/components/admin-site/site-information-form.tsx:60-75 (retry state); test line 78 covers one retry only
Problem: Not asserted: after a successful save the next save uses a new `requestId` and the new `expectedVersion` (version+1, or unchanged when `changed:false`); editing a field after an uncertain failure discards the retained request (otherwise the old payload replays and the replay returns the old save); stale version after another administrator saved shows conflict and keeps unsaved text (SQL proves it, form test mocks the result only).
Path to failure: Two consecutive saves reuse a request id and the server replays the first receipt, so the second edit is reported saved but is not (SQL returns `replayed:true` with the old version).
Checked and not mitigated by: SQL test proves the server side only (029:43-44).
Impact: Silent lost edit in a rare sequence.
Fix: Add tests only.
Test: Vitest: two saves, `mocks.save.mock.calls[0][0].requestId !== calls[1][0].requestId` and `calls[1][0].expectedVersion === 2`; after `unavailable`, change Mission, press Save: new `requestId`; retry button hidden after edit.
Verify: Run the file.
Complexity: Small   Regression risk: Low

TEST-011 | Low | High | Confirmed
Title: Actions test lacks guard cases beyond author and request validation cases
Where: src/backend/site-information/site-information/site-information-actions.test.ts:26-79
Problem: Not covered: pending or inactive access (`status !== "active"`), unauthenticated, `getCurrentAccess` throwing (returns `unavailable`), invalid command rejected before the access check (`invalid_input`, `rpc` not called), RPC returning each of `conflict`, `request_conflict`, `forbidden`, a malformed RPC payload (`parseSiteInformationResult` maps to `unavailable`), and `revalidatePath` not called on failure or on `replayed`/no-op.
Path to failure: Reordering parse and access check changes denial codes; revalidation on failure is harmless but a skipped revalidation on success shows stale data.
Checked and not mitigated by: SQL covers server codes only.
Impact: Contract drift.
Fix: Add table-driven cases.
Test: Vitest `it.each` for access statuses and RPC payloads with the expected result and `revalidate` call counts; a payload `{ok:true,version:"2"}` yields `unavailable`.
Verify: Run the file.
Complexity: Small   Regression risk: Low

TEST-012 | Low | Medium | Probable
Title: Admin audit UI states thin: error, search empty state, long and Unicode content, keyboard and focus
Where: src/frontend/features/articles/components/admin-audit/admin-audit.test.tsx:5-100; src/app/(dashboard)/dashboard/admin/audit/page.test.tsx:34-65
Problem: Not asserted: empty state with an active search ("no results for ..." and clear-search link), actor label "Former member", a very long article title or Unicode and RTL title wrapping safely (escaped, no truncation of the accessible name), deleted article without link (covered), next and previous links disabled on the last page, an invalid `search` over 80 characters on the page (renders the safe recovery, cursor mismatch case at page level), search term echoed in the input escaped (`"><script>`), time zone rendering of the timestamp (Eastern or local) and `<time datetime>`. Page test for `searchParams` with array values (`?action=a&action=b`) also absent.
Path to failure: A search value containing markup is reflected unescaped after a refactor; array params crash the page.
Checked and not mitigated by: React escapes by default; no test pins it.
Impact: Low; polish and defence in depth.
Fix: Add tests.
Test: Vitest renders `search='"><img onerror=x>'` and expects the input value attribute equal to the text and no img element; page given `search: ["a","b"]` returns the safe error branch rather than throwing.
Verify: Run both files.
Complexity: Small   Regression risk: Low

TEST-013 | Low | Medium | Probable
Title: Concurrency test for site information covers only the simple two-writer race and skips on non-empty data
Where: scripts/draft-concurrency/site-information-races/site-information-races.test.ts:10-25
Problem: One test; it throws if the settings row is not at its initial empty state ("refusing to overwrite local data"), making it data-dependent. No case for the same `requestId` sent by two sessions at once (receipt double insert, one `replayed:true`), nor for the audit count equal to one after the race.
Path to failure: Duplicate-request race produces two audits or a unique-violation error returned as a raw failure; not detected.
Checked and not mitigated by: pgTAP 029 tests replay sequentially only.
Impact: Rare duplicate audit on double click.
Fix: Extend suite; reset the row in setup instead of refusing.
Test: Two sessions call `save_site_information(1, <same uuid>, ...)` concurrently: both return ok, exactly one has `replayed:false`, version is 2, `audit_events` count for the action is 1.
Verify: Run the concurrency suite (`pnpm` script in the repo, owner to run).
Complexity: Medium   Regression risk: Low

TEST-014 | Low | High | Confirmed
Title: e2e specs for audit and site information are stale and have no editor fixture
Where: e2e/drafts/admin-audit.spec.ts (3 tests); e2e/drafts/admin-site-information.spec.ts (2 tests); DEFERRED.md CI row (admin-audit listed red)
Problem: The audit spec is red; the site spec only checks administrator save and "authors cannot". Neither has editor, social link entry, stale version from a second tab, or search. Known and deferred (C-27); recorded here so the test list is complete.
Impact: Browser layer gives no assurance for either area.
Fix: Repair with the C-27 batch.
Test: e2e: editor navigates to `/dashboard/admin/site` and `/dashboard/admin/audit` and sees the denial alert and no form; two contexts, second save shows the conflict message; audit search by title returns the row and clears.
Verify: `pnpm test:e2e` on the isolated stack.
Complexity: Medium   Regression risk: Low
Related: C-27

## Handoffs
- Security: `socialUrlPattern.spotify` and `facebook` allow `..` and `/` sequences in paths (site-information-command.ts:45-49); low risk (host is fixed) but review.
- Security/arch: `audit_events` has no trigger-level immutability, so service role and owner can rewrite history (content_history.sql:37-40); decision, not just a test.

## Decision challenges
None.

## Examined with no findings
pgTAP 029 and 065 server-side validation, replay, stale and rollback (read fully); 021 denials; 008 table privilege loops; backend admin-audit test and code; public reader unsafe-value hiding (037, read lines); social-links component test (exists, shallow).

## Not examined
031, 032, 033 (media ledger, outside the area); 055 beyond audit lines; about page and footer tests beyond file listing; CSS; `src/frontend/components/ui/confirm-dialog` tests.

## Top five
TEST-001, TEST-002, TEST-006, TEST-004, TEST-007.
