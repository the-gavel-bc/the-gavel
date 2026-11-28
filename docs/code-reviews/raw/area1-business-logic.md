# Area 1 business-logic review: authentication and access (LOGIC-)

Code root: /private/tmp/the-gavel-uiux (fix/media-review-hardening, b4afd49). Read-only. Quick run: about 35 files read. No High or Critical issues found; the access model matches ADR 0003, ADR 0012 and the security doc in every place I traced. Findings below are Low.

LOGIC-001 | Low | Medium | Probable
Title: Concurrent first requests after listing can send an eligible, listed person to /access-pending
Where: src/backend/auth/access/access.ts:41-48 (claim branch); supabase/migrations/20261116010000_staff_email_list.sql claim_invitation (advisory lock, then re-select of the live listing)
Problem: `if (claimError || claimed !== true) return { status: "pending" }`. claim_invitation returns false for the caller that loses the race, because the winner already set `claimed_user_id`. The loser never re-reads the membership.
Path to failure: a person with a live session who is not yet a member is listed by an administrator. They open /dashboard. Layout and page both call requireActiveMembership (the docs say each checks independently) and Next renders them in parallel. Both read no membership, both call the RPC, one gets false and redirects to /access-pending. That page calls getCurrentAccess again, sees active, and redirects back to /dashboard. Unverified link: whether Next runs the two checks truly concurrently on first render. The OAuth callback normally claims first, so this applies only to people already signed in when listed.
Checked and not mitigated by: access.test.ts "treats a failed claim as not approved" asserts the false-means-pending behavior; pgTAP 062 asserts a second claim returns false but has no concurrent case.
Impact: one redirect bounce, and a flash of "Access not approved" for a newly approved person. No security effect.
Fix: when the RPC returns false, re-run readMembership once and return active if it is now active.
Test: access.test.ts "claim returns false but membership is now active": mock rpc false, second membership read active, expect status active.
Verify: unit test; manual: list a signed-in pending user, open /dashboard, no bounce.
Complexity: Small   Regression risk: Low

LOGIC-002 | Low | High | Confirmed
Title: Session expiry during editing loses the place and is reported as lost access
Where: src/backend/auth/access/access.ts:84-87 (redirect("/sign-in") with no next); src/backend/auth/actions/actions.ts:6-17 (redirectTo has no `next`); src/app/(auth)/auth/callback/route.ts:17-19 reads `next` that nothing sets; src/frontend/features/articles/components/draft-form/draft-form.tsx:53-54
Problem: every server action maps `status !== "active"` to `forbidden`, including `signedOut`. The editor then shows "Your access does not currently allow saving. Your input is still here." There is no sign-in prompt and no preserved target. After sign-in the person always lands on /dashboard because the callback's `next` is never supplied by signInWithGoogle or by the requireActiveMembership redirect.
Path to failure: expired or revoked session, user presses Save in /dashboard/articles/<id>. The message suggests a role or permission problem; reloading goes to /sign-in, then /dashboard. Input survives only while the tab stays open.
Checked and not mitigated by: proxy refreshSession only refreshes tokens that are still refreshable; callback test covers safeDashboardPath but nothing produces `next`.
Impact: confusing recovery for long editing sessions; risk of losing unsaved text if the user reloads as the message suggests. safeDashboardPath exists but is unused in practice, so the "redirect after sign-in" behavior is dead code.
Fix: have actions return a distinct `unauthenticated` result (or reuse forbidden with a sign-in link in the message), pass `next` through signInWithGoogle (validate with safeDashboardPath) and add it in requireActiveMembership's sign-in redirect.
Test: callback route: `next=/dashboard/articles/<uuid>` is honored; editor test: signed-out failure shows a sign-in message that does not say access was removed.
Verify: expire the cookie, save in the editor, confirm the sign-in hint, sign in, land on the same article.
Complexity: Medium   Regression risk: Low

LOGIC-003 | Low | High | Confirmed
Title: "Submit for review" rule disagrees across SQL, TypeScript and the permission matrix
Where: supabase/migrations/20261119020000_editor_role_review.sql:60 (`when 'submit' then a.owner_profile_id = me.id`); src/shared/articles/article-permissions/article-permissions.ts:30 (`submit: draft && s.isOwner && !s.inReview && s.role === "author"`); docs/security-and-permissions.md matrix row "Submit a draft for review" (Administrator: "Any")
Problem: SQL lets the owner of any role submit. TypeScript offers it to authors only. The doc says administrators may submit any draft; SQL gives an administrator no authority over someone else's draft for submit.
Path to failure: an administrator-owned draft cannot be submitted from the UI but can through the RPC. An administrator cannot submit an author's draft by either route despite the matrix.
Checked and not mitigated by: article-permissions.test.ts mirrors TS only; pgTAP 067 not read for this case.
Impact: documentation and UI drift; no escalation, since the SQL is the narrower side for non-owners.
Fix: decide intended behavior (assumption: author-only per ADR 0012 text "Authors ... submit"), then make the SQL, TS and matrix row say the same thing.
Test: pgTAP: administrator and editor owner calling submit_article return the decided result; TS test with the same matrix.
Verify: run the matrix test and pgTAP 067.
Complexity: Small   Regression risk: Low

