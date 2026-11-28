# Security review, area 1: authentication and access

Code root: /private/tmp/the-gavel-uiux (fix/media-review-hardening, b4afd49). Read-only. Prefix SEC-.

Summary: no bypass, privilege escalation, open redirect or account-takeover path found. Authorization is enforced in the database (RLS, revoked direct DML, security-definer RPCs guarded by `lock_draft_actor`/`is_active_administrator`) and again at the server layer. Four findings, all Low or Informational.

## Findings

SEC-001 | Low | High | Confirmed
Title: Editors keep read access to any ever-submitted article, including archived ones
Where: supabase/migrations/20261119020000_editor_role_review.sql:56-58 (`article_authority` mode 'read'); 732 and 20261120010000_media_review_hardening.sql:473 (the only places `review_requested_at` is cleared)
Problem: `when 'read' then m.role='administrator' or a.owner_profile_id = me.id or (m.role='editor' and (a.review_requested_at is not null or a.published_by_profile_id = me.id))`. `review_requested_at` is set on submit and cleared only on `return`. `publish` (transition_article) sets `status='published'` and `review_note=null` but leaves `review_requested_at` set.
Path to failure: author submits, an editor publishes, an administrator archives (or the article is otherwise no longer public). Any editor can still read it through `articles_owner_or_admin_read` -> `can_read_article` -> `article_authority(...,'read')`, including its revisions and media that use the same predicate.
Checked and not mitigated by: RLS uses the same predicate; `edit`/`publish` need `status='draft'`, so write paths are safe, but the read path has no status test.
Impact: product-requirements.md:111-112 say editors read only articles in review, their own, and ones they published. Archived, non-public work by other authors is readable by every editor. Staff-only, so low.
Fix: clear `review_requested_at` on publish (and archive), or add `a.status='draft'` to the editor read clause for the review branch.
Test: pgTAP in 067_editor_role_review: editor B cannot select an archived article that author A submitted and editor C published.
Verify: run the new pgTAP case; run 067 and 069.
Complexity: Small   Regression risk: Low (check the review-queue "own publications" list still works)

SEC-002 | Low | Medium | Needs runtime check
Title: bc.edu restriction rests on the email string alone; the Google `hd` claim is a client hint and is never verified server-side
Where: src/backend/auth/actions/actions.ts:14 (`queryParams: { hd: "bc.edu" }`); src/backend/auth/access/access.ts:36-42; supabase/migrations/20261111110000_identity_eligibility_consistency.sql:5-12
Problem: eligibility is `email_confirmed_at` set, `provider=google`, and email ending `@bc.edu`. `hd` only filters the account chooser. This is sound while Google only issues verified bc.edu emails to accounts the domain controls. It would fail if a consumer (non-Workspace) Google account could be verified with a bc.edu address, for example after the college deprovisions a mailbox that still receives mail.
Path to failure: depends on BC's Workspace setup; not observable from the code.
Checked and not mitigated by: no check of Google's `hd` claim or Workspace membership in identity_data.
Impact: a former member or other holder of a bc.edu address could pass eligibility, but still needs an admin invitation or existing active membership to get in. Bounded by the invitation list.
Fix: if Supabase exposes `hd` in the identity data, add it to `has_eligible_identity_for` and `getCurrentAccess`. Otherwise keep removing departed members from the staff list promptly.
Test: pgTAP: a Google user with bc.edu email but identity `hd` absent or different is not eligible.
Verify: sign in with a non-Workspace Google account using a bc.edu alias in staging. Needs runtime check: confirm what `auth.identities.identity_data` carries for Google sign-ins.
Complexity: Small   Regression risk: Medium (may lock out valid users if `hd` is not present)

SEC-003 | Low | High | Confirmed
Title: Auth callback has no error handling around the access check
Where: src/app/(auth)/auth/callback/route.ts:15
Problem: `await getCurrentAccess()` runs after a successful code exchange with no try/catch. `getCurrentAccess` throws "Unable to verify membership access." on a membership or `current_profile` error. The provider's own `error`/`error_description` parameters are also ignored (they fall through to `/sign-in?error=callback`, which is fine).
Path to failure: transient Supabase error during sign-in returns an unhandled 500 instead of the sign-in error page. The session cookie from the exchange is already set.
Checked and not mitigated by: no error boundary applies to route handlers.
Impact: availability and UX only; no information leak seen (message is generic).
Fix: wrap the access lookup in try/catch and redirect to `/sign-in?error=callback`.
Test: callback route.test.ts: getCurrentAccess rejects -> redirect to `/sign-in?error=callback`, `Cache-Control: private, no-store`.
Verify: run that test.
Complexity: Small   Regression risk: Low

