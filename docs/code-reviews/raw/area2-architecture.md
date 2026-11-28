# Area 2 architecture review: staff and roles (membership subsystem)

Code root: /private/tmp/the-gavel-uiux (580036a). Reviewer: architecture-reviewer. Read-only. About 30 files read.
Latest definitions confirmed: `private.manage_membership` and `public.invite_staff`, `list_staff`, `staff_summary` in `20261119020000_editor_role_review.sql`; `manage_invitation`, `claim_invitation` and `list_membership_audit_events` (4-arg) in `20261116010000` and `20261117010000`. `approve_membership`, `change_membership_role` and `deactivate_membership` are thin wrappers over `manage_membership` (`20261106010100`) and need no role list.

## Findings

ARCH-001 | Medium | High | Confirmed
Title: The role set is hand-copied in about 20 places with no single source; a fourth role is not safe to add
Where:
- SQL: `20261119020000_editor_role_review.sql:1002` (`invite_staff` literal list), `:1098` (`list_staff` literal list), `:1192-1206` (`staff_summary` one column per role); `20261120030000_editor_read_scope.sql:14-28` (per-mode role checks in `article_authority`); the enum in `20261017000000:1` and `20261119010000`.
- zod: `shared/memberships/member-command/member-command.ts:6`, `shared/memberships/invitation-command/invitation-command.ts:5`, `backend/memberships/member-directory/member-directory.ts:16` (also the `rowSchema` at `:56` and the `staffSummary` schema at `:152-160`).
- TS unions: `member-command.ts:49`, `member-directory.ts:24`, `backend/auth/access/access.ts:11`, `shared/articles/article-permissions/article-permissions.ts:1`, `member-controls.tsx:12`, `add-people-form.tsx:18,90`.
- UI: `<option>` lists at `member-controls.tsx:186-188` and `add-people-form.tsx:~95-97`; `roleLabels` at `admin-member-list.tsx:17-21`; filter pills at `admin-member-list.tsx:56-98`; CSS `[data-role="administrator"]` at `admin-members.module.css:194`.
Problem: Every copy is an independent literal. None derives from `Database["public"]["Enums"]["app_role"]` (the generated union at `database.types.ts:1226` is unused outside the generated file). The compiler cannot flag a copy that misses a new role.
Path to failure: `20261116010000` shipped `invite_staff` and `list_staff` with `('author','administrator')`. They rejected `editor` until `20261119020000` redefined them. A fourth role would repeat this in two ways:
- Missed SQL lists return `invalid_input` or raise 22023.
- A missed `memberRoleSchema` or `rowSchema` makes `z.array(rowSchema).parse` throw. `listMembers` then fails and the whole Members page shows "Unable to load memberships" for everyone.
Checked and not mitigated by: the enum cast protects `manage_membership`, `manage_invitation` and `claim_invitation` only. They never enumerate roles. No test iterates `enum_range(null::public.app_role)` (see ARCH-003).
Impact: a failed rollout of any future role, and an admin page outage if the schema is deployed before the SQL. Today every list is correct (verified).
Fix:
- SQL: replace literals with `= any (pg_catalog.enum_range(null::public.app_role)::text[])`. Either keep `staff_summary` per-role columns or return `(role, count)` rows.
- TS: export one `STAFF_ROLES = ["author","editor","administrator"] as const` plus `type StaffRole` from `shared/memberships`. Derive the three zod enums, all unions, `roleLabels` and the `<option>` lists from it. Type `roleLabels` as `Record<StaffRole,string>` so a missing role fails the typecheck.
Test: a pgTAP assertion that `invite_staff` and `list_staff` accept every `enum_range(null::public.app_role)` value. A Vitest case that iterates `STAFF_ROLES` through `parseMemberCommand`, `parseInvitationCommand` and `rowSchema`.
Verify: `pnpm typecheck`; add a temporary enum value in a scratch database and confirm the tests fail before the fix and pass after.
Complexity: Medium   Regression risk: Low
Related: ARCH-003

