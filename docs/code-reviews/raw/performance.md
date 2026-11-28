# Raw report: performance-reviewer (2026-11-27, main a05d5f2)

Saved as the audit trail. Findings are consolidated in REVIEW-REPORT.md. Read-only; no build or runtime was available, so measurements are "how to measure" steps not run. About 35 files read.

PERF-001 | Medium | High | Confirmed
Title: Contributor photo and About image are served `private, no-store`, so every view is a full function run plus a database byte transfer
Where: src/app/api/public/profiles/[slug]/photo/route.ts:4 and :40; src/app/api/public/site/about-image/route.ts:36
Problem: The article media route sends public, max-age=300, s-maxage=300. These two send no-store on success. Each request runs a security-definer RPC returning a bytea inside a PostgREST JSON response (hex, about 2x; up to 1 MB About image, 512 KB photos), then Buffer.from(hex, "hex").
Path to failure: photoUrl on article and author pages, and the About image on /about; each view costs one CDN request, one function invocation, one RPC and up to 2 MB of JSON, uncached at CDN and browser.
Checked and not mitigated by: DEFERRED C-14 and C-24 cover the media route only; no ADR makes these no-store.
Impact: largest uncached cost on public pages; counts against the Vercel CDN quota.
Fix: the same five-minute public header as media on success only; keep no-store on 404 and 503. A moderated photo disappears within 5 minutes.
Test: route tests assert cache-control equals the media value on 200 and private, no-store on 404/503.
Verify: request twice through the deployment, expect x-vercel-cache HIT on the second.
Complexity: Small   Regression risk: Low (takedown can show up to 5 minutes, same as article images)

PERF-002 | Medium | High | Confirmed
Title: Every anonymous page load makes an extra /api/session/desk request
Where: src/frontend/components/site/desk-link/desk-link.tsx:23-37; mounted at src/frontend/components/site/reader-navigation/reader-navigation.tsx:225; src/app/api/session/desk/route.ts
Problem: DeskLink calls fetch("/api/session/desk", { cache: "no-store" }) in a useEffect on mount for all readers. The server returns {desk: null} without an auth cookie but it is still one request and one function invocation.
Path to failure: each full document load costs 1 HTML request plus 1 desk request, plus images. Soft navigations do not repeat it.
Checked and not mitigated by: auth cookies are httpOnly: true (src/backend/infrastructure/supabase/server/server.ts:19), so the client cannot check first.
Impact: roughly one extra edge request and invocation per reader visit while the CDN quota is at 75%.
Fix: a non-sensitive, non-httpOnly marker cookie (e.g. gavel-desk=1) set when staff sign in and cleared on sign-out; DeskLink fetches only when present. Grants no access.
Trade-off: needs a small change in the auth callback; AGENTS.md says auth-model changes need discussion first (this adds a hint cookie, no authorization change). The marker can go stale after session expiry (an extra request only).
Test: DeskLink unit test: no fetch without the cookie, one fetch with it.
Complexity: Small   Regression risk: Low

PERF-003 | Medium | High | Confirmed (reasoned from the code; load not run)
Title: The public resize route has no CPU or concurrency bound and no limit on query-string variants
Where: src/app/api/public/articles/[articleId]/media/[assetId]/route.ts:20-37; src/backend/public-media/resize-public-image.ts:11-21; src/backend/public-media/public-media.ts:34-67
Problem: only `w` is read; the CDN cache key includes the full query string, so ?w=480&x=1, ?w=480&x=2 are each a miss. Each miss runs the get_public_article_media RPC, a full Storage download, a SHA-256 of the full image, and a sharp decode and WebP encode (effort 4).
Path to failure: looping a changing junk parameter forces unbounded sharp encodes and Storage downloads. Uploads are capped by createImageProcessingGate(limit = 2) (src/backend/media/image-intake/processing-gate.ts); the public resize path has no equivalent. Fluid compute runs concurrent requests in one instance; sharp libvips cache and threads are untuned.
Checked and not mitigated by: ADR 0016 bounds variants to 3 widths but not extra parameters; DEFERRED C-14 lists cache-bypass by query string as undecided; no rate limit.
Impact: CPU and memory exhaustion of an instance (503 for readers); burns CDN, function and Storage budgets.
Fix: (1) generic 404 when the query has any parameter other than a single valid w; (2) reuse createImageProcessingGate around resizePublicImage, returning 503 with Retry-After: 1 and no-store when full. Optionally sharp.cache(false) and sharp.concurrency(1) at module load.
Test: ?w=480&x=1 returns 404 and never reads Storage; a third concurrent resize returns 503.
Verify: autocannon against ?w=960&x=$RANDOM locally.
Complexity: Small   Regression risk: Low

