# Area 2 security review: staff and roles (SEC-)

Code root: /private/tmp/the-gavel-uiux (580036a). Read-only static review. No execution.

Result: no privilege-escalation path found. Every membership and invitation write is an administrator-only security-definer RPC, direct table writes are revoked, and the last-administrator guard holds. Two real but bounded issues follow.

## Findings

SEC-001 | Medium | High | Confirmed
Title: Membership audit does not record which role was granted, so privilege changes cannot be reconstructed
Where: supabase/migrations/20261119020000_editor_role_review.sql:970 (manage_membership audit insert), :1063 and :1070 (invite_staff), supabase/migrations/20261116010000_staff_email_list.sql:198 (manage_invitation), :272 (claim_invitation); audit_events columns (20261021040000_content_history.sql:15-22)
Problem: audit_events has only actor, action, resource_id, correlation_id. `membership.role_changed`, `membership.approved`, `membership.invited`, `membership.invitation_changed` and `membership.claimed` carry no old or new role. The reader (20261117010000_membership_activity_subject.sql:23) returns only action, actor label and target email.
Path to failure: An administrator promotes someone to administrator, or lists an address as administrator, or a claim grants administrator from a listing. The activity page shows "Changed membership role" or "Added to the staff list" with no role. A reviewer cannot tell a promotion from a demotion, and a `claimed` event does not show the role or the inviter.
Checked and not mitigated by: current role is readable in list_staff, but history is lost after the next change; memberships keeps no role history; receipts in private.membership_write_receipts hold the result but have no reader and no retention policy.
Impact: weak accountability for the most sensitive action in the product. A rogue or compromised administrator account can mint administrators and the log cannot show it.
Fix: add a nullable `detail jsonb` (or `from_role`/`to_role`) to audit_events, written by these functions, and return it from list_membership_audit_events and show it on the audit page.
Test: pgTAP: after change_membership_role author->administrator, the audit row records from=author, to=administrator; after claim_invitation it records the granted role.
Verify: audit page shows "Author to Administrator".
Complexity: Medium   Regression risk: Low
Related: none

SEC-002 | Low | Medium | Probable (one link unverified: whether a live listing can coexist with a membership in normal use)
Title: claim_invitation reactivates a deactivated member from a stale listing, bypassing the deactivation, with the role from the listing
Where: supabase/migrations/20261116010000_staff_email_list.sql:251-257
Problem: `select * into mem from public.memberships where user_id=uid for update; if found then if not mem.active then update ... set active=true,role=inv.role,...`. It runs from src/backend/auth/access/access.ts:45-49 for every signed-in person whose membership is not active, and writes the audit action `membership.claimed` ("Signed in for the first time"), not an approval.
Path to failure: a live listing for an address plus an inactive membership for the same person. invite_staff skips addresses that already hold a membership (:111), so the UI cannot create this. It is reachable by calling `approve_membership` directly (an administrator, any auth user) for a person with a live listing, or if the person is deactivated while a listing for them is still live. The next sign-in then silently reactivates them, possibly as administrator.
Checked and not mitigated by: invite_staff skip, the eligibility check (the person is eligible), and the inactive-profile exception at :268, which only covers deactivated profiles.
Impact: an administrator's deactivation can be undone without an administrator acting, and the audit mislabels it.
Fix: in claim_invitation, when a membership exists and is inactive, mark the listing claimed and do not change the membership (reactivation stays an explicit administrator action); or have manage_membership('deactivate') and approve mark any live listing for that email removed.
Test: pgTAP: listing + inactive membership, call claim_invitation, assert membership stays inactive.
Verify: test passes; sign-in of a deactivated listed person stays on access-pending.
Complexity: Small   Regression risk: Low
Related: SEC-001

SEC-003 | Informational | Medium | Confirmed
Title: Display names allow invisible and bidirectional format characters
Where: supabase/migrations/20261116010000_staff_email_list.sql:11-14 and :72-75 (check `!~ '[[:cntrl:]]'`); src/shared/memberships/invitation-command/invitation-command.ts:6-10 (`\p{Cc}`)
Problem: only control characters (Cc) are rejected. Format characters such as right-to-left override and zero-width joiners pass, and the name becomes the profile and byline name at claim (:247).
Path to failure: an administrator (or pasted text) lists a name with a bidi override; the byline renders reordered.
Checked and not mitigated by: React escaping stops markup injection, not visual spoofing. Input is administrator-only.
Impact: cosmetic spoofing of bylines, low likelihood.
Fix: reject `\p{Cf}` (except ZWJ if needed) in both layers.
Test: unit and pgTAP: name containing U+202E is rejected.
Verify: tests pass.
Complexity: Small   Regression risk: Low

## Handoffs
- None serious outside lane.

## Decision challenges
- None.

## Examined with no findings (coverage, not a safety claim)
- Direct table access: memberships has insert/update/delete revoked from authenticated (20261106010100:206-209); select policy is self or active administrator. private.membership_invitations and membership_write_receipts revoke all from public, anon, authenticated, and no policy exposes them. audit_events: select only, administrator policy; no insert/update/delete grant, so events cannot be forged or removed through the Data API (only service role; the service key is used only in media-admin.ts).
- RPC authorization: approve_membership, change_membership_role, deactivate_membership, invite_staff, change_invitation_role, remove_invitation, list_staff, staff_summary, list_membership_audit_events all check `private.is_active_administrator()` (which includes eligible identity and an active profile) plus an active profile, all `search_path=''`, EXECUTE granted only to authenticated. Server actions add the same administrator check and strict zod schemas (extra keys rejected, ids and versions bounded).
- Escalation routes: only an administrator can change any role, and approving or promoting to administrator requires an eligible target (20261119020000:875-879); invitation roles are checked at claim by has_eligible_identity.
- Last-administrator guard (20261119020000:936-949): counts active administrators with an active profile and eligible identity; blocks demote or deactivate when the target is an eligible counted administrator and the count is 1. Ineligible targets cannot lower the count; self-demotion and self-deactivation go through the same guard. Races: global advisory lock 72300320261107 first, then FOR SHARE on every counted administrator's auth.users row in id order, then eligibility recheck; claim_invitation takes the same lock before its writes, so lock order is consistent. The membership-races suite exists (not run here).
- Receipts: keyed (actor_user_id, request_id); another actor cannot replay or read them; a changed payload gives request_conflict. A replay by a since-demoted actor returns only the stored result and mutates nothing (the replay check precedes the administrator check; harmless).
- Stale target: change and deactivate require expected version equal to edit_version, and active target; invitation operations check claimed, removed and version. Membership and invitation id spaces are separate uuids and the audit joins by id cannot cross-match.
- Information disclosure: list_staff, staff_summary and the audit reader are administrator-only; the search term is length-capped and LIKE-escaped; cursors are validated.
- Bulk invite input: 1-200 entries, strict keys, bc.edu regex, 255-char cap, duplicates rejected, name checks, request body limit 4 MB (next.config), applied in both zod and the database. No dynamic SQL.

## Not examined
- Runtime behavior (pgTAP, membership-races and e2e not run; reported as passing in the overview).
- private.article_authority editor read and write scope; claim flow and eligibility (area 1).
- Google `hd` claim question (DEFERRED SEC-002 of area 1).
- Retention or growth of private.membership_write_receipts (no cleanup found; low).

## Top five by priority
1. SEC-001 audit lacks granted role.
2. SEC-002 claim_invitation reactivates deactivated members.
3. SEC-003 format characters in names.
4. (hardening) add a retention policy for membership_write_receipts.
5. (hardening) pgTAP for a live listing with an existing membership.
