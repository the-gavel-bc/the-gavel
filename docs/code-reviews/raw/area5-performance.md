# Area 5 performance review: public reader and search

Code root: /private/tmp/the-gavel-uiux (eb2f6ff). Read-only; nothing executed. All "measure" steps are for the owner to run. Items already in DEFERRED.md were not repeated.

PERF-001 | High | Medium | Probable
Title: Global search admission lock is held for the whole search and shared with typeahead, so a few readers can lock search for everyone
Where: supabase/migrations/20261110020000_public_search_admission.sql:21,26,56; 20261113010000_public_search_suggestions.sql:17; src/frontend/features/reader/components/search-form/search-suggestions.tsx:11-14; src/app/api/public/search/suggestions/route.ts
Problem: `claim_public_search_budget()` takes `pg_advisory_xact_lock(1617,1)`, a transaction lock. It is called inside `search_public_articles` / `suggest_public_articles`, so the lock lasts until the PostgREST transaction ends, which includes the search or suggestion query itself (up to the 2 s statement timeout). Every search, suggestion and every rejected (over budget) call queues on that one lock. The budget is one site-wide counter of 120 per minute, and each nav-search keystroke pause (300 ms debounce) spends a ticket.
Path to failure: about 20 readers typing in the nav box, or one script looping `/api/public/search/suggestions?q=xx`, uses the 120 tickets in a minute. `/search` then returns `rate_limited` to every reader for the rest of the minute. Under a flood, requests wait on the lock for up to 2 s each, holding PostgREST/pool connections that homepage and article RPCs also need.
Checked and not mitigated by: the 30 s CDN cache on suggestions only helps for identical `q`; the `ponytail` comment in the sitemap migration admits this for sitemaps only; nothing separates typeahead from full search; no per-client limit exists (no Vercel firewall rule in vercel.json).
Impact: search, the main reader tool, is unavailable site-wide for ordinary or hostile load; DB connection pressure that can slow the whole public site.
Fix: smallest change is to claim the budget without holding the lock across the query: use a non-blocking `pg_try_advisory_xact_lock` (reject immediately as rate-limited if busy), or use `nextval` alone on a per-minute sequence and drop the lock. Give typeahead its own, separate budget (or remove the DB budget for it and rate-limit per IP in a Vercel firewall rule). Raise or make per-client the limit once measured.
Test: pgTAP/concurrency: with the lock held by an open transaction, a second `search_public_articles` call returns `rate_limited` or `invalid` in under 100 ms and does not wait; 130 suggestion calls do not change the `search_public_articles` budget.
Verify: k6 or `pgbench` with 20 concurrent `/rpc/search_public_articles` calls; record p95 latency, count of 503, `pg_stat_activity` wait_event `advisory`. Before the fix expect queueing; after, flat latency.
Complexity: Medium   Regression risk: Medium
Related: PERF-010

PERF-002 | High | High | Confirmed
Title: Cards and article images are served at original upload size, with no thumbnails, srcset or sizes
Where: src/backend/media/image-intake/image-intake.ts:7-8,64-68; src/frontend/features/reader/components/story-image/story-image.tsx:25-33; src/app/api/public/articles/[articleId]/media/[assetId]/route.ts
Problem: intake only converts to WebP (quality 82) up to 6000 px per side and 24 MP; it never resizes (no `resize(` in `src/backend`). `StoryImage` renders `<img src=".../media/{id}" width height>` for every card on the homepage (hero, latest, featured, per-section rows, footer "read this") and every archive page (12 to 24 cards), all pointing at the same full-size original. There is no `srcset`, `sizes`, thumbnail variant or `next/image`. The code comment says image optimization was avoided on purpose (stale derivatives after archive).
Path to failure: a 4000x3000 upload is commonly 300 KB to 1.5 MB as WebP. The homepage carries 10 to 25 such images; a phone downloads all full-size images for 300 px wide slots.
Checked and not mitigated by: `loading="lazy"` limits off-screen images only; the 5 minute cache helps repeat views only; no variant column exists in `media_assets`.
Impact: large transfer and slow LCP for the main audience (phones), highest cost on the homepage and archives; also CPU and memory per media request (see PERF-003).
Fix: generate one or two fixed-width variants (for example 480 and 960 px) at finalize time in image-intake, store them under `{assetId}-480.webp`, serve them by a `?w=` allowlist on the same authorized route, and add `srcSet`/`sizes` in `StoryImage`. This keeps the access check on the route, avoiding the stale-derivative concern.
Test: unit test for image-intake that a 4000x3000 input also produces a 480 px variant under 100 KB; component test that `StoryImage` emits `srcset` and `sizes`.
Verify: Lighthouse mobile on `/` and `/sections/<s>`; compare total image bytes (DevTools network, "Img") before and after; target homepage image bytes cut by at least 70 percent.
Complexity: Large   Regression risk: Medium
Related: PERF-003

