# Area 5 security review: public reader and search (anonymous view)

Code root: /private/tmp/the-gavel-uiux (eb2f6ff). Read-only. Prefix SEC-.

Result in one line: article, list, search, suggestion, sitemap, homepage and media paths are well fenced (allowlist projections, `status='published'` in SQL, strict zod parsing, no service role, no `dangerouslySetInnerHTML`, no JSON-LD, links limited to validated http/https). The real gaps are the anonymous `tags` table, the shared search budget, and a few bounded hardening items.

## Findings

SEC-001 | Medium | High | Confirmed
Title: Anonymous callers can read every tag name, including tags that exist only on drafts, in-review or deleted articles
Where: supabase/migrations/20261021000000_content_taxonomy.sql:57 (`grant select on table public.tags to anon, authenticated`) and :75 (`tags_catalog_read ... using (true)`); src/backend/public-articles/public-tag-archive/public-tag-archive.ts:33; supabase/migrations/20261112050000_ensure_tag.sql (any drafter can mint a tag)
Problem: `tags` is world-readable with `using (true)`. Tags are created by `ensure_tag` while drafting and are never removed when an article is unpublished or deleted (only an administrator's manual `delete_unused_tag`).
Path to failure: anonymous caller sends `GET /rest/v1/tags?select=*` with the public key and gets every tag name, slug and created_at, including a tag such as the subject of an unreleased investigation. Separately, `/tags/<guessed-slug>` returns 200 with the tag name as the page title because the archive reads `tags` directly and never checks that a published article uses it.
Checked and not mitigated by: RLS (the policy is `true`), column grants (whole table), the archive page (it 404s only when the tag row is missing, not when it has no published article), pgTAP (no test asserts anon cannot see unattached tags).
Impact: leaks the topic vocabulary of unpublished stories to anyone; also lets anyone probe slugs.
Fix: drop the anon grant and policy; add a security-definer `get_public_tag(p_slug)` that returns the tag only when a published, visible article carries it (reuse the `list_public_articles` tag predicate); call it from public-tag-archive. Keep `authenticated` read for the editor tag picker, or move that to an RPC as well.
Test: pgTAP: as anon, `select count(*) from public.tags` raises permission denied (or returns 0 for a tag attached only to a draft); Vitest: tag page for an unattached tag returns notFound.
Verify: `curl /rest/v1/tags` with the anon key returns 401/403 or an empty list; `/tags/<draft-only-slug>` is 404.
Complexity: Small   Regression risk: Medium (the editor tag picker and public tag archive both read this table)

SEC-002 | Medium | High | Confirmed
Title: One global search budget (120 per minute for the whole site) is spent by ordinary typeahead and can be drained by any anonymous caller
Where: supabase/migrations/20261110020000_public_search_admission.sql:20-30 (`used>=base+120` returns rate_limited, advisory lock 1617,1); supabase/migrations/20261113010000_public_search_suggestions.sql (suggestions call `claim_public_search_budget` too); src/app/api/public/search/suggestions/route.ts; src/frontend/features/reader/components/search-form/search-suggestions.tsx:15-30
Problem: the budget has no per-client component. Every debounced keystroke pause from every reader's navigation search spends one of the 120 tickets, and invalid-after-validation or cache-miss calls all count. A single script sending unique two-character queries (cache key is the full URL, so the 30 s CDN cache does not help) drains the minute's tickets and returns `rate_limited` to every real reader, and to direct PostgREST callers hitting `/rest/v1/rpc/search_public_articles` with the public key.
Path to failure: about 10 to 20 readers typing at once exhaust the budget without any attacker; a hostile client keeps it at zero indefinitely for about 2 requests per second.
Checked and not mitigated by: the 2 s statement timeout (limits cost per call, not fairness), the robots disallow (advisory), the route's client debounce (client side). No platform rate limit is configured in vercel.json that I could see.
Impact: site search and typeahead become unavailable for all readers (availability, not data exposure). The ceiling also protects the database, so this is a deliberate trade-off; the gap is the lack of any per-client limiting in front of it.
Fix: add a per-IP limit at the edge (Vercel firewall rate limit on `/api/public/search/suggestions` and `/search`), raise the global ticket count for the cheap suggestion path or give suggestions a separate, larger budget, and cache suggestions by prefix. Document the starvation limit next to the budget.
Test: Vitest or pgTAP: after 120 admitted calls the 121st returns `rate_limited` with `retryAfter` in 1..60 (exists for search); add a case that suggestions do not starve full search (separate sequences).
Verify: load test two-character unique queries from one IP and confirm a second client still gets results.
Complexity: Medium   Regression risk: Low
Related: SEC-006

SEC-003 | Low | Medium | Confirmed
Title: Anonymous column grant on `profiles` is wider than the public pages need, so the whole account-holder directory is enumerable with internal ids and join dates
Where: supabase/migrations/20261017000000_foundation_identity.sql:81 (`grant select (id, display_name, slug, biography, active, created_at, updated_at) ... to anon, authenticated`); supabase/migrations/20261117030000_profile_photos.sql:8; policy `profiles_public_read` in 20261116020000_one_off_credits.sql:12-13
Problem: the policy limits rows to `active and auth_user_id is not null`, but the grant exposes `id`, `created_at`, `updated_at` and `active`, and lists every account holder, including administrators and editors who have never published, not only bylined authors.
Path to failure: `GET /rest/v1/profiles?select=*` with the public key returns the staff roster with internal profile uuids and creation dates.
Checked and not mitigated by: RLS (row filter only); the author page projection (the REST endpoint bypasses it). Names and biographies are meant to be public on an author page, so the leak is the roster, the ids and the dates.
Impact: minor privacy exposure of newsroom membership and onboarding dates; internal ids are not secret but were meant to stay server side.
Fix: revoke the anon grant and replace the column list with `display_name, slug, biography, photo_updated_at, active` (needed by `.eq("active", true)`); or move the author archive to a definer RPC that returns only authors with a published article.
Test: pgTAP: `set role anon; select id from public.profiles` fails with permission denied.
Verify: REST call with the public key no longer returns `id` or `created_at`.
Complexity: Small   Regression risk: Low (only public-author-archive reads it as anon; confirm `own-profile` uses an authenticated client)

SEC-004 | Low | Medium | Probable
Title: Public media and profile-photo routes do unbounded origin work per unique URL
Where: src/app/api/public/articles/[articleId]/media/[assetId]/route.ts; src/backend/public-media/public-media.ts (RPC, storage download up to 10 MB, sha256, RIFF check); src/app/api/public/profiles/[slug]/photo/route.ts (bytea returned as hex through PostgREST, up to 512 KB)
Problem: each cache miss costs a database call, a storage download and hashing; there is no admission control, unlike search and sitemap. `force-dynamic` plus a CDN key that includes the query string means `?x=<random>` on a valid image path forces an origin read each time.
Path to failure: an anonymous client loops over a known article/asset id (ids are public in the page markup) with random query strings.
Checked and not mitigated by: the 300 s CDN cache (keyed by full URL), the database statement path (no rate gate). Needs a runtime check on whether Vercel normalizes ignored query strings for this route.
Impact: cost and latency amplification on a serverless origin; no data exposure. Same class as the deferred `/api/session/desk` item.
Fix: handle in the same Vercel firewall rate-limit rule as DEFERRED.md's `/api/session/desk` item (path `/api/public/*`); optionally reject any request carrying an unexpected query string on these two routes (the photo route legitimately uses `?v=`).
Test: route test that an unexpected query parameter on the media route still returns the same cache headers (documents behaviour); the real control is the platform rule.
Verify: Vercel firewall log shows 429 for a burst against one media URL with random queries.
Complexity: Small   Regression risk: Low

SEC-005 | Low | High | Confirmed
Title: Archived, deleted or taken-down public images and profile photos stay served from the shared cache for up to 5 minutes
Where: src/app/api/public/articles/[articleId]/media/[assetId]/route.ts:4-5; src/app/api/public/profiles/[slug]/photo/route.ts:4-5 (`public, max-age=300, s-maxage=300, must-revalidate`)
Problem: the origin check (`can_read_published_media`, `get_public_profile_photo`) is correct on every miss, but a hit is served from the CDN and browser for 300 s after the article is archived, deleted, the image purged or an administrator removes a photo.
Path to failure: takedown is performed, a URL fetched in the previous 5 minutes keeps resolving.
Checked and not mitigated by: `must-revalidate` (applies only after expiry); no cache purge on archive/delete.
Impact: bounded delay on legal or safety takedowns (e.g. `purge_article_image` runbook assumes immediate effect).
Fix: lower to `s-maxage=60` or state the 5-minute window in docs/runbooks/purge-article-image.md and the admin photo removal copy; purge by tag only if takedowns become routine.
Test: none needed beyond documenting; header test already exists.
Verify: after `admin_remove_profile_photo`, the URL returns 404 within the stated window.
Complexity: Small   Regression risk: Low

SEC-006 | Informational | High | Confirmed
Title: The sitemap shares a separate global budget of 300 page reads per minute; every sitemap request is uncached and can starve crawlers
Where: supabase/migrations/20261111010000_public_sitemap.sql:1-20 (author's own `ponytail` note); src/app/sitemap.xml/route.ts (force-dynamic, no-store); src/backend/reader/public-sitemap/public-sitemap.ts
Problem: each request pages through all published articles 1000 at a time; repeated requests exhaust the minute's 300 reads and return 503 to Googlebot. No data exposure.
Impact: indexing delay only.
Fix: cache the rendered sitemap for 5 to 15 minutes at the CDN (`s-maxage`), keeping the freshness check on the underlying RPC.
Test: route test asserting the cache header on 200.
Verify: two sequential sitemap fetches cost one RPC round.
Complexity: Small   Regression risk: Low
Related: SEC-002

SEC-007 | Informational | Medium | Probable
Title: Profile-photo route does not verify WebP magic bytes before serving `image/webp`
Where: src/app/api/public/profiles/[slug]/photo/route.ts:26-38
Problem: article media is checked for RIFF/WEBP framing, size and sha256 before serving; the photo route only checks 1 to 524288 bytes. `X-Content-Type-Options: nosniff` and the forced `image/webp` type stop script execution, so this is defense in depth only, assuming `set_own_profile_photo` validates the bytes on write (not examined here; belongs to the media/profile review).
Fix: apply the same RIFF/WEBP check used in public-media.ts.
Test: route test: non-WebP bytes return 404/503.
Verify: unit test passes.
Complexity: Small   Regression risk: Low

## Handoffs

- Dashboard `/api/articles/[id]/media/[assetId]` route and `get_public_profile_photo` write path (`set_own_profile_photo` byte validation): media/profile reviewer.
- `search_contributors` and `ensure_tag` rate limit use `consume_draft_attempt`; fine here, but tag creation volume is unbounded per catalog size (admin/quotas reviewer).
- Vercel firewall rate limits (DEFERRED `/api/session/desk` plus SEC-002, SEC-004): CI/deploy reviewer.

## Decision challenges

None.

## Examined with no findings

- `get_public_article`, `list_public_articles`, `homepage_card_map`, `get_public_homepage`, `get_public_read_this`, `get_public_site_navigation`, `list_public_sitemap_articles`, search and suggestion RPCs: all filter `status='published'`, active section and owner, and return allowlisted fields (no emails, revisions, review notes, storage keys, owner auth ids, edit versions). One-off credit slug removal (20261116020000) is patched into every projection with a failing assertion. Read in full.
- Anonymous-executable functions list in area10-catalog.md matches intended set (article, media, homepage, read-this, navigation, list, sitemap, search, suggest, profile photo, `can_read_published_media`); direct REST tables for anon are only `categories`, `sections`, `tags` (see SEC-001) and `profiles` columns (SEC-003).
- Input bounds: slug regexes and length (180/120), cursor shape, size and exact-key checks, limit 1..24, query 1..160 chars with Unicode whitespace and control-character rules identical in TypeScript and SQL, cursor bound to the query/scope, direct-POST guard on search RPCs. Search page rejects array params. No open redirect on public routes (only auth callback redirects, out of scope).
- Rich text: renderer builds React elements only; link marks validated to http/https with host checks and `rel="noopener noreferrer nofollow"`; images resolved through a UUID-checked, same-origin path whitelist with dimension caps; captions and alt text are React text. No `dangerouslySetInnerHTML` anywhere under src; no JSON-LD emitted.
- Metadata: `publicPageMetadata` allowlists paths, strips control characters, bounds lengths, builds URLs from `SITE_URL`; noindex for search and continuation pages.
- Service role: none used on any public path (`createPublicReaderClient` uses the publishable key with no cookies).
- Caching: search, suggestion errors, sitemap and failures are `no-store`; public cache only on successful media/photo and suggestion hits, none of which carry private data. robots.txt contents are advisory and list no private paths beyond route prefixes.
- Error pages: public `error.tsx` files print fixed text, no error messages or digests.

## Not examined

- Runtime behaviour (Vercel query-string normalization for SEC-004, actual PostgREST responses for SEC-001/003); no commands run.
- Homepage curation admin data paths, `get_public_homepage` slot resolution internals beyond the card map, `search_lexemes` text extractors and expression indexes (performance only).
- Frontend CSS Modules and the reader components other than article body, credits, search form and results.

## Top five by priority

1. SEC-001 anonymous `tags` read (draft topic leak)
2. SEC-002 global search budget starvation
3. SEC-003 `profiles` anon column grant
4. SEC-004 and SEC-005 media origin amplification and cache lifetime on takedown
5. SEC-006 sitemap caching
