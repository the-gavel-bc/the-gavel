# Area 2 (staff and roles): business-logic review

Code root: /private/tmp/the-gavel-uiux (580036a). Read-only. Prefix LOGIC-. Not run: any test or database command.

Assumptions: intended behavior is taken from docs/product-requirements.md (Roles), docs/security-and-permissions.md, ADR 0003/0012, the 2026-11-16 staff-model plan and docs/api-contracts.md line 111. Latest SQL definitions: `private.manage_membership` in 20261119020000 (line 809), `invite_staff`/`list_staff`/`staff_summary` in 20261119020000, `claim_invitation` and `manage_invitation` in 20261116010000, audit reader in 20261117010000.

LOGIC-001 | Medium | High | Confirmed
Title: Last-administrator refusal is shown as "This changed elsewhere. Reload"
Where: src/frontend/features/memberships/components/admin-members/member-controls.tsx:20-29 (messages), :74-86 (self-demote confirm); supabase/migrations/20261119020000_editor_role_review.sql:937-946
Problem: When the target is the only eligible administrator, SQL returns the same code used for stale versions: `return '{"ok":false,"code":"conflict"}'`. The UI maps `conflict` to "This changed elsewhere. Reload to see its current state." and offers "Reload memberships". The self-demote and self-deactivate confirmations promise only "if another eligible administrator remains" but never say what happens when none does.
Path to failure: Sole administrator picks Editor (or Author) on their own row, confirms "Demote me", gets the stale-data message, reloads, sees nothing changed, and tries again. The same applies to deactivating the sole administrator.
Checked and not mitigated by: the UI does not pre-check the count. `staff_summary` already has the number but the page does not use it to disable or explain the control. The shared result schema has no distinct code (member-command.ts:35-42).
Impact: the safety rule works (data stays correct), but the administrator gets a wrong explanation. The same message also covers reactivating a member whose profile is inactive (SQL line ~873, `conflict`).
Fix: add a `last_administrator` code (SQL, shared schema, message map), or at minimum a message that names both causes. Optionally disable "Save role" and "Deactivate" on your own row when `summary.administrators <= 1`.
Test: member-controls.test.tsx: a `conflict` on a self row with a single administrator shows "last administrator" copy. pgTAP: the denial returns the new code.
Verify: sole-admin demotion in the browser shows the new message.
Complexity: Small   Regression risk: Low
Related: LOGIC-008

LOGIC-002 | Medium | High | Confirmed
Title: Membership activity records no role, and reactivation is logged as "Approved membership"
Where: supabase/migrations/20261119020000_editor_role_review.sql:955-965 and invite_staff audit inserts; src/app/(dashboard)/dashboard/admin/members/audit/page.tsx:8-16, :74-78
Problem: Audit rows hold only action, actor, resource and correlation id. The page renders "Changed membership role for jane@bc.edu by Sam", with no old or new role. Reactivation goes through `approve_membership` and is stored and shown as "Approved membership", the same label as the first approval. "Added to the staff list" does not show the role granted either.
Path to failure: An administrator asks who made someone an administrator, or whether a reactivation restored a different role than before. The log cannot answer. Nothing outside the log keeps the previous role (the membership row is overwritten, `edit_version` only increments).
Checked and not mitigated by: receipts (`private.membership_write_receipts`) hold the role in the result JSON, but they are not exposed to the audit reader and are not a documented history. PRD says "membership ... actions are auditable".
Impact: weak accountability for privilege grants, which is the most sensitive staff action. Reactivation is indistinguishable from approval.
Fix: add a bounded `metadata` (from/to role, `reactivated` flag) or separate actions (`membership.reactivated`), and show them. The audit action check constraint needs the new names.
Test: pgTAP 024: role change audit row exposes from/to; reactivation row has its own label.
Verify: audit page shows "Administrator to Editor".
Complexity: Medium   Regression risk: Low (additive column)
Related: LOGIC-004

LOGIC-003 | Low | High | Confirmed
Title: Bulk add result hides unchanged listings; "Added 0" is a silent no-op
Where: supabase/migrations/20261119020000_editor_role_review.sql:1055-1075; add-people-form.tsx:117-124
Problem: For an address already listed with the same role (and same or no name) the loop neither increments `added` nor `updated` and does not append to `skipped`. The UI prints "Added 0." with no explanation. Re-pasting a list therefore looks like a failure. A listing that exists with a different role is overwritten ("updated N") without naming who.
Path to failure: Administrator pastes 40 addresses, 30 already listed: result "Added 10." The other 30 are unaccounted for. A member who is already active or inactive is reported as "Already members (edit them in the list)", which is wrong advice for a deactivated member (needs Reactivate; this is the deferred LOGIC-004 in DEFERRED.md, not re-reported).
Checked and not mitigated by: client dedup in `parseInviteText` only removes duplicates inside the paste.
Impact: administrators cannot verify a bulk operation from its result.
Fix: return `unchanged` (count or list) and `updated` addresses; message "N already listed with this role".
Test: invite_staff pgTAP: repeat with a new request id returns unchanged = count. Form test: "Added 0" case shows the unchanged text.
Verify: repeat a paste in the browser.
Complexity: Small   Regression risk: Low (result gains keys; resultSchema is strictObject, so update both sides together)
Related: none