PERF-003 | Medium | High | Confirmed
Title: Media route re-downloads, hashes and re-validates the whole image on every cache miss; no ETag, so no 304
Where: src/app/api/public/articles/[articleId]/media/[assetId]/route.ts:4-5,27,33-36; src/backend/public-media/public-media.ts:30-67; src/app/api/public/profiles/[slug]/photo/route.ts
Problem: `Cache-Control: public, max-age=300, s-maxage=300, must-revalidate, proxy-revalidate` with no `ETag` or `Last-Modified`. After 5 minutes the browser or CDN revalidates and gets a full 200 again. Each such request runs the metadata RPC, downloads the whole object from Storage (up to 10 MiB buffered in the function), computes SHA-256, then checks the RIFF header. `HEAD` does the same full work and discards the body. The metadata RPC already returns `sha256`, an ideal strong ETag, and an asset's bytes never change for a given id.
Checked and not mitigated by: the CDN cache absorbs requests inside 5 minutes only; nothing short-circuits before the download.
Impact: repeated Storage egress, function CPU and memory per image per 5 minutes per edge region; memory spikes of up to the image size per concurrent request.
Fix: after the RPC, if `If-None-Match` equals `"sha256"`, return 304 before the Storage download; send `ETag` on 200. Answer `HEAD` from the RPC without downloading. Keep the RPC (it carries the access check, so archive still revokes within the TTL).
Test: route test: request with matching `If-None-Match` returns 304 and calls `storage.download` zero times; `HEAD` calls `download` zero times.
Verify: log Storage downloads per image per hour (Supabase Storage logs) over a day before and after; or `curl -I` twice with `If-None-Match`.
Complexity: Small   Regression risk: Low
Related: PERF-002

PERF-004 | High | Medium | Probable
Title: Every anonymous page view makes four to five database calls with no cross-request caching, and the footer slot resolution is heavy
Where: src/app/(public)/layout.tsx:6; src/app/(home)/layout.tsx:6; src/backend/infrastructure/supabase/public-reader/public-reader.ts:19; src/app/_components/public-reader-shell/public-reader-shell.tsx:17-20; supabase/migrations/20261111020000_homepage_eligible_slots.sql:18-58; 20261111060000_public_read_this.sql
Problem: all public routes are `force-dynamic`, the Supabase client forces `cache: "no-store"`, and the nonce CSP in src/proxy.ts rules out static HTML. A single article view calls: `get_public_site_navigation`, `get_public_read_this`, `get_public_article`, then `list_public_articles` once or twice. `get_public_read_this` runs `resolve_homepage_slots()`, a loop of up to about nine separate queries (each candidate through `is_homepage_card_eligible`), then `homepage_card_map`. The nav and footer data (sections, site information, four footer cards) is identical for every reader and changes rarely, yet is recomputed per view. docs/architecture.md:158 records "neither path adds cross-request caching" and :80 permits caching "with explicit revalidation after content changes".
Path to failure: a post that circulates (social link, email) sends hundreds of readers in minutes; each view costs at least 4 Postgres round trips through PostgREST, and the pool is shared with search and dashboard.
Checked and not mitigated by: React `cache()` only dedupes inside one request; the 5 minute cache covers images only; no ISR/`use cache`.
Impact: database and PostgREST load scale linearly with page views; higher TTFB; a traffic spike degrades writes for staff too.
Fix: smallest effective step is to cache only the non-sensitive shared fragments (navigation and `read_this`) for 60 s with `unstable_cache`/`use cache` plus `revalidateTag` called from the publish, archive, taxonomy and homepage actions. Trade-off: for up to 60 s a footer card could link an article that was just archived (the link then 404s through the live article RPC, so no content leaks); the article body and image routes keep their live checks. Do not cache article detail unless the owner accepts that archive takes effect only on tag revalidation.
Test: unit test that two calls inside the TTL make one RPC; that publishing/archiving calls `revalidateTag` for the footer tag.
Verify: Supabase API logs or `pg_stat_statements` calls per page view before and after (a k6 run of 100 article views); expected from about 5 to about 2 per view. Compare p95 TTFB.
Complexity: Medium   Regression risk: Medium
Related: PERF-005

