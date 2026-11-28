# Raw report: security-reviewer (2026-11-27, main a05d5f2)

Saved as the audit trail. Findings are consolidated in REVIEW-REPORT.md. About 30 files read; nothing runtime-tested.

SEC-001 | Medium | High | Confirmed
Title: Uncached public about-image and profile-photo routes send every request to Postgres, with no rate limit
Where: src/app/api/public/site/about-image/route.ts:12-34 and src/app/api/public/profiles/[slug]/photo/route.ts:19-37; supabase/migrations/20261124010000_site_about_image.sql:90-101
Problem: Both routes are force-dynamic and send `Cache-Control: private, no-store`. Each request calls an anon-executable RPC (get_public_site_about_image, get_public_profile_photo) that returns the whole bytea (up to 1 MiB about image, 512 KiB photos). PostgREST sends hex (about 2x), the route decodes it.
Path to failure: An anonymous client loops GET /api/public/site/about-image or /api/public/profiles/<slug>/photo at no cost; about 2 MB per request through PostgREST. Every real view of /about, author pages and bylines repeats the fetch.
Checked and not mitigated by: no CDN caching; claim_public_search_lane covers search only; article media route sends public, s-maxage=300; the ?v= cache-busting on the about image is moot with no-store; DEFERRED C-14/C-12 do not cover these routes.
Impact: Supabase egress and Postgres CPU exhaustible; availability risk for the whole site.
Fix: short public cache (public, max-age=60, s-maxage=60; about 60 s takedown delay, the C-14 decision) or ETag from updated_at with 304; Vercel firewall rate limit on /api/public/*.
Test: route unit test asserting Cache-Control on a 200.
Complexity: Small   Regression risk: Low   Related: C-14, C-24

SEC-002 | Medium | Medium | Probable
Title: The public image resize route can be pushed to do Storage and sharp work on every request by adding extra query parameters
Where: src/app/api/public/articles/[articleId]/media/[assetId]/route.ts:20-43; src/backend/public-media/resize-public-image.ts:11-21
Problem: Only `w` is validated (parsePublicImageWidth). Other parameters are ignored but the CDN cache key most likely includes the full URL.
Path to failure: `?w=480&x=<random>` is a unique key each time; every request runs readPublicMedia (database check plus Storage download) then sharp decode and WebP encode. No concurrency gate; acquireImageProcessing guards uploads only.
Checked and not mitigated by: width allowlist [480, 960, 1600] bounds variants, not cache keys; 24 MP cap bounds but does not make requests cheap. Needs runtime check: whether Vercel's cache key ignores unknown parameters (curl twice with different x, compare x-vercel-cache).
Impact: CPU and egress cost; risk to Fluid compute concurrency.
Fix: reject any query string other than a single `w` (404); use the processing gate or try-limit for the resize branch.
Test: route test: ?w=480&x=1 returns 404.
Complexity: Small   Regression risk: Low   Related: DEFERRED C-14 (cache-bypass by query string, now live with sharp), SEC-001

SEC-003 | Low | Medium | Probable
Title: The uploaded file name (attrs.name, described as "editor only") is stored in article content that public RPCs return to readers
Where: supabase/migrations/20261127010000_body_image_credit_name.sql:33-56; supabase/migrations/20261109020000_public_article_detail.sql:86 ('content', article.content); src/shared/articles/draft-contract/draft-contract.ts:30-31
Problem: The comment says the name is shown only in the editor; the public detail function returns raw content JSON including name. The renderer (article-body.tsx) was not found printing it.
Path to failure: A reader of the public RSC or JSON payload can see the original file name (e.g. a name embedding a person's name). Whether it is serialized to the browser depends on whether content reaches a client component; unverified.
Checked and not mitigated by: no stripping in the public RPC or in public-article.ts; name is length-capped and text-validated only.
Impact: possible disclosure of information never meant to be published.
Fix: strip `name` from image nodes in the public detail RPC or in public-article.ts before render; note it in the contract comment.
Test: public article test: stored name does not appear in returned content.
Complexity: Small   Regression risk: Low

SEC-004 | Informational | High | Confirmed
Title: CI job `foundation` is not a required status check, and .github has no Dependabot or CODEOWNERS
Where: branch protection (per overview); .github/workflows/ci.yml; .github contains only workflows
Problem: A PR can merge with a red pgTAP or browser suite; CI was red 2026-11-24 to 11-27. Security pgTAP tests (RLS catalog invariants, 071) are therefore advisory.
Fix: make foundation required; add a weekly dependency-update config.
Complexity: Small   Regression risk: Low

Hardening notes
- Cron secret check is sound (timingSafeEqual, 32+ characters, production-only, shared by the three routes); depends on the owner confirming CRON_SECRET in Vercel.
- /api/public/search/suggestions limiter is global across callers, not per client (deferred C-12); route sends public, s-maxage=30.
- Strict-Transport-Security omits includeSubDomains and preload; deliberate until the production domain is chosen.

Handoffs
- Performance/DB: about-image and profile-photo fetch whole bytea per request (SEC-001); suggest_public_articles title scan uses lower(title) !~ '\m...' with no index, bounded only by statement_timeout 2s (supabase/migrations/20261126010000_keyword_search_suggestions.sql:22-30).
- Data/logic: draft-queries.ts:121 and admin-article-queries.ts:171 build .or() strings from the cursor; the cursor is strictly validated so not injectable, but a fragile pattern.

Decision challenges: none.

Examined with no findings
- Auth callback `next` handling and safeDashboardPath (open redirects rejected; final redirect from SITE_URL).
- src/proxy.ts nonce CSP (strict-dynamic, nonce styles, connect-src 'self', frame-ancestors 'none', object-src 'none'); getClaims for session routes; getCurrentAccess uses getUser.
- Baseline security headers in next.config.ts.
- Private editorial preview (role, draft status, edit capability, RLS client); private media GET uses the caller's RLS client.
- Media upload POST: Origin vs Host, UUID validation, authority before body read and rechecked after processing.
- New migrations since 20261120: set_article_correction (authenticated only, authority check under lock, receipts, audit); import_demo_article (service_role only, active administrator actor, ledger); get_member_profile_moderation and moderate_member_profile (administrator-gated, revoked from public and anon); about-image setter (magic bytes, size, administrator, advisory lock); private.site_about_image privileges revoked; has_public_author_page applied to profile RLS and photo RPC; published-media storage policy widened only to read-only info operations; credit and name limits identical in SQL and TypeScript.
- suggest_public_articles input escaping, 8-term cap, 3-character minimum, direct-POST guard, statement timeout.
- Cron routes and service-role client use; sitemap XML escaped; no dangerouslySetInnerHTML in src; about-image re-encoded with sharp under size, pixel and page limits.
- Secret hygiene: only .env.example tracked; CI runs gitleaks pinned by digest, actions pinned by SHA, contents: read, persist-credentials: false.

Not examined
- Full RLS and grant matrix across 43 tables (relied on pgTAP 071 and the new migrations); 24 server-action files one by one (pattern sampled); sign-in action, invitation and claim flow, hd handling (deferred); lockfile supply-chain beyond audit; sharp binary install scripts; hosted Supabase and Vercel settings (Git Fork Protection, email signup, GraphQL exposure); live behavior (CDN cache keys, rate limits).

Top five: SEC-001, SEC-002, SEC-003, SEC-004; owner actions: confirm CRON_SECRET and Vercel Git Fork Protection; platform rate limits for /api/public/* and /api/session/desk.
