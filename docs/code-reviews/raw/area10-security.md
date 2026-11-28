# Area 10: database security (SEC-)

Code root /private/tmp/the-gavel-uiux. Ground truth: raw/area10-catalog.md. Read-only; nothing executed.

## Catalog verdict (coverage, not a safety claim)

- Every public table has RLS enabled. anon holds SELECT only on sections, categories, tags and column-level SELECT on profiles (id, display_name, slug, biography, active, created_at, updated_at, photo_updated_at). authenticated holds SELECT only everywhere; no INSERT/UPDATE/DELETE grant on any public table (memberships and profiles write grants were revoked in later migrations; catalog confirms).
- profiles has no grant for auth_user_id; articles column grants omit nothing sensitive for owner or administrator reads.
- Every function in the catalog that is SECURITY DEFINER has search_path "". The only non-definer functions are in private and have no anon or authenticated EXECUTE. The only dynamic SQL is the install-time `execute format` in 20261110010000_search_text_extractors.sql:37, built from catalog OIDs with %s and %L, no user input.
- anon-callable functions: get_public_article, get_public_article_media, get_public_homepage, get_public_profile_photo, get_public_read_this, get_public_site_navigation, list_public_articles, list_public_sitemap_articles, search_public_articles, suggest_public_articles, private.can_read_published_media. All return allowlisted projections; the only writes are non-transactional sequence advances for rate budgets (SEC-001).
- Every authenticated-only RPC sampled (ensure_tag, search_contributors, staff_summary, get_site_information, get_media_cleanup_status, current_profile, lock_draft_actor callers) checks the caller (eligible identity, active membership, or administrator). private.is_active_administrator(uuid) is granted to authenticated but its current body returns false unless the argument equals auth.uid(), so it is not an oracle, and private is not in the Data API schema list (config.toml:13).
- service_role-only functions (claim_*, finish_*, arm/get_media_cleanup_probe, register_retired_media_key(s), begin/finalize upload, complete_*) are revoked from public, anon and authenticated.
- Storage: bucket article-media is private; no INSERT/UPDATE/DELETE policy on storage.objects (uploads go through service role). Read policies: article_media_finalized_read (authenticated, can_read_article, get operations only) and article_media_published_read (anon, authenticated; get only, requires cacheControl no-store and live-reference check). Listing is not permitted by allow_only_operation.
- No views exist. Sequences: only the two private budget sequences; ALL revoked from every role.