PERF-005 | Medium | Medium | Needs runtime check
Title: Layout work likely runs before the page's own query starts, and the article page does related-story reads in sequence
Where: src/app/(public)/layout.tsx:12-15; src/app/_components/public-reader-shell/public-reader-shell.tsx:17-20; src/app/(public)/articles/[slug]/page.tsx:29,40; src/backend/public-articles/article-context/article-context.ts:18-30
Problem: the layout is async and awaits `Promise.all([navigation, footer])` before returning the tree that contains `children` (the page). React starts the page component only when it renders the returned element, so the page RPC may start after the slower of the two layout RPCs. On the article page, `getPublicArticleForRequest` is awaited, then `getArticleContext` runs the section list and, when fewer than three results remain, a second `latest` list sequentially. Critical path: layout RPCs, then article RPC, then 1 to 2 list RPCs.
Checked and not mitigated by: `cache()` removes duplicate reads, not ordering; the page comment says no loading boundary by design (HTTP status), but a `Suspense` boundary around only the nav/footer data would not change the status code.
Impact: added latency of up to three sequential RPC round trips per article view.
Fix: start the layout promises without awaiting them in the layout body (pass promises into the shell and resolve inside `Suspense`), or call the page query first. Fetch the second related list in parallel with the first (`Promise.all`) and discard unused rows; the list is already limited to 4.
Test: none practical beyond a unit test that `getArticleContext` calls both lists concurrently.
Verify: add temporary timestamps around each RPC (or read Supabase API log start times for one page load) and check that the article RPC starts after the nav RPC ends; measure TTFB before and after.
Complexity: Small   Regression risk: Low
Related: PERF-004

PERF-006 | Medium | Medium | Needs runtime check
Title: Tag, author and category archives may scan the whole published index instead of using the join tables
Where: supabase/migrations/20261109030000_public_article_list.sql:56-72; indexes in 20261107020400_homepage_recent_index.sql, 20261109030100_public_article_section_index.sql, 20261021030000_article_tags_contributors.sql
Problem: one `candidates` query handles all scopes through `case p_scope when ... exists (...)`, then `order by published_at desc, id desc limit p_limit+1`. For `latest` and `section` this is served by `articles_recent_published_idx` and `articles_published_section_page_idx`. For `tag`, `author` (`p.slug=p_primary or exists(...)`, an OR that blocks index-driven access) and `category`, the planner can only walk the published index in date order and test the `exists` on each row, so a rare tag or an author with few stories reads every published article before it finds 13. Also, inside plpgsql the plan may become generic after five calls, in which case the `case p_scope` cannot be pruned.
Checked and not mitigated by: `article_tags_tag_id_idx` and `article_contributors_profile_id_idx` exist but a date-ordered walk with a filter does not use them; the page size limit does not limit rows scanned.
Impact: archive latency grows linearly with the number of published articles for sparse tags and authors; these pages are crawled.
Fix: one query per scope (plpgsql `if p_scope = 'tag' then ... end if`) driving from `article_tags`/`article_contributors`/`article_categories` by indexed key, then ordering the small set; keep the existing form for `latest` and `section`.
Test: pgTAP: seed 5,000 published articles, one with a unique tag; `explain` of the tag scope shows an index scan on `article_tags_tag_id_idx`, not a scan of `articles_recent_published_idx` with a filter; page results unchanged.
Verify: `EXPLAIN (ANALYZE, BUFFERS) select public.list_public_articles('tag','rare-tag',null,12,null)` on a 10,000 article dataset; with `auto_explain` to see the inner plan. Record buffers and time for tag, author, category, section; repeat 10 times to catch the generic-plan switch.
Complexity: Medium   Regression risk: Medium
Related: none

