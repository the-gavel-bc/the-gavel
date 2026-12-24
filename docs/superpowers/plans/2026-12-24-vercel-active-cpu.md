# Reduce Vercel Active CPU for published media

## Scope and acceptance

- Give successful article image responses explicit Vercel CDN caching and keep the approved 300-second maximum freshness window in both the CDN and browser. Use the stable finalized asset URL to allow browsers to reuse a fresh response on ordinary reloads. Preserve all URL shapes, image sizes, and origin authorization.
- Keep withdrawal checks at the origin and leave failures and private previews uncached. A replacement uses a new asset ID. Archiving, detaching, or deleting an image makes the old URL fail at the origin. An already cached public response can still be fresh within the approved five-minute window.
- Read the latest-stories fallback only when an article's fresh section query leaves gaps. Keep the article, author, tag, and related-story reads current on each server request. Keep per-request CSP and HTML delivery in place.

These reads write no application data. The CDN can fill its cache from a successful response. The two independent article media access checks keep their ordering when a withdrawal races a cache miss. A request that has already cleared both checks can finish. Freshness is measured from the cached response. Roll back either change independently. The original media freshness window has the same duration.

## Baseline

The four routes in the supplied 12-hour sample total 105.1 CPU seconds. The media route has about half of that observed total and the highest CPU cost per invocation. The 75% team alert represents roughly three CPU hours. The sample covers a different interval and cannot explain that total on its own.

Article media uses a same-origin image element and a small set of responsive URLs. Requests that reach the function always run the publication projection, Storage authorization and integrity checks, plus Sharp for an eligible resize. The existing response already requests browser and shared caching. Vercel documents that its cache is regional, that freshness starts with the configured TTL, and that eviction or separate URL variants can still lead to misses. It also documents that `proxy-revalidate` is unsupported. Hosted headers and cache outcomes could not be inspected with the available Vercel account, which does not have access to The Gavel's team. The change makes the intended edge policy explicit. Production cache hit and CPU improvement remain to be measured. [Vercel CDN cache](https://vercel.com/docs/caching/cdn-cache) · [Vercel usage and pricing](https://vercel.com/docs/functions/usage-and-pricing)

Tag and article routes already share their primary lookup between metadata and the page within a request. Public shell navigation and footer picks are cached across visitors. Tag archives look up the current public tag label and its cursor-bound article list separately. Persisting those results would need a freshness design that covers publication and tag changes. The article context fallback currently always starts a second list query, even when the first fills all three related-story slots. Moving the fallback behind the count preserves output and reduces work. A short section may wait for the fallback after the section result arrives.

## Verification and rollout

1. Run unit tests for image headers and failures, resize handling, article context, tag archives, and private media. Run the published-edit and reader browser coverage against disposable Supabase. Verify two GETs to one successful variant, the URL and dimensions selected by a phone, and origin denial with no-store after replacement and archive.
2. On a deployed environment, send several ordinary GETs from one location to the same published image URL and width without cache-bypass headers. Record status, `x-vercel-cache`, `x-vercel-id`, `Age` if present, and browser `Cache-Control`. Check each size independently. Expect a warm `HIT` within the freshness window. Verify a withdrawn fixture fails at the origin and returns 404 from the same point of presence once the old entry expires. Verify draft and private cases never become cache hits.
3. Compare before/after media CDN hit ratio, function invocations per 1,000 media requests, summed Active CPU, and CPU per invocation using matched windows, traffic, region and query variants. Also compare article invocations, CPU per invocation, and p95 response time for sparse sections. Watch 404/503 rates and check Supabase list calls where available.
4. Use team Usage over the full allowance window to attribute the alert across projects, deployments or environments, functions and routing middleware. Vercel counts routing middleware CPU toward the team allowance. The Functions table shows only function CPU. Compare the accumulated Active CPU and rate of consumption with the earlier team usage. [Vercel Active CPU accounting](https://vercel.com/docs/functions/usage-and-pricing#active-cpu)

## Local results

- Formatting, lint, and types passed. The focused Vitest run passed 127 tests. The published-media and published-main-photo pgTAP suites passed 80 assertions.
- The published-edit, draft article-media, and public-tag Playwright specs passed 14 desktop and mobile tests against disposable Supabase. Two local GETs to the same published 480 px URL returned identical WebP data and the explicit cache policy. A browser selected the direct 960 px URL on a 2x phone. The old URL after replacement and the archived variant returned no-store 404 at the origin. The public article reflected a saved edit and returned 404 after archive.
- The local production build runs the origin without Vercel's CDN. Edge hit rate, CPU reduction, and full-window team attribution remain unverified.