LOGIC-004 | Low | Medium | Probable
Title: Deactivated members and wrong-provider accounts are told to "ask an administrator to add your BC email", which cannot work for deactivated members
Where: src/app/(auth)/access-pending/page.tsx:15-19; supabase/migrations/20261116010000_staff_email_list.sql invite_staff ("People who already hold a membership are managed from their own row" then `skipped`)
Problem: access-pending shows one message for every pending cause. For a deactivated member, adding the email on the staff list is skipped silently into the `skipped` array; only the Reactivate control in the directory works. For a non-Google-only or unconfirmed identity, listing never helps either.
Path to failure: administrator deactivates Sam, later pastes Sam's address into the invite box; Sam is counted as skipped (UI display of skipped not verified), Sam still sees "not on the staff list".
Checked and not mitigated by: claim_invitation inactive-membership branch is unreachable through invite_staff because of the skip.
Impact: support friction for returning staff; no access-control effect.
Fix: have the invite UI explain skipped entries ("already a member, reactivate from the list"); make access-pending copy cause-neutral.
Test: component test: skipped result renders a reactivate hint.
Verify: manual deactivate, re-add, read message.
Complexity: Small   Regression risk: Low

LOGIC-005 | Low | Low | Needs runtime check
Title: Dashboard navigation does not update when the signed-in person's role changes
Where: src/app/(dashboard)/dashboard/layout.tsx:14-20 (`isAdmin`, `canReview` computed in the layout)
Problem: App Router layouts are not re-rendered on soft navigations, so admin or review links can stay visible (or missing) after a mid-session demotion or promotion until a full reload or router.refresh. Every page and action rechecks (admin pages, getReviewQueue redirect, SQL), so there is no access gain; the effect is dead links and an "Administrator access required" page.
Path to failure: administrator is demoted in another tab or by another admin; this tab still shows Admin links; clicking one shows the denial message.
Checked and not mitigated by: per-page role checks make it safe, not accurate.
Impact: cosmetic, bounded.
Fix: none needed unless this matters; accept, or document.
Test: n/a
Verify: Playwright: demote in a second context, navigate in the first, observe the nav. Command: `pnpm e2e` with a new spec.
Complexity: Small   Regression risk: Low

## Handoffs
- Direct Data API with an unexpired access token after deactivation or local-only sign-out: membership is checked in SQL so access ends immediately, but the JWT itself stays valid until expiry (src/backend/auth/actions/actions.ts:20, scope local). Security lane to confirm that is accepted.
- getCurrentAccess does auth getUser plus up to four more round trips per call, and layout, page and action each repeat it (src/backend/auth/access/access.ts). Performance lane.

## Decision challenges
None.

## Examined with no findings (coverage, not a safety claim)
- Eligibility: TS check (access.ts:23-34) versus SQL has_eligible_identity_for (20261111110000): provider, providers array, confirmed email and bc.edu domain agree, including case; both reject subdomains.
- Invitation lifecycle: email trim and lowercase in zod (invitation-command.ts) and SQL; one live listing per address (partial unique index); removed or claimed listings return conflict with version check; re-invite after removal creates a new row; role at claim time is the listing's current role; claim consumes the listing under the advisory lock; inactive linked profile makes claim raise and the person lands on pending; editor role accepted in invite_staff, list_staff and summary by the 20261119 migration.
- Role handling: every admin page and admin action checks `role === "administrator"` and the RPC repeats it with is_active_administrator (which requires an active profile and eligible identity); review page and queue redirect authors and the RPC rejects them; restore, delete and taxonomy actions are administrator-checked in TS and SQL.
- Mid-session deactivation: every request revalidates via getUser plus a live membership read, and SQL repeats the check, so deactivation takes effect on the next request. Demotion mid-edit: article_authority is evaluated per save, so stale forms are refused.
- Last-administrator protection in manage_membership: serialized by the advisory lock and Auth row locks, counts only eligible active administrators with active profiles, and self-demotion goes through the same check.
- Redirects: sign-in sends active to /dashboard and pending to /access-pending; access-pending sends active to /dashboard; signOut redirects to /sign-in; open-redirect check in safeDashboardPath is sound. Proxy covers the session routes without making authorization decisions.

## Not examined
- pgTAP 067 and 069 contents; the article-level transition functions beyond the auth predicate; the media route's permission mapping; seed or bootstrap path for the first administrator; hosted Supabase settings (email signup disabled, hd restriction).

## Top five by priority
1. LOGIC-002 (session expiry mid-edit, no `next`, misleading forbidden message)
2. LOGIC-003 (submit rule disagreement across SQL, TS, docs)
3. LOGIC-001 (claim race bounce)
4. LOGIC-004 (pending message and skipped re-invite for deactivated members)
5. LOGIC-005 (stale nav after role change)