PERF-007 | Medium | Medium | Needs runtime check
Title: Article detail RPC validates and walks the full document three times in SQL and again in Node on every view
Where: supabase/migrations/20261109020000_public_article_detail.sql:26,61,69; src/backend/public-articles/public-article/public-article.ts:42
Problem: `get_public_article` calls `private.is_valid_draft_document(article.content)` and `private.body_image_ids(article.content)` twice (once in the `exists` check, once in the aggregate). Content can be up to 1 MiB of JSONB. The whole document is then returned through PostgREST, parsed, and validated again with `isValidDraftDocument` in the zod schema, and a third time by the renderer's checks. Writes already validate content, so only legacy NULL bodies need the guard.
Checked and not mitigated by: the sitemap function states the same reasoning ("writes validate non-null bodies, so a full document check is not repeated per row") but the article RPC does not apply it.
Impact: CPU per article view in Postgres and in the function; scales with article length and traffic.
Fix: call `body_image_ids` once into a temp variable or CTE; keep the validity check only if measurement shows it is a meaningful share of time; drop one of the two validators (the SQL one already guards, or the Node one).
Test: existing pgTAP for unavailable/legacy bodies must still pass; add a case for a body with unresolved image.
Verify: `EXPLAIN (ANALYZE) select public.get_public_article('<slug>')` on the largest published article; use `auto_explain.log_nested_statements` or time each helper with `clock_timestamp()` in a scratch copy. Decide only if validation exceeds about 20 percent of the call.
Complexity: Small   Regression risk: Low
Related: PERF-004

PERF-008 | Medium | High | Confirmed
Title: Sitemap is uncached, rebuilt per request with sequential RPC pages against a shared 300 page-per-minute budget
Where: src/app/sitemap.xml/route.ts:5,27,44; src/backend/reader/public-sitemap/public-sitemap.ts:63-100; supabase/migrations/20261111010000_public_sitemap.sql:1-24
Problem: `Cache-Control: private, no-cache, no-store`. Each hit calls the navigation RPC, then `list_public_sitemap_articles` in a sequential loop of 1000 articles per call, each with three correlated sub-selects per article, then builds the XML in memory. Every page claims a ticket from one global budget of 300 per minute (also behind an advisory lock). With about 10,000 articles one sitemap fetch costs 10 tickets, so 30 uncached fetches a minute (a bot, or several crawlers) exhaust it and every later fetch, including search engines', gets 503 for the rest of the minute. The ponytail comment admits the starvation. At 50,000 URLs the route returns 503 permanently (single file, no `generateSitemaps`).
Checked and not mitigated by: the budget prevents DB overload but at the cost of availability; no CDN cache; DEFERRED.md does not list this.
Impact: crawl failures and extra DB load; none of it needed for freshness, since search engines do not need minute-level accuracy.
Fix: return `Cache-Control: public, s-maxage=3600, stale-while-revalidate=86400` on the 200 response (keep `no-store` on 503). Trade-off: an archived article may stay in the sitemap for up to an hour; its URL then 404s, which crawlers handle. Split the sitemap only when the catalog nears 50,000.
Test: route test that the 200 response has `s-maxage` and the 503 keeps `no-store`.
Verify: `curl -I /sitemap.xml` twice (second should be a CDN HIT); count `list_public_sitemap_articles` calls per hour in `pg_stat_statements`.
Complexity: Small   Regression risk: Low
Related: PERF-001