## SEC-001 | Medium | High | Confirmed
Title: Any anonymous caller can exhaust the global public search budget, taking down site search and typeahead
Where: supabase/migrations/20261110020000_public_search_admission.sql:14 (claim_public_search_budget); 20261110020100_public_search_rpc.sql:30; 20261113010000_public_search_suggestions.sql:17; 20261111010000_public_sitemap.sql:6 (sitemap budget, 300 per minute; the file's own ponytail comment says a busy caller can starve crawlers)
Problem: One budget of 120 admissions per minute is shared by search_public_articles and suggest_public_articles across ALL callers. Both functions are granted to anon, and the anon key ships to browsers, so POST /rest/v1/rpc/search_public_articles can be called directly, bypassing the Next route.
Path to failure: A script posts valid queries about 2 per second; every other reader gets `rate_limited` until the minute rolls over. Legitimate typeahead (one admission per keystroke group) also burns the same budget with normal traffic.
Checked and not mitigated by: the function guard requires request.path and method POST only; there is no per-client component. Vercel or Next route limits do not apply to direct PostgREST calls.
Impact: Availability of search (and the sitemap for crawlers) for all readers. No data exposure.
Fix: Keep the global budget as a backstop but raise it and give suggestions their own budget; add an edge rate limit (Vercel firewall or Supabase network restrictions) on /rest/v1/rpc/search_public_articles, suggest_public_articles and list_public_sitemap_articles; consider having only the server route (service-role or a signed secret) call these.
Test: pgTAP: 121 calls as anon in one minute, suggestions budget unaffected by search calls; e2e: typeahead still works after search saturation.
Verify: Loop 130 anon RPC calls against local PostgREST and confirm only the intended budget is consumed.
Complexity: Medium   Regression risk: Medium
Related: SEC-004

## SEC-002 | Medium | Medium | Probable
Title: Credit-only (guest) profile names and biographies are readable by any signed-in Google account, not only staff
Where: supabase/migrations/20261017000000_foundation_identity.sql:94 (profiles_authenticated_read, current: `active OR own OR administrator`); catalog public.profiles policies; contrast anon policy profiles_public_read `active AND auth_user_id IS NOT NULL`
Problem: Credit-only rows are created by create_guest_contributor (20261116020000_one_off_credits.sql:35) with auth_user_id NULL and active by default. The anon policy deliberately hides them, but the authenticated policy has no `auth_user_id IS NOT NULL`, no active-membership and no eligible-identity check, and authenticated has column SELECT on display_name, biography, slug.
Path to failure: Anyone who completes Google sign-in gets the `authenticated` role (config.toml:177 enable_signup = true locally; hosted default is open signup unless the sign-in screen is the only gate) and runs GET /rest/v1/profiles to list every credit-only name, including people credited only on unpublished drafts.
Checked and not mitigated by: app-level bc.edu restriction is enforced in the callback, not in Supabase Auth; ADR 0003 says membership is enforced in the database for exactly this reason, but this policy skips it.
Impact: Names of people credited on unpublished or unreleased stories leak to outsiders.
Fix: In profiles_authenticated_read use `(active AND auth_user_id IS NOT NULL) OR own OR administrator`, plus a separate policy for active members (private.has_eligible_identity() and active membership) to read credit-only rows (needed by contributor search).
Test: pgTAP: an authenticated user with no membership selects 0 credit-only rows; an active author still sees them via search_contributors.
Verify: As an ineligible authenticated user run select count(*) from profiles where auth_user_id is null.
Complexity: Small   Regression risk: Low
Needs runtime check (prod signup setting): Supabase dashboard Auth, Sign In, "Allow new users to sign up".

## SEC-003 | Low | High | Confirmed
Title: Tag catalog is anonymously readable in full, so draft-only tag names leak
Where: supabase/migrations/20261021000000_content_taxonomy.sql:57,75 (tags_catalog_read, `true`, anon and authenticated); 20261112050000_ensure_tag.sql:2 (any active author can create tags)
Problem: ensure_tag inserts into the shared catalog as soon as a draft author types a tag; the policy shows every row, including tags attached only to drafts, in review, archived or deleted articles, and orphans left after deletion.
Path to failure: Anon GET /rest/v1/tags?select=name,slug lists topic names such as an unannounced investigation.
Checked and not mitigated by: docs/security-and-permissions.md:84 states "plus all tags" (accepted at the time tags could not be created by authors); the policy has no link to article status.
Impact: Mild confidentiality leak of unpublished story topics.
Fix: Anon policy: tag exists in article_tags joined to a published article; authenticated policy: `has_eligible_identity()` (staff need the full list). DECISION-CHALLENGE to the "all tags" statement.
Test: pgTAP: anon sees a tag only after a published article uses it.
Verify: Create a draft with a new tag, query as anon, expect no row.
Complexity: Small   Regression risk: Medium (public tag pages and search must use the published-linked list; check list_public_articles and ensure_tag callers)

## SEC-004 | Low | Medium | Probable
Title: No default-privilege lockdown or catalog-wide privilege guard; safety relies on a per-migration revoke
Where: supabase/migrations (no `alter default privileges` anywhere); supabase/tests (no allowlist test); 20261017000000_foundation_identity.sql:4 only revokes private schema from public
Problem: New public functions and tables inherit the platform defaults (EXECUTE to PUBLIC, plus anon/authenticated/service_role grants in schema public). Each of about 130 migrations must remember revoke; 20261110020000 shows the pattern working, but nothing fails if one is missed. Current catalog is clean.
Path to failure: A future function created without a revoke is instantly anon-callable over RPC.
Checked and not mitigated by: pgTAP asserts specific functions' grants only (e.g. 011, 069), not the whole set.
Impact: Latent; one oversight would expose a definer function or write grant.
Fix: Add one pgTAP test that lists every public/private function and table with anon or authenticated privileges and compares to an allowlist (the catalog snapshot is the seed); add `alter default privileges in schema public revoke execute on functions from public, anon, authenticated` and revoke default table/sequence grants for anon and authenticated.
Test: pgTAP `privilege_allowlist`: set of (object, role, privilege) equals the committed allowlist.
Verify: Add a throwaway function in a test transaction without revoke; the test must fail.
Complexity: Medium   Regression risk: Low (default-privileges change affects only future objects; migrations already revoke explicitly)

## SEC-005 | Low | Medium | Probable
Title: 14 private tables have RLS disabled; protection rests only on schema exposure and absence of grants
Where: catalog private.* rows with `f` (article_deletion_receipts, article_id_registry, homepage_write_receipts, media_cleanup_ledger, media_cleanup_probe, media_cleanup_runtime, media_key_registry, membership_invitations (email addresses; 20261116010000_staff_email_list.sql:5), membership_write_receipts, profile_write_receipts, retired_article_ids, retired_article_slugs, site_information_receipts, taxonomy_write_receipts)
Problem: authenticated holds USAGE on schema private (foundation_identity.sql:71). Only `private` not being in config.toml:13 `schemas` and the lack of table grants prevent a read. Any future grant, a hosted setting adding `private` to exposed schemas, or an accidental default privilege makes invitation emails readable.
Checked and not mitigated by: the catalog shows no anon or authenticated table grants today, so this is hardening, not an exposure.
Fix: `alter table ... enable row level security` (no policies) on every private table; definer functions bypass RLS as table owner, so behavior is unchanged. Covered by the SEC-004 test.
Test: pgTAP: every table in schema private has relrowsecurity.
Verify: Run the existing pgTAP suite and concurrency suite.
Complexity: Small   Regression risk: Low (owner bypasses RLS; confirm functions run as the owner, not as a role subject to RLS)

## SEC-006 | Informational | High | Confirmed
Title: public.record_media_cleanup_health(boolean) is dead and executable by nobody
Where: 20261107040600_cleanup_readiness.sql:6,14; 20261107041200_cleanup_run_lease.sql:24 (revoke from service_role); catalog row `f|f|f`
Problem: A definer function in the exposed schema kept with no role able to call it; it appears in database.types.ts so the client types suggest an API that returns permission denied.
Fix: Drop it in a migration and regenerate types.
Test: none. Verify: catalog no longer lists it.
Complexity: Small   Regression risk: Low

## Handoffs
- Public RPC `search_public_articles` swallows all errors into `unavailable` (20261110020100:63); good for leakage, but the Next route should log the swallowed cause (observability lane).
- Whether Supabase hosted Auth restricts signup to bc.edu is outside the migrations (Auth lane; see DEFERRED SEC-002 hd claim).

## Decision challenges
- docs/security-and-permissions.md:84 "plus all tags" (SEC-003).

## Examined with no findings
- All public RPC grants against the catalog; definer search_path (all empty); anon-callable function bodies for search, suggestions, sitemap, article media, profile photo (skimmed bodies, read projections); storage policies on storage.objects and bucket definition; private.is_active_administrator, can_read_article, can_read_published_media; staff_summary, get_site_information, get_media_cleanup_status guards; dynamic SQL; sequences; absence of views.

## Not examined
- Bodies of most lifecycle and media write RPCs (authority was reviewed in areas 1 to 3), pgTAP expected grants file by file, hosted Supabase settings (signup, exposed schemas, realtime publication), error text raised by every function.

## Top five
SEC-001, SEC-002, SEC-004, SEC-003, SEC-005