LOGIC-004 | Low | Medium | Confirmed
Title: Administrator grants need no confirmation, singly or in bulk
Where: add-people-form.tsx:84-98 (role select, submit); member-controls.tsx:70-98 (`save` confirms only self-demotion)
Problem: Submitting 200 addresses as "Administrator", or changing one row to Administrator, takes one click. Only demotion of yourself and deactivation/removal ask for confirmation. A wrong select value in a bulk paste creates up to 200 future administrators who gain access at first sign-in.
Path to failure: Role select left on Administrator from a previous use; list pasted; submit.
Checked and not mitigated by: server accepts any role per entry (SQL line ~1003). The form's role select resets only on remount. The result text does not mention the role. Administrators can be removed again but each already-signed-in one has had dashboard admin rights meanwhile. Audit shows no role (LOGIC-002).
Impact: privilege escalation by mistake, bounded by the trusted-administrator model.
Fix: use the in-page confirm dialog when role is Administrator ("Add N people as Administrators?"); include the role in the success text.
Test: add-people-form.test.tsx: administrator role requires confirmation; author does not.
Verify: manual.
Complexity: Small   Regression risk: Low
Related: LOGIC-002

LOGIC-005 | Low | High | Confirmed
Title: Pasted "Name <email>" or reversed formats are rejected with a misleading message; names are dropped silently
Where: src/shared/memberships/invitation-command/invitation-command.ts:116-146 (`parseInviteText`)
Problem: Lines are split on newline and `;`, then on commas. "Jane Doe <jane@bc.edu>" (a normal Outlook paste) gives address "Jane Doe <jane@bc.edu>", fails the email schema and refuses the whole batch with "Only Boston College addresses (name@bc.edu) can be added." "Doe, Jane, jane@bc.edu" gives two names and one address, so the name is dropped without notice. A name over 120 characters or with a control character becomes `null` without notice (line ~140).
Path to failure: Paste an Outlook address-book export of 100 people. One refused batch, error names the first three entries but not the cause.
Checked and not mitigated by: SQL enforces the same limits but only on what the client sends. The invalid list is capped at three.
Impact: friction and wrong display names on first sign-in (fallback is the Google name, so low harm).
Fix: accept `<addr>` angle form; say "could not read: ..." for malformed lines; surface dropped names.
Test: parseInviteText unit tests for angle form, two-name lines, over-long names.
Verify: unit tests.
Complexity: Small   Regression risk: Low
Related: none

LOGIC-006 | Low | High | Confirmed
Title: Any unexpected query parameter makes the Memberships and Activity pages fail
Where: src/backend/memberships/member-directory/member-directory.ts:51-57 (`pageSchema` is `z.strictObject`); src/backend/memberships/member-audit/member-audit.ts:25-29; page.tsx files pass the whole `searchParams`
Problem: `listMembers(input)` and `listMemberAudit(input)` receive the raw query object. A parameter such as `?utm_source=x`, a duplicated `q` (array), or `?state=bogus` throws "Invalid membership list request" and the page shows "Unable to load memberships. Check the filter or try again." (page.tsx:34-46). The page body itself already tolerates a bad `state` (`safeParse`), which shows the two layers disagree.
Path to failure: A link pasted with tracking parameters, or a manual edit of the URL.
Checked and not mitigated by: the page offers a Reset link, so recovery is possible.
Impact: cosmetic; no data risk.
Fix: pick the known keys before parsing (`state`, `role`, `q`, `cursor`; `user`, `cursor`).
Test: listMembers with an extra key still resolves.
Verify: unit test.
Complexity: Small   Regression risk: Low
Related: none

LOGIC-007 | Low | Medium | Confirmed
Title: Per-person activity omits events from earlier listings of the same address
Where: supabase/migrations/20261117010000_membership_activity_subject.sql:34-36
Problem: The subject filter matches `e.resource_id = p_subject`, or a listing whose `id = p_subject` or `claimed_user_id = p_subject`. A removed listing is never claimed. If an address is listed (L1), removed, listed again (L2) and then claimed, the person's link carries the user id and matches only L2. L1's "Added" and "Removed" events do not appear.
Checked and not mitigated by: the unfiltered activity page still shows them.
Impact: incomplete per-person history; plan acceptance T2 says events from before sign-in appear.
Fix: also match listings with the same email as the member (`lower(i.email) = (select lower(email) from auth.users where id = p_subject)`).
Test: pgTAP 024/062: list, remove, re-list, claim, then filter by user id returns four events.
Verify: that pgTAP test.
Complexity: Small   Regression risk: Low
Related: none

