# Area 1 testing review (testing-reviewer)

Code root: /private/tmp/the-gavel-uiux (b4afd49). Read-only; no suites run.

TEST-001 | High | High | Confirmed
Title: Editor role has no test at the app layer (unit or e2e) against admin pages or admin-only actions
Where: src/backend/auth/access/access.test.ts:~129 (`it.each(["author","administrator"])`); e2e (no `editor` fixture user in any access spec); admin page tests (src/app/(dashboard)/dashboard/admin/*/page.test.tsx) use `role: "author"` only
Problem: the access gate returns `role: "author"|"editor"|"administrator"` but the role-return test omits editor. Every admin-page denial test (members/page.test.tsx:51, audit/page.test.tsx:26, articles/page.test.tsx, articles/[id]/page.test.tsx) and every e2e denial (admin-members.spec.ts:72, admin-articles.spec.ts:83, etc.) signs in as author. The guard is `access.role !== "administrator"`, so editor is probably denied, but nothing proves it. The only editor evidence is pgTAP 067 (article authority) and media route.test.ts.
Path to failure: a future refactor to `role === "author"` or a `canReview` style check on an admin page lets an editor in; no test fails.
Checked and not mitigated by: pgTAP 067 covers article RPCs only; 062 (staff list) has no editor case; 026/028/029/022 (taxonomy, homepage, site, membership) have no editor case.
Impact: privilege boundary for the newest role is untested in the app layer and for admin RPCs.
Fix: none in code; add tests.
Test: (Vitest) each admin page test: `guard -> {status:"active",role:"editor"}` renders "Administrator access required." and the data query mock is not called. (Vitest access.test.ts) add "editor" to the active-role it.each. (Playwright access-boundary) editor session loads /dashboard/admin/members and sees the denial text, and sees no "Administration" link. (pgTAP 062/026/028/029/022) as editor: invite_staff/list_staff/staff_summary throw 42501 or return forbidden.
Verify: tests fail if a guard is changed to allow editor.
Complexity: Small   Regression risk: Low

TEST-002 | High | High | Confirmed
Title: Admin-only server actions invitation-actions and article-lifecycle-actions have no unit test; five admin pages have no denial unit test
Where: src/backend/memberships/invitation-command/invitation-actions.ts:19-20 (no test file); src/backend/articles/article-lifecycle/article-lifecycle-actions.ts:21-22 (no test file); pages without page.test.tsx: admin/homepage, admin/media-cleanup, admin/site, admin/taxonomy, admin/members/audit; also backend/media/retired-media-cleanup/cleanup-status.ts, site-information/site-information.ts, articles/review-queue/review-queue.ts (no test)
Problem: AGENTS.md requires role and ownership denial tests. `manageInvitationAction` denies when `access.status !== "active" || access.role !== "administrator"`; `transition` denies `restore` for non-admins (`operation === "restore" && access.role !== "administrator"`). Neither branch is exercised in Vitest. The five pages are covered only by e2e (admin-homepage:54, admin-taxonomy:64, admin-site-information:47, admin-deletion:88 for media-cleanup, admin-audit:47); admin/members/audit has no denial test at any layer (grep of e2e for "members/audit" finds none).
Path to failure: removing the role check on invitation or restore passes Vitest; for restore the RPC (020 pgTAP) is the only backstop, for invitations pgTAP 062 `invite_staff` forbidden (author only).
Checked and not mitigated by: pgTAP 062 covers author denial for invite_staff but not change_invitation_role/remove_invitation by non-admins; no editor.
Impact: guard regressions in the staff-listing and restore paths go undetected before the DB layer.
Fix: add tests.
Test: invitation-actions.test.ts: signedOut, pending, author, editor each return forbidden and `rpc` not called; admin calls change_invitation_role/remove_invitation. article-lifecycle-actions.test.ts: editor/author `restoreArticleAction` -> `{ok:false,code:"forbidden"}` with no rpc; pending/signedOut for all five. Page tests for the five pages mirroring members/page.test.tsx:50 (author blocked before query). e2e: author hitting /dashboard/admin/members/audit sees denial.
Verify: mutate the guard; tests fail.
Complexity: Small   Regression risk: Low

TEST-003 | Medium | High | Confirmed
Title: claim_invitation edge cases untested: reactivation of a revoked member, inactive profile, ineligible identity, concurrent claim
Where: supabase/tests/062_staff_email_list.test.sql:94-99; migration supabase/migrations/20261116010000_staff_email_list.sql:251-269
Problem: 062 tests only unlisted, mixed-provider, first claim and second claim. The function has an untested branch that reactivates a deactivated membership (`if not mem.active then update ... active=true,role=inv.role`), a branch that raises P0001 "Inactive profile." (which the TS gate maps to pending via `claimError`), and an ineligible-identity early return for non-bc.edu or unconfirmed email (only mixed-provider is tested). There is no concurrency or two-listing case: the advisory lock at line 241 and `for update` are never exercised, and no test that a listing for one email cannot be claimed by a different user whose email differs in case only (`lower(u.email)` is used).
Path to failure: a change to the reactivation branch (e.g. keeping old role, or re-approving a revoked, deliberately removed person) or to the lock passes pgTAP.
Checked and not mitigated by: src/backend/auth/access/access.test.ts mocks `claim_invitation` entirely; 055/003 test eligibility but not claim.
Impact: revoked-then-relisted staff and inactive-profile flows are the access-control edge most likely to regress.
Fix: add tests.
Test: pgTAP 062 additions: (a) deactivated member relisted as editor claims -> membership active, role editor, revoked_at null, edit_version incremented; (b) deactivated profile + listing -> `throws_ok(claim_invitation, 'P0001')` and invitation stays unclaimed, no membership change (transaction rolled back); (c) listed non-bc.edu or email_confirmed_at null user -> false; (d) mixed-case JWT email claims. Concurrency: script test (like scripts/draft-concurrency) with two sessions claiming the same listing: exactly one `true`, one audit `membership.claimed`.
Verify: `pnpm test:db` and the new script.
Complexity: Medium   Regression risk: Low

TEST-004 | Medium | High | Confirmed
Title: Mid-session revoked, deactivated and inactive-profile states are only tested with mocks, never end to end
Where: src/backend/auth/access/access.test.ts:106-120 (mocked membership.active false); e2e/access-boundary/access-boundary.spec.ts:21-37 (static fixtures 1,3,5)
Problem: e2e covers users that are inactive from the start. No test signs in as an active member, then has the membership deactivated (or profile deactivated, or role downgraded admin to author) while the cookie is still valid, and asserts the next /dashboard, a server action, and /api/session/desk deny. This is the main purpose of the per-request `getCurrentAccess` check and it is untested end to end. Same for a role downgrade with a stale layout (admin link still rendered?).
Path to failure: a caching layer or JWT-claim shortcut added to getCurrentAccess would keep revoked staff in.
Checked and not mitigated by: access.test.ts mocks `memberships` reads; DB RLS tests check the DB state, not the session-cache path.
Impact: revocation latency is unverified.
Fix: add tests.
Test: Playwright access-boundary: set session for author, load /dashboard (200), then service-role update memberships set active=false, reload -> URL /access-pending; repeat with role administrator->author -> /dashboard/admin/members shows "Administrator access required." Also desk route: after revoke, `/api/session/desk` returns `{desk:null}`.
Verify: run `pnpm test:e2e e2e/access-boundary`.
Complexity: Medium   Regression risk: Low

TEST-005 | Medium | High | Confirmed
Title: Callback redirect handling: valid `next` and signed-out branch untested; only rejection paths asserted
Where: src/app/(auth)/auth/callback/route.test.ts:23-70; route.ts:16-22
Problem: tests cover an attacker `next` (falls back to /dashboard), pending, exchange error, missing code. No test that an allowed `next=/dashboard/profile` is honored for an active member, that `next` is ignored for pending (must go to /access-pending, not next), that `getCurrentAccess` returning `signedOut` after a successful exchange lands on `/sign-in?error=callback`, that `getCurrentAccess` throwing (membership lookup error) produces a safe redirect rather than an unhandled 500 (route.ts has no try/catch), or that `exchangeCodeForSession` throwing is handled. The first test sets active mock, so `next=https://attacker.test` is checked, but encoded variants (`/\\`, `//`) rely on redirect.test.ts only (redirect.test.ts does cover several).
Path to failure: a refactor making pending honor `next` (open redirect into dashboard path) or a thrown error leaking 500 with no test failing.
Checked and not mitigated by: redirect.test.ts tests the helper in isolation, not its use in the route.
Impact: sign-in redirect safety; error handling during the OAuth return.
Fix: add tests.
Test: (1) active + `next=/dashboard/profile?tab=bio` -> location ends `/dashboard/profile?tab=bio`; (2) pending + `next=/dashboard/admin/members` -> `/access-pending`; (3) access mock `{status:"signedOut"}` -> `/sign-in?error=callback`; (4) access mock rejects with Error("Unable to verify membership access.") -> expected safe behavior (currently probably unhandled; decide and assert); (5) exchange rejects -> same.
Verify: `pnpm vitest run "src/app/(auth)/auth/callback"`.
Complexity: Small   Regression risk: Low

TEST-006 | Medium | High | Confirmed
Title: getCurrentAccess unit tests miss eligibility fields they claim to cover
Where: src/backend/auth/access/access.test.ts:129-200; access.ts:25-32
Problem: untested branches of the eligibility expression: `email_confirmed_at` null (unconfirmed email), email with two `@`, email undefined, uppercase `BC.EDU` (must pass), `providers` undefined with provider google (the positive legacy path, which is accepted by design), `user.app_metadata.provider` google but `providers: []`. Only wrong-domain, suffix-domain, non-google provider and mixed providers are covered. Also the "denies" tests assert `pending` but not that `claim_invitation` was never called, except one test (line 87); the linked-provider tests assert membership not called but not rpc.
Path to failure: dropping `!user.email_confirmed_at` passes all unit tests; pgTAP 003/055 backstop only the SQL gate (claim_invitation and RLS), not the TS gate that decides dashboard access.
Impact: unconfirmed-email accounts on bc.edu could reach pending-with-claim; the TS gate is duplicated logic with no parity test against SQL `has_eligible_identity`.
Fix: add tests.
Test: it.each over {email_confirmed_at:null}, {email:"a@b@bc.edu"}, {email:undefined}, {providers:[]} -> `{status:"pending"}` and `rpc` not called; positive: `email:"Person@BC.EDU"` active. Optional parity test: same fixture table run through SQL `private.has_eligible_identity` in pgTAP.
Verify: vitest run access.test.ts.
Complexity: Small   Regression risk: Low

TEST-007 | Medium | Medium | Confirmed
Title: /api/session/desk test does not cover errors, cookie pattern edges, or editor
Where: src/app/api/session/desk/route.test.ts:15-45; route.ts:19-26
Problem: three tests (no cookie, pending, active). Missing: `getCurrentAccess` throwing returns `{desk:null}` with no-store headers (the catch branch); a lookalike cookie (e.g. `sb-x-auth-token-extra`, `foo-auth-token`) does not reach auth; chunked cookie `sb-x-auth-token.0` does; signedOut returns none; editor role returned; response headers (`Cache-Control: private, no-store`, nosniff) asserted on the active branch only if the test checks them (not seen in the three test names). No Playwright test that a public page shows the desk link for admin and not for readers.
Impact: a regression that makes failures return 500 or cacheable responses to public readers goes unnoticed.
Fix: add tests.
Test: `access.mockRejectedValue(new Error("x"))` -> body `{desk:null}`, status 200, `cache-control` contains no-store; cookie `sb-a-auth-token.1` -> access called; `sb-a-auth-token-x` -> not called.
Verify: vitest run route.test.ts.
Complexity: Small   Regression risk: Low

TEST-008 | Medium | Medium | Confirmed
Title: Security-header e2e covers only the public home path and editor page; headers on auth and API routes, and CSP content, are weakly asserted
Where: e2e/security-headers/security-headers.spec.ts:28-47, 50-65; src/proxy.test.ts:22-100
Problem: the CSP assertions are real (regex on script-src with nonce and strict-dynamic, frame-ancestors, nonce on every script tag, fresh nonces: set size 6). Weaker spots: the policy is only checked for `script-src` and `frame-ancestors`; nothing asserts `object-src 'none'`, `base-uri`, `form-action`, `default-src`, or absence of `unsafe-inline`/`unsafe-eval` in production (the proxy sets `development` on NODE_ENV so unsafe-eval could leak). Unit proxy.test.ts mocks the policy builder? (`contentSecurityPolicy` is imported from the real module in proxy.ts; confirm test does not mock it, Probable). The "injected inline event handlers do not run" test asserts a violation matching /script-src/ from a collected list, which would also pass if any other script-src violation (e.g. the harness) was recorded before the injection. Sign-in, /access-pending and /auth/callback responses (session routes through `refreshSession`) are not asserted for CSP, and the `refreshSession` path sets headers differently from the public path (`response.headers.set` after).
Impact: CSP weakening on the dashboard or auth routes (the sensitive ones) passes tests.
Fix: add tests.
Test: Vitest on `contentSecurityPolicy` with `development:false`: policy `not.toMatch(/unsafe-eval|unsafe-inline/)`, contains `object-src 'none'`, `base-uri 'none'` (or actual value), `form-action`. Playwright: `visit(page, "/sign-in")` and `/access-pending` (signed in as pending user) use the same header assertions; assert injection test checks a violation recorded after the injection (clear list first).
Verify: run security-headers spec.
Complexity: Small   Regression risk: Low

TEST-009 | Low | Medium | Confirmed
Title: Tests that mock the check they claim to prove
Where: src/app/(dashboard)/dashboard/admin/*/page.test.tsx (guard mocked via `mocks.guard`); src/app/(auth)/auth/callback/route.test.ts:9-11 (getCurrentAccess mocked)
Problem: admin page tests mock `requireActiveMembership` to return a role, so they prove the page's `role !== "administrator"` branch, which is acceptable, but not that the layout/redirect for signedOut and pending reach those pages (redirect is thrown inside the real guard). The dashboard layout (src/app/(dashboard)/dashboard/layout.tsx:14) has a test? `layout` has no layout.test.tsx in the listing (files: page.test.tsx, states.test.tsx only). So the layout guard that gates all dashboard children has only e2e coverage (access-boundary), none for the pending-with-editor/author nav gating (`isAdmin`, `canReview`).
Test: layout.test.tsx: author -> no Administration and no Review links; editor -> Review link, no Administration; admin -> both; guard rejection propagates.
Complexity: Small   Regression risk: Low

TEST-010 | Low | Medium | Probable
Title: Sign-in and access-pending pages and sign-out form have no tests; CI gap unrelated to missing files not found
Where: src/app/(auth)/sign-in/page.tsx, access-pending/page.tsx, src/frontend/features/auth/components/dashboard-sign-out-form (no test files found for the two pages; the sign-in e2e is in security-headers.spec.ts:105)
Problem: a signed-in active member visiting /sign-in (does it redirect to dashboard?) and a signed-in pending user visiting /sign-in or an active member visiting /access-pending (should bounce) have no tests; the `?error=callback` message rendering is untested.
Test: (Playwright) active author visits /access-pending -> redirected to /dashboard (if that is the intended behavior; otherwise record the decision); `/sign-in?error=callback` shows an alert and no crash.
Complexity: Small   Regression risk: Low

TEST-011 | Informational | High | Confirmed
Title: pgTAP data dependence noted by the overview
Where: supabase/tests 027/056/057/058 fail on leftover local data (per overview); 062 expects exact counts (`list_staff(...,'invited')` = 2, `staff_summary().invited` = 2, `list_staff(51,null,'administrator')` = 2) that depend on an empty `private.membership_invitations` and seeded memberships.
Problem: 062 asserts absolute counts on tables it does not own, so leftover invitations from other runs or `supabase db seed` changes break it; it passes today only because the file runs in a rolled-back transaction on a clean DB. CI uses `test:db` (not `test:db:clean`), so it relies on the CI database starting fresh.
Fix: scope counts to rows the test inserted (filter by email) or assert deltas as done for audit (`audit_before`).
Complexity: Small   Regression risk: Low

## Handoffs
- src/app/(auth)/auth/callback/route.ts:13-22: no try/catch around `exchangeCodeForSession` or `getCurrentAccess`; a thrown "Unable to verify membership access." becomes an unhandled 500 during sign-in (error-handling lane; see TEST-005 for the missing test).
- src/backend/auth/access/access.ts:46-52: `claim_invitation` errors (including inactive-profile P0001) are all mapped to pending silently with no log (observability/security lane).
- /dashboard/review page has no app-layer role check; relies on RPC 42501 -> generic "Unable to load" message (UX lane; pgTAP 067:98 covers the DB denial).

## Decision challenges
None.

## Examined with no findings
- src/shared/auth/redirect/redirect.test.ts: good rejection table (protocol-relative, backslash, traversal, encoded, /auth/callback). Examined deeply.
- pgTAP 062/067: examined for denial coverage; strong for author on invite_staff and author/editor article authority (067 asserts 20+ denial cases); gaps listed above.
- e2e/access-boundary: no-JS signed-out, inactive, non-bc.edu, unapproved identity, forged cookie: assertions can fail (URL and heading checks).
- src/proxy.test.ts: matcher and session-route tests examined by names only.

## Not examined
pgTAP 001/003/055 bodies (only counted assertions: 20/10/24); supabase/tests/support; src/backend/infrastructure/supabase/** test coverage; media route tests; .github ci.yml beyond confirming test:db and test:e2e run; scripts/*-check.

## Top five by priority
1. TEST-001 editor role never tested against admin pages/actions
2. TEST-002 missing denial tests: invitation-actions, article-lifecycle restore, five admin pages (members/audit has none at any layer)
3. TEST-003 claim_invitation reactivation, inactive-profile, ineligible, concurrency
4. TEST-004 mid-session revocation end to end
5. TEST-005 callback redirect/`next` and failure-branch tests
