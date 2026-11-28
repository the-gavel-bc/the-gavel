# Area 2 testing review (staff and roles)

Code root: /private/tmp/the-gavel-uiux. Read-only. About 30 files read. No suites run.

TEST-001 | High | High | Confirmed
Title: Editor role is never exercised in any membership or invitation write path
Where: supabase/tests/022_membership_operations.test.sql, 062_staff_email_list.test.sql; supabase/migrations/20261119020000_editor_role_review.sql:1002,1098 (invite_staff and change_membership_role accept 'editor'); src/backend/memberships/*/*.test.ts and frontend and shared tests (grep for "editor": 0 hits except one frontend pill label and one backend refusal)
Problem: 022 and 062 contain zero "editor" cases. 067 only checks that staff_summary().editors equals a count query (comparing the function to its own source query, not a seeded fixture).
Path to failure: A regression in the role check, the last-administrator count, or claim_invitation for 'editor' would pass every suite.
Checked and not mitigated by: 067 covers article authority only; 068 is media. member-command.test.ts never parses role "editor".
Impact: The newest role, with publish authority, has no test for who may grant it, how it is claimed, or whether demoting to or from it is guarded.
Fix: Add tests (see Test).
Test: pgTAP 062: invite_staff with role editor returns ok and added=1; claim_invitation yields memberships.role='editor'; change_invitation_role to editor then back; list_staff(51,null,'editor') returns that row. pgTAP 022: change_membership_role author to editor gives version 2 and one membership.role_changed audit; sole administrator demoted to editor returns conflict; administrator demoting the only other administrator to editor is allowed only while one eligible administrator remains. Vitest: member-command and invitation-command parsers accept editor and reject "owner"; member-directory test with role=editor filter. Playwright: an editor session visiting /dashboard/admin/members sees "Administrator access required."
Verify: pnpm test:db plus pnpm test.
Complexity: Small   Regression risk: Low

TEST-002 | High | High | Confirmed
Title: No pgTAP denial tests for non-administrators on change_membership_role, deactivate_membership, change_invitation_role, remove_invitation, claim edge cases
Where: supabase/tests/022:25-34 (approve only), 062:34-42 (invite_staff, list_staff, staff_summary only)
Problem: Role denials exist for approve_membership and invite_staff only. The other four write RPCs are never called by author, editor, pending or deactivated users; 022 only covers "former administrator cannot deactivate" and no inactive or ineligible-provider actor for the others.
Path to failure: A dropped is_active_administrator() guard in one RPC passes the suite. AGENTS.md requires role and ownership denial tests for every write path.
Checked and not mitigated by: Vitest tests mock getCurrentAccess and the RPC, so they cannot prove the database guard. Function privileges are only tested for anon, on two functions (062:30-33, 022:20); anon EXECUTE is not checked for change_membership_role, deactivate_membership, change_invitation_role, remove_invitation, list_staff, staff_summary.
Impact: Privilege escalation via a missing guard would go unnoticed.
Fix: Add a table-driven denial block.
Test: pgTAP: for each of author, editor, deactivated administrator, administrator with non-Google provider, call each of the five write RPCs against a valid target and assert code='forbidden' and that memberships/invitations rows and audit_events count are unchanged. Assert not has_function_privilege('anon', ...) for each public membership RPC.
Verify: pnpm test:db.
Complexity: Small   Regression risk: Low

TEST-003 | High | High | Confirmed
Title: Last-administrator guard missing cases: invited administrators, deactivated administrators, demotion by deactivation vs role change, listing-claimed admins
Where: supabase/tests/022:48-52,84-96; scripts/draft-concurrency/membership-races/membership-races.test.ts:74-130; identity-eligibility.test.ts:50
Problem: Covered: sole-admin self-demote and self-deactivate; self-demote succeeds once a second admin exists; two admins demoting each other (race). Not covered: (a) a listed (not yet claimed) administrator must not count toward the guard, so sole admin still conflicts when an invited admin exists; (b) a deactivated administrator must not count; (c) administrator deactivating another administrator when that leaves only an ineligible one; (d) two administrators deactivating each other concurrently (only role-change race exists); (e) a claimed invited admin then counting.
Path to failure: If the guard query began counting private.membership_invitations or inactive rows, the sole administrator could lock the site out and nothing fails.
Checked and not mitigated by: 062 role-filter test counts administrators in the listing, not the guard.
Impact: Lock-out of all admin functions.
Fix: Add cases.
Test: pgTAP 022: with one active admin plus one invited administrator listing, deactivate_membership(self) returns conflict; with one active admin plus one inactive administrator, change_membership_role(self,'author') returns conflict. Concurrency: two administrators call deactivate_membership on each other with version 1; exactly one ok, one non-ok, and one active administrator remains.
Verify: pnpm test:db; pnpm test:draft-concurrency.
Complexity: Small   Regression risk: Low

TEST-004 | Medium | High | Confirmed
Title: No concurrency tests for invitations (invite, change, remove, claim)
Where: scripts/draft-concurrency/membership-races/membership-races.test.ts (two tests, membership only); grep for invite/claim in scripts/draft-concurrency: no hits
Problem: Only approve_membership and deactivate_membership are raced. invite_staff duplicate email (partial unique index membership_invitations_live_email_idx), claim_invitation versus remove_invitation, change_invitation_role versus claim, and replay of invite_staff under lock are untested under concurrency. Also approve_membership is no longer reachable from the UI (retired directory) yet carries the race coverage, while the live invitation path carries none.
Path to failure: Two sessions invite the same address, or claim races a removal: could produce a unique violation surfaced as an unhandled error, or a membership created from a removed listing.
Checked and not mitigated by: pgTAP is single-session.
Impact: Unverified retry and conflict behavior on the main onboarding path.
Fix: Add a race file for invitations.
Test: concurrency: (1) two sessions invite_staff the same email with different request ids; assert one added=1, the other updated or skipped, never an exception, and exactly one live row. (2) remove_invitation(version 1) held open while claim_invitation runs; after commit assert either a membership exists and listing claimed, or listing removed and claim returned false, never both. (3) same request id from two sessions: second returns replayed=true and audit count is 1.
Verify: pnpm test:draft-concurrency.
Complexity: Medium   Regression risk: Low

TEST-005 | Medium | High | Confirmed
Title: Shared invitation command parser has no test
Where: src/shared/memberships/invitation-command/invitation-command.ts (157 lines, no sibling .test.ts; member-command has one)
Problem: The parser for invite, changeRole and remove, plus parseInviteText (also used by the form), is the trust boundary between form and RPC and is untested directly. add-people-form.test.tsx tests parseInviteText only for lines, commas and duplicates.
Path to failure: Loosening the schema (extra fields, role, email length, entry count cap, request id format) passes tests.
Impact: Forged or oversized commands reach the RPC.
Fix: Add parser unit test.
Test: Vitest invitation-command.test.ts: rejects extra key (actorUserId), non-uuid requestId, role "owner", empty entries, over-limit entries, non-bc.edu email, negative expectedVersion; accepts editor; asserts the result parser rejects mismatched success shapes like member-command.test.ts:38 does.
Verify: pnpm test.
Complexity: Small   Regression risk: Low

TEST-006 | Medium | High | Confirmed
Title: Backend invitation action tests only the invite kind; no error, uncertain-result or routing cases
Where: src/backend/memberships/invitation-command/invitation-actions.test.ts:43-47
Problem: One success assertion (rpc called with "invite_staff") and the refusal table. changeRole to change_invitation_role and remove to remove_invitation routing, forged-command invalid_input, malformed or transport-failure uncertain result, and revalidatePath on success are not tested, unlike member-actions.test.ts:78-127. Also inactive administrator and "administrator but access status inactive" are not in the refusal table. These tests mock getCurrentAccess, so the real guard is only the database (see TEST-002).
Impact: Wrong RPC mapping or leaked database error text goes unnoticed.
Fix: Mirror member-actions tests.
Test: Vitest: changeRole command calls change_invitation_role with p_invitation_id, p_expected_version, p_request_id, p_role; remove calls remove_invitation; rpc error returns {ok:false,code:"uncertain"} with no raw message; command with extra field returns invalid_input with rpc not called; access {status:"inactive"} refused.
Verify: pnpm test.
Complexity: Small   Regression risk: Low

TEST-007 | Medium | Medium | Probable
Title: Audit event creation not asserted for every operation
Where: supabase/tests/022:67-70,127-130; 062:119-125; 024
Problem: Audit is asserted for approve (count 1), deactivate (count 1), and a lump of invite, invitation_changed, invitation_removed, claimed (count 5 net). Not asserted: change_membership_role audit (action, version, old and new role in metadata), reactivation, per-action content for invitation events (actor, target email), and that failed or replayed or denied calls write none (denied approval checks only the membership row, 022:35). Race test counts events for approve/deactivate only.
Path to failure: Role change silently stops logging; lump count could be offset by a different extra event.
Checked and not mitigated by: 024 inserts a hand-built audit row to test the reader, not rows produced by operations. e2e admin-audit seeds events by fixture.
Impact: Gaps in the staff audit trail.
Fix: Per-action assertions.
Test: pgTAP: after change_membership_role, exactly one audit_events row with action='membership.role_changed' and actor=admin; after stale or forbidden call, count unchanged; after replay, count unchanged.
Verify: pnpm test:db.
Complexity: Small   Regression risk: Low

TEST-008 | Medium | Medium | Confirmed
Title: Directory search, filter, pagination and count correctness thinly tested and partly self-referential
Where: supabase/tests/062:63-81; src/backend/memberships/member-directory/member-directory.test.ts:42-96
Problem: pgTAP list_staff tests use at most 2 rows with page size 51; no test of cursor continuation across pages (only partial-cursor rejection), ties on identical sort key, role+state+search combination, inactive state, search by display name versus email, escaped underscore and backslash (only '100%'), or staff_summary counts of active/inactive/authors/administrators with seeded data (only invited=2). Vitest directory test mocks the RPC so cursor and count logic is the mock's. 067:102 compares staff_summary().editors to its own source query.
Impact: Pagination skips or duplicates people; summary pills disagree with list.
Fix: Seed more rows.
Test: pgTAP: seed 5 staff, list_staff(2) three pages via returned cursor, concatenated ids equal the unpaged list with no duplicates; staff_summary counts equal literal expected numbers for a known seed; search 'a_b' matches only literal underscore.
Verify: pnpm test:db.
Complexity: Medium   Regression risk: Low

TEST-009 | Medium | Medium | Confirmed
Title: Stale-version, replay and request-conflict cases incomplete
Where: supabase/tests/022:88-96,106-114; 062:56-62,82-90
Problem: Present: stale role change (conflict), replay and request_conflict for approve and invite_staff, replay of change_membership_role/deactivate by the actor. Missing: request_conflict for change_membership_role, deactivate_membership, change_invitation_role, remove_invitation; stale remove_invitation; change_invitation_role or remove on a claimed or removed listing (should be conflict or not_found); stale version after reactivation; replay across actors (another admin reusing the request id).
Impact: Receipt fingerprint regressions on four of six write paths unnoticed.
Fix: Add cases.
Test: pgTAP: reuse request id with different role on change_membership_role returns request_conflict; remove_invitation with version 1 after a role change returns conflict; remove on already-removed listing returns the documented code; second administrator replaying first administrator's request id does not return replayed=true.
Verify: pnpm test:db.
Complexity: Small   Regression risk: Low

TEST-010 | Medium | Medium | Confirmed
Title: Bulk invite edge cases limited
Where: supabase/tests/062:44-68; add-people-form.test.tsx:16-90
Problem: Covered: non-bc, unknown role, in-request duplicate, empty, skip existing member, replay. Missing: maximum batch size boundary (and one over), mixed case plus whitespace normalisation of stored email, re-listing an address that has a live listing (updated path, only counter checked as 0), re-listing a removed listing, re-listing a deactivated member (reactivation by claim), bc.edu look-alikes (a@bc.edu.evil.com, a@sub.bc.edu, "a@bc.edu " with trailing characters), long display names, and invited display-name override versus Google name. Form tests pass through a mocked action.
Impact: Boundary validation regressions.
Fix: Add cases.
Test: pgTAP: invite 'a@bc.edu.evil.com' returns invalid_input; N+1 entries returns invalid_input and N succeeds; re-invite live address with new role returns updated=1 and version increments; Vitest: parseInviteText with CRLF, tabs, uppercase.
Verify: pnpm test:db; pnpm test.
Complexity: Small   Regression risk: Low

TEST-011 | Medium | Medium | Confirmed
Title: UI tests do not cover stale conflict for change-role, listed-person conflicts, error display, or editor controls
Where: member-controls.test.tsx:45-144; admin-member-list.test.tsx:33-100; e2e/drafts/admin-members.spec.ts
Problem: Covered: retry with same id after uncertain result (role change), confirm before remove, self-deactivate warning and reload after conflict, reactivate. Missing: conflict result on role change (message plus reload), forbidden result display, retry-after-uncertain for deactivate and remove, dialog cancel leaves state untouched (confirm cancel path), editor in role select options and role badge, disabled state while pending (double click sends one request). The e2e covers only the happy path and an author denial; no editor denial, no inactive-administrator denial on the members page (audit spec has it), no stale conflict from two browser contexts, no remove-listing flow, no filter by Editors pill.
Impact: Error branches of a destructive admin UI are unverified.
Fix: Add component tests plus one e2e.
Test: Vitest: mock action returns {ok:false,code:"conflict"}; assert status text and router.refresh called; click Cancel in confirm and assert action not called; double click change role, assert action called once. Playwright: editor session sees "Administrator access required."; two contexts change same member, second sees conflict message.
Verify: pnpm test; pnpm test:e2e for members spec.
Complexity: Medium   Regression risk: Low

TEST-012 | Low | Medium | Confirmed
Title: Tests that mock away the check they claim to prove
Where: invitation-actions.test.ts:25-42; member-actions.test.ts:55-76; member-directory.test.ts:73; member-audit.test.ts:66
Problem: Names like "refuses author before calling the database" are valid for the app-layer short-circuit, but the Supabase client and getCurrentAccess are fully mocked, so these prove only the pre-filter. The same refusals are not backed by pgTAP for the other RPCs (TEST-002). "Rejects authors before querying" for the directory and audit readers has database counterparts only for list_staff (062:37) and the audit reader (024:20).
Impact: False confidence if the app layer is later relaxed.
Fix: Close TEST-002; no change to the mocks needed.
Test: see TEST-002.
Verify: n/a.
Complexity: Small   Regression risk: Low

TEST-013 | Low | Medium | Confirmed
Title: pgTAP 022/024/062 depend on seeded fixtures and rely on rollback; 022 and 062 fail on a non-empty database
Where: supabase/tests/022:4-13 (updates seeded users 1,2,4), 062:6-17, 024:3-6; overview reports 027/056/057/058 failing on leftover data
Problem: These files mutate seeded auth users and assume exactly one active administrator (user 4) for the "sole administrator" assertions (022:48-52). If a leftover or seeded second eligible administrator exists, the sole-admin conflict cases would not behave as asserted; the concurrency suite also restores administrators ("restores existing administrators", identity-eligibility.test.ts:134), indicating shared state. 062 asserts exact counts (list_staff invited = 2) that break with leftover listings (audit count is delta-based, good).
Needs runtime check: run pnpm test:db after pnpm test:draft-concurrency without db reset and confirm 022/062 still pass.
Impact: Order and data dependent false failures or passes.
Fix: Have 022 assert as precondition that exactly one eligible administrator exists, or isolate by deactivating others in-transaction.
Test: pgTAP precondition: select is((select count(*) from memberships where active and role='administrator'),1).
Verify: command above.
Complexity: Small   Regression risk: Low

## Handoffs
- None beyond area scope.

## Decision challenges
- None.

## Examined with no findings
- supabase/tests/022 membership operations: confirmed good coverage of approve denials (author, ineligible, inactive, unconfirmed), self-demotion guard, replay, request_conflict, receipt behavior for former admins.
- identity-eligibility concurrency suite: covers lock rechecks well (area 1 territory).
- 024 audit read: denial, safe label, bounded page, partial cursor covered.
- Playwright audit spec: author and inactive administrator denial present.

## Not examined
- Playwright config and CI wiring for e2e membership specs; src/proxy and page-level guards in src/app/(dashboard)/dashboard/admin/members; CI script parity beyond ci.yml lines 69 and 74 (pgTAP and draft-concurrency run).

## Top five by priority
1. TEST-002 denial matrix for all membership/invitation write RPCs.
2. TEST-001 editor role through invite, claim, role change, guard.
3. TEST-003 last-administrator guard variants plus mutual-deactivation race.
4. TEST-004 invitation concurrency (same email, claim vs remove).
5. TEST-007 / TEST-009 audit per action and request_conflict/stale on every write RPC.