LOGIC-008 | Low | Medium | Probable
Title: The sole-administrator guard has no test for demotion to Editor, nor invite or claim as Editor
Where: supabase/tests/022_membership_operations.test.sql:70, 055_identity_eligibility_consistency.test.sql:20, 062_staff_email_list.test.sql (none mention 'editor'); guard at 20261119020000_editor_role_review.sql:937
Problem: The guard was changed from `p_role='author'` (20261111110000) to `p_role<>'administrator'` in the editor migration. The existing tests only demote to author. I did not run anything; the code reads correct, so this is regression coverage only. (Probable: I did not read all of 067 line by line; a keyword search of it for last/demot found nothing.)
Impact: a future rewrite could let the sole administrator be demoted to Editor, leaving no one able to manage staff.
Fix and test: add a pgTAP case "sole administrator cannot demote self to editor" and "invite_staff with editor then claim yields an editor membership".
Complexity: Small   Regression risk: Low
Related: LOGIC-001

LOGIC-009 | Informational | High | Confirmed
Title: Documentation drift against the SQL
Where: docs/api-contracts.md:111 (`staff_summary` lists administrators, authors, invited, inactive; the SQL and UI also return `editors`; `list_membership_audit_events(p_limit,p_before_at,p_before_id)` lacks `p_subject`; the role set in `invite_staff` is described by the plan as "Author or Administrator"); docs/product-requirements.md:103 ("Manage contributors" for administrators, but the contributors page and its RPCs were removed by slice 3)
Fix: update those lines; keep each rule in one place.

LOGIC-010 | Informational | High | Confirmed
Title: After an uncertain result, forms and rows lock until reload
Where: add-people-form.tsx:36-37, 80-98; member-controls.tsx:66-67 (`blocked = pending || done || Boolean(retry)`)
Problem: After `unavailable`, textarea, role select and submit are disabled; only "Retry original request" is offered. The request id is kept so a retry replays correctly (good), but the administrator cannot discard the draft or edit it without a page reload. A permanent server failure leaves "Retry" looping.
Fix: add "Discard and start over" that clears `retry`.

## Lifecycle trace (for the caller)

Transitions, derived from `manage_membership`, `claim_invitation`, `manage_invitation`:
- listed (no row) -> claimed (sign-in) = active membership. `invite_staff` skips any address that already has a membership row, so a deactivated person cannot be re-listed; the only path back is Reactivate (`approve_membership`, needs a matching version, eligible Google identity and an active profile).
- active -> active (role change; no-op if same role, version unchanged); active -> inactive (deactivate; guard for the last eligible administrator). inactive -> change role or deactivate: `conflict`. There is no "remove member"; removal exists only for unclaimed listings. Claimed or removed listings cannot be changed (`conflict`).
- Role changes do not touch content. `private.article_authority` reads the live role and active flag each time (20261120030000_editor_read_scope.sql:5-30). Effects that follow: a demoted editor can no longer archive what they published (`published_by_profile_id` is kept, so re-promotion restores that right); a demoted or deactivated author's drafts in review stay in review and are editable by editors and administrators; a returned draft owned by a deactivated author can then be edited only by administrators; their published articles, credits and public profile stay (profile is not deactivated with the membership; only the profile photo requires active membership, per ADR 0012). This is consistent with the docs; there is no reassignment tool in the staff UI (Informational).
- Self-service: you can demote or deactivate yourself when another eligible administrator exists; the confirmation copy is accurate for that case, wrong for the sole-administrator case (LOGIC-001). Afterwards the page refresh sends you to "Administrator access required" or Access not approved.

## Handoffs
- src/backend/auth/access/access.ts:49-52: any `claim_invitation` error (for example the raised "Inactive profile." exception, 20261116010000:268) returns `pending` with no log. Area 1 lane.
- list_staff/staff_summary run `has_eligible_identity_for` per member row; for several hundred staff that is a per-row Auth read. Performance lane (not measured).

## Decision challenges
None.

## Examined with no findings
- Search, role and state filters, cursor pagination (SQL line ~1120-1150, member-directory.ts, admin-member-list.tsx pill hrefs): pill counts match their filters (All = all five counts; role pills = active only with state=active; invited and inactive match). Search keeps filters and cursor. Counts do not narrow with the search text (acceptable). Counts include ineligible active members, who are flagged on the row.
- Email handling: lowercase and trim in TS and SQL, same pattern, case-insensitive duplicate and member checks, 200-entry cap on both layers, duplicates inside a request rejected in SQL and de-duplicated by the client.
- Retry and concurrency: advisory lock 72300320261107, receipts with fingerprint, `request_conflict` on a reused id, version checks on all single-row operations.
- Reactivation: the role select stays live on inactive rows and Reactivate applies the chosen role (works; no visual cue).

## Not examined
Playwright and pgTAP execution; docs/security-and-permissions.md beyond the matrix lines; test files line by line (only keyword searches); the confirm-dialog component; e2e for members (no admin-members spec in this checkout's e2e folder).

## Top five by priority
1. LOGIC-001 sole-administrator message
2. LOGIC-002 audit role detail and reactivation label
3. LOGIC-003 bulk result accounting
4. LOGIC-004 confirmation for administrator grants
5. LOGIC-008 test for editor demotion guard (with LOGIC-007)