ARCH-002 | Medium | High | Confirmed
Title: Membership audit events do not record the role granted, so privilege changes cannot be reconstructed
Where: `20261119020000_editor_role_review.sql:970-971` (`manage_membership` audit insert), `:1063-1071` (`invite_staff`), `20261116010000_staff_email_list.sql:272-273` (`claim_invitation`). `audit_events` (`20261021040000:15-27`) has only id, actor, action, resource_type, resource_id, created_at and correlation_id. `member-audit.ts:26-33` surfaces only the action.
Problem: `membership.role_changed`, `membership.invited`, `membership.invitation_changed` and `membership.claimed` carry no old or new role. The one place that gates the most sensitive escalation (anyone to administrator) cannot answer "who made this person an administrator, and when" except by joining the receipts table, which holds the actor's result JSON. `claimed` records `actor = uid` and the grant path, not the role. The receipt cannot be joined for the claim event, because `claim_invitation` writes no receipt.
Path to failure: an administrator promotes Editor to Administrator, then demotes. The audit page shows two identical "role changed" rows. A claim that activates an administrator listing shows only "claimed".
Checked and not mitigated by: receipts hold `result.role` for administrator-initiated operations only. They are keyed by actor and request, with no index on target. `correlation_id` is the request id and cannot recover the role for claims.
Impact: weak accountability for the highest-privilege change in the system.
Fix: add a nullable `detail jsonb` to `audit_events` (object type check plus a size cap). Write `{"from":..., "to":...}` in these four paths. Return the detail in `list_membership_audit_events` and render it on the audit page. This is additive; old rows stay null.
Test: pgTAP: after `change_membership_role` author to editor, the audit row's detail is `{"from":"author","to":"editor"}`; after `claim_invitation`, detail carries the role.
Verify: run the pgTAP suite and check the audit page in e2e (`admin-audit.spec.ts`).
Complexity: Medium   Regression risk: Low
Related: ARCH-007

ARCH-003 | Low | High | Confirmed
Title: No test pins `editor` through the membership functions
Where: `supabase/tests/067_editor_role_review.test.sql` (only `staff_summary` editors at `:102`); `062_staff_email_list.test.sql`; `member-directory.test.ts`; `member-command.test.ts`.
Problem: There is no test for `invite_staff` with role `editor`, `list_staff(p_role=>'editor')`, `change_membership_role` to or from `editor`, `change_invitation_role` to `editor`, or `claim_invitation` of an editor listing. The `member-directory` and `member-command` unit tests contain no occurrence of "editor". The `1116` to `1119` lists drifted once with no test catching it.
Impact: the next role-list drift ships silently.
Fix and test: add the pgTAP cases above. Add a role-matrix unit test (see ARCH-001).
Complexity: Small   Regression risk: Low
Related: ARCH-001