PERF-004 | Low | Medium | Needs runtime check
Title: Every public link prefetches by default (44 <Link> in reader and shell components, none with prefetch={false})
Where: src/frontend/features/reader/components/** and src/frontend/components/site/** (article-card, reader-navigation, search-suggestions.tsx); prefetch={false} appears only in dashboard pages; src/proxy.ts:44-49 skips prefetch requests.
Problem: production <Link> prefetches in the viewport; public pages are force-dynamic with no loading.tsx. Not confirmed how much a prefetch fetches or whether each is a billable invocation.
Path to failure: a homepage or archive with 20 to 40 cards plus nav and footer may issue that many ?_rsc= requests per page view.
Checked and not mitigated by: staleTimes.dynamic: 30 (next.config.ts) limits repeats within 30 s only; not in DEFERRED.
Impact: possible multiplication of request count per page view against the quota.
Fix, if confirmed: prefetch={false} on card and footer links; keep on main nav. Slightly slower first clicks.
Verify: production build or preview, Network tab on the homepage filtered on _rsc, compare with Vercel logs.
Complexity: Small   Regression risk: Low

PERF-005 | Low | Medium | Probable
Title: Each resized variant repeats full original integrity work
Where: src/backend/public-media/public-media.ts:45-66, called from the resize route
Problem: the original and three widths (480, 960, 1600) are four cache entries; each CDN miss in each region downloads the full original, hashes it, resizes: up to 4 downloads per image every 5 minutes plus an RPC each. Small at 37 articles; scales with images x widths x regions x 12 refreshes per hour.
Fix: not now. If Storage egress becomes visible, raise s-maxage for variants or add ETag/304. Do not skip the integrity check.
Complexity: Medium   Regression risk: Medium   Related: PERF-003

Handoffs
- Security: public load-more server action (src/backend/public-articles/archive-more/archive-more-action.ts) is an unauthenticated POST running archive RPCs; not confirmed they have an admission budget like search.
- Security: the global suggestion budget (40 per minute) can be used up by one typist (src/app/api/public/search/suggestions/route.ts); already low priority in DEFERRED.

Decision challenges
- DEFERRED C-24 (no ETag or 304 on public media): with max-age=300, must-revalidate and no validator every revisit after 5 minutes re-downloads every image in full and counts a CDN request, heavy while the quota is at 75%. Stored SHA-256 as a strong ETag with a 304 after the RPC authorizes would skip the Storage download, hash and resize and keep the takedown bound. Reconsider the deferral.

Examined with no findings
- Search suggestions RPC and client (300 ms debounce, 3-character minimum, abort on change; 5 ms at 5,000 articles; recheck near 50,000).
- Load-more archives (max 5 in-place loads, cursor pagination, paged RPC calls).
- Homepage queries (one RPC; shell data cached 60 s via unstable_cache).
- Article page (sequential article, section, latest reads; owner decided not to parallelize).
- Sitemap (1,000 rows per page, 50,000 URL cap; no-store is the documented contract).
- Client bundle (Tiptap loaded with dynamic and ssr: false; reader has only small client components).
- Admin homepage library (paged); cron routes (maxDuration 60; batch sizes skimmed only); public archive indexes exist (plans not checked).

Not examined
- EXPLAIN for tag, author and category archives (C-25 unmeasured); dashboard audit queries and the admin article list; render churn in draft-form.tsx; bundle sizes; whether body images use srcset; the get_public_homepage SQL body.

Top five: PERF-001, PERF-003, PERF-002, PERF-004 (measure first), then the C-24 decision challenge.