PERF-009 | Low | Medium | Needs runtime check
Title: Common-word search materialises every match before paging
Where: supabase/migrations/20261110010200_private_search_candidates.sql:12-40; 20261110010000_search_text_extractors.sql (configuration `simple`, no stop words)
Problem: `search_article_candidates` builds `hits` as a UNION of six sources, groups by article to count matched words, joins and only then applies `order by published_at desc ... limit`. A word that is in most articles ("the", "boston", "college") returns every published article id before the limit applies. The GIN index serves each word lookup but not the ordering. Separately, if the planner picks a sequential scan on a small table, `article_search_lexemes` (a recursive CTE over the whole body) is evaluated per row.
Checked and not mitigated by: the 2 s statement timeout bounds the damage but surfaces as an error to the reader.
Impact: slow or failed search for broad terms as the archive grows; consumes the shared lock time of PERF-001.
Fix: only if measured: for a single common term, drive from the published index in date order with the GIN predicate as a filter and `limit`, or cap hits with a stop-word list for query terms.
Test: pgTAP/benchmark seed of 10,000 articles; assert `search_public_articles('the')` finishes under 500 ms.
Verify: `EXPLAIN (ANALYZE, BUFFERS)` of `private.search_article_candidates(array['the'],13)` against 10,000 seeded articles with realistic length; run for a rare word, a common word and two words.
Complexity: Medium   Regression risk: Medium
Related: PERF-001

PERF-010 | Low | High | Confirmed
Title: Typeahead does a title `LIKE '%x%'` over all published rows on each debounced keystroke
Where: supabase/migrations/20261113010000_public_search_suggestions.sql:5-6,25-28
Problem: `lower(a.title) like '%...%'` cannot use an index; the ordered scan of `articles_recent_published_idx` stops after six matches, but a rare or non-matching string reads every published title. This is acknowledged by the `ponytail` comment and is cheap today.
Impact: grows linearly with the catalog and spends a global ticket each time (PERF-001 matters more).
Fix: when measurement shows it matters, add a `pg_trgm` GIN index on `lower(title)` (partial, `status='published'`). Until then, no change.
Test: none until the index exists; then `explain` uses the trigram index.
Verify: `EXPLAIN (ANALYZE) ` the suggestion query with a non-matching string at 10,000 rows; act only if over about 50 ms.
Complexity: Small   Regression risk: Low
Related: PERF-001

## Handoffs
- Security/ops: per-IP rate limiting for `/api/public/search/suggestions` and `/sitemap.xml` has no firewall rule in vercel.json (see PERF-001, same gap as DEFERRED `/api/session/desk`).
- Database: `search_public_articles` and `suggest_public_articles` catch `when others` and still return 200 `unavailable` after spending a ticket; consider whether a transient error should refund the ticket (supabase/migrations/20261110020100_public_search_rpc.sql, last handler).

## Decision challenges
- docs/architecture.md:158 "Neither path adds cross-request caching" for nav/footer data: challenge in PERF-004. Reason: the shared fragments are not access-controlled, caching them with tag revalidation preserves the live checks on article, image and search routes, and docs/architecture.md:80 already allows explicit revalidation.

## Examined with no findings
- Client bundle in the reader: only `search-form.tsx`, `search-suggestions.tsx`, `route-transition.tsx` and error boundaries are `use client`; `ArticleBody` and the cards are server components; Tiptap is imported only under dashboard editor files. Read at import level, no bundle analyzer run.
- Keyset pagination: `(published_at,id)` row comparison matches the `desc,desc` indexes, cursor is validated in SQL and TypeScript, `limit+1` look-ahead is correct. One residual note: `published_at` is now editable (publication date feature), so an article moved between page loads can be skipped or repeated for a reader mid-pagination; self-heals on reload.
- Fonts: two self-hosted variable woff2 files via `next/font/local` with `display: swap`; no external font fetches. Section and homepage RPCs are bounded (100 sections, 1,000 categories, 412 cards) and the homepage reads are already deduped by React `cache()`.
- Indexes for `latest` and `section` ordering and for the search GIN expressions exist and match the query expressions.

## Not examined
- No query plans, bundle stats, or load tests were run; every performance figure above is from reading code and must be measured as stated.
- `public-metadata`, the dashboard list and audit queries, cron batch sizes and profile photo processing memory (outside this area's brief; profile photo route returns bytea as a hex string through JSON, up to 512 KB, same 5 minute cache; only skimmed).

## Top five by priority
1. PERF-001 search admission lock and shared budget
2. PERF-004 uncached shared nav/footer per view
3. PERF-002 original-size images in cards
4. PERF-006 tag/author/category plans
5. PERF-003 media ETag and 304