SEC-004 | Informational | Medium | Confirmed
Title: `/api/session/desk` makes an upstream Supabase call for any request carrying a cookie shaped like an auth cookie
Where: src/app/api/session/desk/route.ts:16-24
Problem: the guard is only a cookie-name regex. A forged `sb-x-auth-token=junk` cookie reaches `getCurrentAccess()` -> `auth.getUser()`. The endpoint is outside the proxy matcher (excludes `api`), so no other throttling applies.
Impact: cheap amplification from unauthenticated clients to Supabase Auth; no data exposure. The response reveals only the caller's own display name and role, and only when the session is valid and active; pending, signed-out and error cases all return `{desk:null}`, so it is not an account oracle.
Fix: optional. Rely on platform rate limiting or Vercel firewall rules for `/api/session/desk`.
Test: n/a.
Verify: n/a.
Complexity: Small   Regression risk: Low

## Handoffs
- None serious outside lane. Cron endpoint auth (`src/backend/media/cron-auth`, `/api/internal/*`) was not read; it belongs to the upload/cron pass.

## Decision challenges
- None. ADR 0012's statement that `article_authority` does not check Auth eligibility was verified: every caller I traced (`lock_draft_actor`, `lock_media_actor`, `can_read_article`, the transition function) checks `has_eligible_identity` first. Recorded as a precondition comment and guarded by pgTAP 069.

## Examined with no findings
- Sign-in and callback: `next` is only read in the callback and passes through `safeDashboardPath` (rejects `//`, backslashes, control chars, other origins, non-`/dashboard` paths). The redirect target is built on `env.SITE_URL`. The app never sends `next` to the provider. PKCE code exchange used. (deep)
- Session cookies: httpOnly, sameSite lax, secure on https; `getUser()` (server-validated) is used for access decisions, `getClaims()` only for refresh in the proxy. A deactivated or revoked member loses access on the next request because `getCurrentAccess` rechecks membership and active profile each time; SQL re-checks per call. Sign-out is `scope: local` (other devices stay signed in but get no access once membership is revoked). (deep)
- Proxy and CSP: per-request 128-bit nonce, `script-src 'self' 'nonce' 'strict-dynamic'`, no `unsafe-inline` in production, `frame-ancestors 'none'`, `object-src 'none'`, `connect-src 'self'`, `form-action` limited to self/Supabase/Google. Baseline headers in next.config.ts. API routes bypass the proxy, so JSON responses carry no CSP (acceptable). (deep)
- Role enforcement: every dashboard admin page, query module and server action that I listed checks `role === "administrator"` through `requireActiveMembership`/`getCurrentAccess`; the review queue redirects authors; lifecycle actions defer to RPCs. Actions that only check "active" (guest contributors, ensure tag, draft category/reload, profile photo, own profile) call RPCs that run `lock_draft_actor` or equivalent eligibility checks. (medium)
- RLS: `memberships` and `profiles` have RLS; direct insert/update/delete on memberships and update on profiles are revoked from `authenticated` (20261106010100:206-209, 20261106020100:142-143). Role changes go through admin-only RPCs. `profiles` select grant is column-limited and excludes `auth_user_id`. (medium)
- SQL predicates: `has_eligible_identity_for` (Google only, linked providers subset of google, confirmed, `@bc.edu`, case-insensitive), `is_active_administrator` (requires own uid, eligibility, active profile and membership), `lock_draft_actor` (locks, rechecks after waits), `lock_media_actor` (service-role-only, actor supplied by server from session). Service-role media RPCs revoke from public/anon/authenticated. (deep)
- `claim_invitation`: runs on the caller's own uid, requires eligibility, matches only an unclaimed non-removed invitation on the lowercased auth email, advisory lock plus `FOR UPDATE`, refuses inactive profiles. No escalation: the role comes only from the admin-created invitation. (deep)
- Editor role: `article_authority` matrix matches ADR 0012 and product requirements (editor self-publish and own-archive intended; restore is administrator-only in both TS and SQL; authors cannot publish or archive). `list_review_articles` is gated on active editor or administrator with eligibility. Only the read-scope issue in SEC-001 found. (medium)
- Media GET/POST route: origin check on POST, uploader-or-administrator pre-check then RPC authority, preview via the caller's RLS client. (skim)

## Not examined
- Cron secret handling (`src/backend/media/cron-auth`), storage bucket policies and public media routes, rich-text rendering, rate-limit internals, pgTAP bodies, e2e specs, dependency audit. Out of area 1.
- Whether `claim_invitation` and `current_profile` are covered by `has_eligible_identity` in current_profile (20261018010000 not read in full).

## Top five by priority
1. SEC-001 editor read scope over-grant (the only requirement mismatch).
2. SEC-002 confirm what Google identity data carries and decide on `hd`.
3. SEC-003 callback try/catch.
4. SEC-004 rate limit for the desk endpoint.
5. Keep pgTAP 069 (caller-guard scan) in CI; it is the control protecting `article_authority`.