ARCH-004 | Low | High | Confirmed
Title: `invite_staff` validation lets an entry with a missing `role` through to a NOT NULL error
Where: `20261119020000_editor_role_review.sql:998-1006` (also the same pattern in the earlier definition at `20261116010000:62-64`).
Problem: The check is `... or (entry ->> 'role') not in ('author','editor','administrator') or ...`. For a missing key, `NULL not in (...)` is NULL and the whole OR chain evaluates to NULL, so `if` does not fire. Then `wanted_role := (entry ->> 'role')::public.app_role` is NULL.
Path to failure: a direct PostgREST call by an administrator (the server action's zod schema requires `role`, so the UI cannot do this).
- A new address hits a NOT NULL violation (23502), the whole call rolls back, and the caller gets a raw error instead of `invalid_input`.
- An address that already has a live listing is silently ignored (`inv.role <> NULL` is NULL), so the entry returns success without effect.
Checked and not mitigated by: zod on the server action (bypassed by direct RPC); the NOT NULL column catches only the insert case.
Impact: administrator-only, bounded. A contract deviation.
Fix: `or (entry ->> 'role') is null or (entry ->> 'role') not in (...)`, or `coalesce(entry ->> 'role','') <> all(...)`.
Test: pgTAP: `invite_staff` with an entry lacking `role` returns `{"ok":false,"code":"invalid_input"}`.
Complexity: Small   Regression risk: Low

ARCH-005 | Low | High | Confirmed
Title: docs/data-model.md and docs/api-contracts.md describe the pre-editor, pre-invitation model
Where:
- `docs/data-model.md:3` ("editor/publishing remain planned"); `:47` (role "`author` or `administrator`"); `:48` ("Default false until approved"); `:54` (receipts: operations listed only as approve, change role, deactivate); `:56` (invitations described, but no table schema for `private.membership_invitations` and no editor mention).
- `docs/api-contracts.md:111`: `staff_summary()` "counts for administrators, authors, invited and inactive" (the implementation also returns `editors`); `list_membership_audit_events(p_limit,p_before_at,p_before_id)` (the implementation has `p_subject`, `20261117010000`).
- `docs/api-contracts.md:111` also says `list_staff` role filter and `invite_staff` accept roles without naming them.
Problem: a reader following the docs would implement a 2-role model, and would miss the per-person activity filter. AGENTS.md requires docs to be updated with code.
Fix: update those lines and add the invitations table to data-model. Keep the role list authoritative in one doc section and link to it.
Test and Verify: doc review only.
Complexity: Small   Regression risk: Low

ARCH-006 | Low | Medium | Probable (scale bound; plan unverified)
Title: `list_staff` rebuilds and sorts the whole people set on every page, with a per-row Auth lookup; `staff_summary` runs five scans
Where: `20261119020000_editor_role_review.sql:1111-1134`, `:1200-1206`.
Problem: the `people` CTE unions all memberships (joined to `auth.users` and `profiles`, calling `private.has_eligible_identity_for(m.user_id)` per row) with all live invitations. It then filters and orders by `x.mail collate "C", x.k collate "C"`. No index can serve that computed key, so every page and every search is O(N) with a sort. Whether the planner defers `has_eligible_identity_for` until after the sort and LIMIT is unverified. `staff_summary` seq-scans `memberships` four times and `membership_invitations` once; there is no index on `(active, role)`. The page calls both on every render (`members/page.tsx:30`), plus the 2-RPC cost of search on `ilike '%x%'` (no trigram index).
Checked and not mitigated by: the 51-row limit bounds output, not work. N is a student newspaper (hundreds), so cost is tolerable today.
Impact: grows linearly with all-time staff; likely invisible below a few thousand rows.
Fix: no change now. If needed, make eligibility lazy (compute `ok` only for the returned rows) and replace the five counts with one `count(*) filter (...)` scan.
Test: none until needed.
Verify: Needs runtime check: `EXPLAIN (ANALYZE)` of `select * from public.list_staff(26)` as an administrator against a seeded 5,000-member database.
Complexity: Small   Regression risk: Low

ARCH-007 | Low | High | Confirmed
Title: `audit_events_action_resource_check` is dropped and recreated in each migration, with the latest one a hand-written full list
Where: `20261106010000:5-18`, `20261106020000:14`, `20261107030000:20-22`, `20261116010000:34-42`, `20261116030000:12-14`, `20261117020000:7`, `20261120010000:163-176` (explicit full restatement).
Problem: earlier migrations rebuild the constraint from `pg_get_expr` of the previous definition (safe to compose). The newest one overwrites it with a literal list. The membership list at `:168-169` is correct today and matches the readers. Each action addition needs an ACCESS EXCLUSIVE drop and re-add that rescans the table, and the action list is also copied into `list_membership_audit_events` (`20261117010000:30-32`), `list_article_audit_events` and `member-audit.ts:12-20`. A parallel migration that still uses the `pg_get_expr` pattern is safe; one that uses a stale literal would drop actions.
Impact: maintenance cost and a small chance of silently removing an action.
Fix: move to a `private.audit_actions(resource_type, action)` lookup table with a foreign-key style check, or at least a single-source comment and test asserting the constraint accepts every action the readers list.
Test: pgTAP: every action in `list_membership_audit_events` is insertable.
Complexity: Medium   Regression risk: Medium
Related: ARCH-002

ARCH-008 | Low | Medium | Confirmed
Title: Two membership-creation paths with different semantics; the documented one is not the only one
Where: `20261119020000:884-922` (`approve` inserts a membership and profile for any eligible Auth user), `20261116010000:251-265` (`claim_invitation`); `member-command.ts:14-22` (`approve` accepts `expectedVersion: null`); `docs/api-contracts.md:111` ("approve_membership remains only to reactivate a deactivated member", "stores nothing about unlisted people").
Problem: through `manageMembershipAction` (or the RPC) an administrator can create a membership for any eligible signed-in account that was never listed. Approval uses the actor as `approved_by` and an audit row of `membership.approved`. Claim uses `invited_by`. The UI only ever calls approve with a version (reactivate), so the extra path is unused but live.
Impact: a gap between documented and implemented policy; the unlisted-approval path also keeps the "pending" concept the plan retired. Admin-only.
Fix: either document it as supported, or reject `approve` when no membership row exists (`p_expected_version is null`) and make `expectedVersion` required in `memberCommandSchema`.
Test: pgTAP/Vitest: approve of an unlisted user with null version returns `invalid_input`.
Complexity: Small   Regression risk: Medium (e2e fixtures may rely on it)

ARCH-009 | Low | High | Confirmed
Title: `membership_invitations` lacks state-consistency checks, and its result parser skips identity checks that the member parser makes
Where: `20261116010000_staff_email_list.sql:5-21`; `invitation-command.ts:100-120` versus `member-command.ts:79-92`.
Problem: nothing prevents `claimed_user_id` with null `claimed_at`, or both `claimed_*` and `removed_at` set. `parseInvitationResult` does not compare `invitationId`, `role` or `version` to the command, so a mismatched RPC result would be reported as success. `parseMemberResult` does verify target and role.
Impact: low; the only writer is the security-definer code. It matters if a second writer is ever added.
Fix: `check ((claimed_user_id is null) = (claimed_at is null) and not (claimed_user_id is not null and removed_at is not null))`. Compare `invitationId`, and `role` for `changeRole`, in the parser.
Test: pgTAP: inserting an inconsistent row fails. Vitest: mismatched `invitationId` returns `unavailable`.
Complexity: Small   Regression risk: Low

ARCH-010 | Informational | Medium | Confirmed
Title: Global editorial advisory lock is held for the whole 200-entry `invite_staff` loop
Where: `20261119020000:1028` through `:1080`.
Problem: `pg_advisory_xact_lock(72300320261107)` is shared with taxonomy, homepage, site-information, deletion and membership writes. A maximal invite runs up to 200 iterations, each with an `auth.users` lookup by `lower(email)` (which may not hit an index) and 1 to 2 inserts. Other admin writes wait for it.
Impact: sub-second pauses in practice; no failure path.
Fix: none now; revisit if the lock waits show up in `pg_stat_activity`.

## Handoffs

- Security: `claim_invitation` runs `raise exception 'Inactive profile.'` (P0001) after the membership insert/update but before marking the listing claimed; the exception rolls everything back, so every dashboard visit retries. Behaviour is correct but loops; see `20261116010000_staff_email_list.sql:262-269` (area 1 owns it).
- Tests: no pgTAP covers `claim_invitation` branches (already in `DEFERRED.md` as TEST-003 to 010).

## Decision challenges

None.

## Examined with no findings

- Lock ordering and deadlock risk: `manage_membership` takes advisory 1107, then `auth.users` rows (actor, target, every active administrator) with `order by u.id for share`, then `memberships` and `profiles` `for update`. `manage_invitation`, `invite_staff` and `claim_invitation` take 1107 then the actor's Auth row, then invitation rows. `allocate_profile_slug` takes 1106 after 1107 everywhere it is used (checked all 1106 and 1107 call sites by `rg`). Trusted media helpers take Auth, then membership, then profile shared (`20261109010000:8-10`), which is compatible with `manage_membership`. No cycle found. Depth: read all five functions and the ordering call sites.
- Idempotency: `(actor_user_id, request_id)` primary key, a payload hash over the exact inputs, replay checked after the identity check and under the lock, no-ops receipted, failures not receipted. Sound. Depth: full read of the three functions.
- Last-administrator guard: counts active administrators with an active profile and an eligible identity, locked through commit; covers `deactivate` and demotion; `change_role` to administrator rechecks the target's identity. Depth: full read.
- `list_staff` keyset cursor: ordering `(mail, key) collate "C"` is total; the TS cursor decoder and SQL validation match.
- Generated types: `database.types.ts` has `app_role` with `editor`, `staff_summary` with `editors`, and `list_membership_audit_events` with `p_subject`; no drift from the migrations found (not regenerated; no local database).
- Layering: `app` page to `backend/memberships` actions and queries to `shared/memberships` parsers, with the `frontend` components importing backend types and server actions. No upward import found. Depth: all scope files except `audit/page.tsx` and `add-people-form.tsx` bodies (skimmed).
- Both server actions double-check administrator role, then the database rechecks it; denial codes are consistent.

## Not examined

- `EXPLAIN` plans for `list_staff` and `list_membership_audit_events` (needs a database; see ARCH-006).
- `private.article_authority` internals beyond the role modes (another reviewer's lane).
- `audit/page.tsx` and e2e specs in detail; pgTAP bodies other than the editor grep.
- Behaviour of Supabase Auth user updates against `for share` locks (Auth service code not in the repo).

## Top five by priority

1. ARCH-001: single source for the role list (SQL and TS).
2. ARCH-002: record the role in membership audit events.
3. ARCH-003: pgTAP and unit tests that pin every role through every membership function.
4. ARCH-005: update data-model and api-contracts for editor, invitations and `p_subject`.
5. ARCH-004: close the NULL-role validation hole in `invite_staff`.
