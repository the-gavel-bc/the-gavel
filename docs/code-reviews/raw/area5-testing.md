# Area 5 testing review: public reader and search

Code root: /private/tmp/the-gavel-uiux (feat/publication-date, eb2f6ff). Read-only. Nothing was executed. Layers read: pgTAP 035-049, 060, 061, 064, 070; Vitest for public-articles, public-homepage, public-media, reader, route handlers, reader pages; e2e public-* specs; CI workflow; scripts/public-search-check.

Overall: pgTAP for the public RPCs is strong (visibility by draft and archived, microsecond cursors, cross-filter cursors, Unicode whitespace, budgets, sitemap exclusions, anonymous equals authenticated). The gaps are at the seams between layers and in states the fixtures never reach.

TEST-001 | High | High | Probable
Title: Nothing proves real SQL output passes the strict Zod schemas the pages depend on
Where: src/backend/public-articles/article-card-schema/article-card-schema.ts:13 (strictObject schemas), all of src/backend/public-*/**/*.test.ts, src/backend/reader/public-sitemap/public-sitemap.ts:14-45, supabase/tests/035-049
Problem: Every backend test mocks the RPC and feeds a hand-written fixture. pgTAP checks the SQL key set with regexes ("cards exclude bodies") but never against the TypeScript schema. The schemas are `z.strictObject`, so any extra or renamed key from SQL turns every list, search, homepage or sitemap into `unavailable`.
Path to failure: A migration adds a field to a card or sitemap item (as the publication date work did for drafts). pgTAP and Vitest both stay green. Production readers get "unavailable" until the schema is also changed. The only test that joins the layers is the e2e suite, which is red in CI (DEFERRED.md, CI row).
Checked and not mitigated by: pgTAP (no TS), Vitest (mocked), e2e (stale, not a gate), scripts/public-search-check (not in CI, see TEST-002).
Impact: Silent full public outage on any SQL projection change; also the reverse (schema narrowing).
Fix: Add a database-backed Vitest suite (same pattern as scripts/draft-contract-check) that seeds one published article, calls each public RPC as anon, and parses the raw result with the production schema.
Test: `public-rpc-contract.test.ts`: for get_public_article, list_public_articles (all five scopes), get_public_homepage, get_public_read_this, search_public_articles, suggest_public_articles, list_public_sitemap_articles, get_public_site_navigation: `expect(schema.safeParse(rpcResult).success).toBe(true)`; add to ci.yml next to test:draft-contract.
Verify: Add a dummy key in a throwaway migration; the suite must fail.
Complexity: Medium   Regression risk: Low
Related: TEST-002

TEST-002 | High | High | Confirmed
Title: Public search and index scripts are not in CI and cannot run outside one developer's machine
Where: package.json:23-24; .github/workflows/ci.yml:72-74 (only draft scripts run); scripts/public-search-check/public-search-check.mjs:5-9
Problem: `test:search-index` and `test:public-search` are not in ci.yml. The search check asserts `SEARCH_CHECK_WORKDIR` matches `/tmp/gavel-task17-api`, a container named `supabase_db_gavel-task17-api` and API port 57321.
Path to failure: The only tests that exercise anonymous PostgREST behaviour for search (direct POST returns no-store, GET denied over HTTP, rate limit through the real gateway, search index behaviour on publish and edit) never run in CI. pgTAP 046 sets GUCs by hand to simulate request context.
Checked and not mitigated by: pgTAP 046:89-94 (simulated headers), Vitest (mocks), e2e public-search (partly stale).
Impact: Regressions in the HTTP-level search contract and no-store headers ship unseen.
Fix: Parameterise the scripts to the CI stack (read `supabase status`), add them to ci.yml, or fold their assertions into the TEST-001 suite.
Test: CI step `pnpm test:public-search` and `pnpm test:search-index` against the standard local stack; assertion: anonymous GET to /rest/v1/rpc/search_public_articles is refused and POST carries `Cache-Control: no-store` on invalid and rate-limited results.
Verify: Break the no-store header in SQL; CI fails.
Complexity: Medium   Regression risk: Low
Related: TEST-001

TEST-003 | Medium | Medium | Needs runtime check
Title: Published media of an article with an inactive owner or section is untested, and the SQL does not check them
Where: supabase/migrations/20261109050000_published_media_authorization.sql (private.can_read_published_media: checks only article status published and image linkage), supabase/migrations/20261109060000_public_media_projection.sql, supabase/tests/038, 039 (no inactive cases)
Problem: get_public_article returns `unavailable` when the owner or section is inactive (migration 20261112070000:28-33), and lists, search, homepage and sitemap hide such articles. The media RPC and the storage policy `article_media_published_read` never check `profiles.active` or `sections.active`.
Path to failure: A section is hidden or a member deactivated; the article page and lists vanish but `/api/public/articles/{id}/media/{asset}` still serves the bytes (5-minute public cache) and the Storage API still allows anonymous reads of that object key.
Checked and not mitigated by: 038 and 039 have no inactive fixture. Possibly intended (images are not private once published); no ADR says so.
Impact: Takedown by deactivation is incomplete for images. Decision needed, then a test either way.
Fix: Decide. If hidden should mean hidden, add active checks to can_read_published_media. If not, record it in an ADR and pin it with a test.
Test: pgTAP in 039: deactivate the section, then deactivate the owner; `get_public_article_media(...)->>'kind'` is `notFound` (or is `ok` with the documented reason). Same for `private.can_read_published_media`.
Verify: Run 039 after the change.
Complexity: Small   Regression risk: Low
Related: TEST-004

TEST-004 | Medium | High | Confirmed
Title: get_public_article has no inactive owner, section, category or contributor tests
Where: supabase/tests/035_public_article_detail.test.sql (58 lines; zero inactive references)
Problem: 036, 040, 042, 044, 046, 047 and 049 each prove inactive owner and section exclusion. The detail projection, the highest-traffic anonymous RPC, only tests draft, archived, malformed, broken body and image link states. Its SQL has separate branches (`s.active`, `p.active`, `c.active`, contributor `p.active`, migration 20261112070000:28-49).
Path to failure: A refactor drops one `active` predicate; the article page then shows a hidden owner's name or a retired category, and no test fails.
Checked and not mitigated by: e2e public-article (stale; needs stack), Vitest (mocked).
Impact: Name or taxonomy of an inactive profile or section appears on a public page.
Fix: Add cases.
Test: pgTAP 035: set owner inactive, `kind` is `unavailable` and no `owner` key present; set section inactive, same; inactive category absent from `article.categories`; inactive contributor profile absent from credits; credit-only contributor appears as plain name with no slug.
Verify: Revert one predicate; the case fails.
Complexity: Small   Regression risk: Low
Related: TEST-003

TEST-005 | Medium | High | Confirmed
Title: Visibility fixtures set status with raw UPDATEs; real lifecycle functions and deletion are never run against public RPCs
Where: supabase/tests/035:53, 036:64-70, 040, 046:58-61 (direct `update public.articles set status=...`); supabase/tests/030_archived_deletion.test.sql (no public RPC calls); no public test names `review_requested_at`
Problem: Archive is simulated by an UPDATE. The real path (`transition_article`, `delete_archived_article`, return to draft, restore) also changes `archived_at`, `published_at`, review fields, search rows and media links. After `delete_archived_article` nothing asserts the public RPCs (detail, list, search, sitemap, suggestions, media) return nothing for that article. "Deleted" is covered only by the stale e2e public-search spec (e2e/public-search/public-search.spec.ts:151). In-review (draft with `review_requested_at` set, or returned with a review note) is never put through a public RPC.
Path to failure: A change to the delete or return function leaves a published row, a search row or a finalized media link visible.
Checked and not mitigated by: 070 and 067 exercise the lifecycle but call no public RPC.
Impact: Takedown correctness for the most sensitive state change.
Fix: Add one lifecycle-driven public visibility matrix.
Test: pgTAP `071_public_visibility_lifecycle`: publish via `publish_article`, assert visible in detail, list, search, suggestions, sitemap, homepage, media; then for each of {submit_for_review of a published copy is not possible so test: return a published article to draft, archive, restore, archive then `delete_archived_article`} assert `notFound` or absent in every RPC; after restore assert it reappears.
Verify: Run the new file on a cleared database.
Complexity: Medium   Regression risk: Low
Related: TEST-008

TEST-006 | Medium | High | Confirmed
Title: Backdated publication dates are not tested on any public surface
Where: supabase/tests/070_publication_date.test.sql:70-95 (asserts `published_at` only); supabase/tests/036, 040, 046, 047 (no `publication_date`)
Problem: Publishing with a past date sets `published_at` to noon Eastern of that day (migration 20261121010000: published_at_for). No test checks that list, homepage latest and lead fallback, search and sitemap order backdated stories by that timestamp, that cursors stay stable when a backdated story is published after a cursor was issued, or that sitemap `lastmod` equals the backdated time.
Path to failure: A backdated story lands in the middle of a paginated archive after a reader holds a cursor; or sorts ahead of newer stories; or sitemap lastmod claims a date the article never had. Also date input has no lower bound (`publication_date_allowed` only rejects the future), so `0001-01-01` is accepted and untested.
Checked and not mitigated by: Existing cursor tests insert fixed timestamps only.
Impact: Public ordering and SEO dates wrong, or an archive page that skips or repeats an item.
Fix: Tests only.
Test: pgTAP: publish three stories, one with `publicationDate` two months back; `list_public_articles(...)` items order is by `published_at` descending with the backdated one last; a cursor taken before publishing it neither repeats nor drops any item (extends 036:66-70); `list_public_sitemap_articles` `publishedAt` for it is `YYYY-MM-DDT16:00:00` or `17:00:00` UTC; add a boundary case for a very old date (decide a floor, assert `invalid_input` below it).
Verify: Change `published_at_for` to now(); the ordering case fails.
Complexity: Small   Regression risk: Low
Related: TEST-007

TEST-007 | Medium | Medium | Probable
Title: Displayed article date uses UTC, while the publication date is defined in Eastern time; no test pins either
Where: src/frontend/features/reader/components/article-header/article-header.tsx:44-47 (`timeZone: "UTC"`), also preview-meta.tsx:7, home-hero.tsx:8, home-latest.tsx:8; src/app/(public)/articles/[slug]/page.test.tsx:145 (asserts only the `datetime` attribute)
Problem: A story published at 9 pm Eastern has a UTC time on the next calendar day, so the byline reads the next day. Backdated stories at noon Eastern read correctly, so the two paths disagree. No test uses an evening-Eastern or midnight-UTC timestamp.
Path to failure: Editor publishes at 21:00 Eastern; the page shows tomorrow's date; the backdated date shown in the editor differs from the public page for late publishes.
Checked and not mitigated by: Component tests use midday-ish UTC fixtures only.
Impact: Visible wrong dates; confusion with the new editor date field. May be an accepted limitation; no ADR found.
Fix: Decide the display zone (Eastern, matching `publication-date.ts`) and apply it in one shared formatter.
Test: Vitest on article-header: `publishedAt="2026-11-10T02:30:00.000000Z"` renders "November 9, 2026"; `"2026-01-15T17:00:00.000000Z"` renders "January 15, 2026".
Verify: Run the tests with `TZ` set to a non-UTC value to prove independence.
Complexity: Small   Regression risk: Low
Related: TEST-006

TEST-008 | Medium | High | Confirmed
Title: Stale e2e suites remove the only end-to-end proof for several public flows
Where: DEFERRED.md row "CI browser suite is red"; e2e/public-search/public-search.spec.ts:170 (resource 404 without JavaScript), e2e/public-authors/public-authors.spec.ts:75 (guest credits), e2e/admin-homepage, e2e/article-lifecycle, e2e/published-edit
Problem: Public flows with no other layer covering them: (1) archived, deleted and missing resource 404 status with recovery, no JS; (2) one-off credits plain text and credit-only names never becoming author pages through the real stack; (3) homepage curation reaching the public homepage (admin-homepage); (4) published edit and archive reaching the public page and metadata (published-edit, article-lifecycle); (5) the mobile layout and keyboard flows. pgTAP covers the data, Vitest covers the render with mocks, so the HTTP status of a real 404 and cache headers on real pages are unproven.
Path to failure: A change makes archived pages return 200 with a "not found" body, or renders stale cached public pages after archive; no gate catches it.
Checked and not mitigated by: `export const dynamic = "force-dynamic"` in the public layout (app/(public)/layout.tsx:5) helps, but nothing asserts it per route.
Impact: Takedown regressions reach production while CI is already red, so the signal is ignored.
Fix: Repair the specs in priority: public-search 404, public-authors credits, admin-homepage, published-edit. Keep the red suite from hiding new failures by splitting the public specs into their own required job.
Test: Playwright: after `archive`, `GET /articles/{slug}` returns status 404 with `Cache-Control` not public; `/sitemap.xml` no longer lists it; `/search?q=` does not return it.
Verify: Run `pnpm test:e2e -g public` on a fresh stack.
Complexity: Large   Regression risk: Low
Related: TEST-005

TEST-009 | Medium | High | Confirmed
Title: Suggestions route success caching and security headers are unasserted
Where: src/app/api/public/search/suggestions/route.ts:36 (`public, max-age=30, s-maxage=30`), route.test.ts:15-46
Problem: The only route that sends a public cache header on search results has no test for it. The 200 test checks body only; 400 and 503 checks status only (no-store asserted just for 429); `X-Content-Type-Options` never asserted. A cached 30-second CDN copy also outlives an archive by up to 30 seconds, undocumented.
Path to failure: Someone changes the header or removes no-store on errors; a CDN caches a 429 or 503 for every user.
Checked and not mitigated by: pgTAP covers SQL no-store only.
Impact: Shared-cache poisoning of search errors; a wrong TTL on takedown.
Fix: Tests only.
Test: Vitest: 200 has `cache-control` equal to `public, max-age=30, s-maxage=30` and `x-content-type-options` nosniff; 400 and 503 have `private, no-store`; request with `q` repeated (`?q=a&q=b`) and an oversized or empty `q` makes no unbounded call (backend called with first value, or not at all).
Verify: Run the route test.
Complexity: Small   Regression risk: Low
Related: none

TEST-010 | Medium | Medium | Probable
Title: Search matching is not tested with Unicode letters, tsquery operators or boundary lengths through the RPCs
Where: supabase/tests/046:4-13 (normalizer only plus `!!!`), 043:33 (one `naïve` lexeme), 061:33-35 (percent and underscore only); src/shared/reader/public-search/public-search.test.ts
Problem: The normaliser is tested directly. The RPCs are not given: accents and case folding ("naive" vs "naïve", "ß", Turkish dotted I), non-Latin scripts, emoji and non-BMP characters, tsquery or LIKE metacharacters (`&`, `|`, `!`, `<->`, `:*`, quotes, backslash, parentheses), exactly 160 code points, exactly 8 distinct words, and a query that is all stop-punctuation after normalisation. Server and TypeScript length both count code points, but only the TS side has a length test with emoji.
Path to failure: A query such as `a & (b` or `foo:*` reaches a `to_tsquery` or ILIKE path and raises a database error, which the route turns into 503 "unavailable" for that reader, or returns surprising matches.
Checked and not mitigated by: 061's percent test shows literal handling for suggestions only; search rows matched by lexeme arrays (043) suggest no tsquery, so likely safe, but unproven.
Impact: Error responses and uneven results for non-English names (a student paper will have them).
Fix: Tests only.
Test: pgTAP: for each of `'a & b'`, `'foo:*'`, `'"quoted"'`, `'a\\b'`, `'(x'`, `'😀 story'`, `'Zoë'`: `search_public_articles(q)->>'kind'` is `ok` or `invalid`, never an exception; searching `zoe` matches a title containing `Zoë` only if that is the documented rule (pin it); 160 code points of emoji is `ok`, 161 is `invalid`; same set for `suggest_public_articles`.
Verify: Run 046 and 061.
Complexity: Small   Regression risk: Low
Related: none

TEST-011 | Medium | Medium | Probable
Title: Pagination edge cases in the page layer are mock-only
Where: src/app/(public)/authors/[slug]/page.test.tsx:44, tags/[slug]/page.test.tsx:39, sections/archive-routes.test.tsx:53, search/page.test.tsx:17
Problem: Page tests assert the cursor is passed through; none render or assert the real "next page" and "previous" links when the cursor is the last item, a repeated `cursor` parameter, a cursor from another scope, an empty last page after a takedown (pgTAP 036:66 proves SQL returns an empty page), or search cursor plus changed `q`. Search page tests cover `<script>` text and one error state.
Path to failure: Reader on a stale next link gets a blank page with no way back; or repeated `?cursor=` is read as an array and throws.
Checked and not mitigated by: backend article-list.test.ts rejects bad cursors before the RPC; this is the render layer only.
Impact: Dead-end archive pages after content changes.
Fix: Tests only.
Test: Vitest per route: `searchParams {cursor:["a","b"]}` renders the invalid-cursor state with noindex; empty page with a valid cursor renders a link back to the first page, not an empty grid with no navigation; `q` with 161 characters keeps the box value bounded and shows the invalid message.
Verify: Run the page tests.
Complexity: Small   Regression risk: Low
Related: none

TEST-012 | Low | High | Confirmed
Title: Route error boundaries other than the article's are untested
Where: src/app/(public)/{authors/[slug],tags/[slug],sections/[sectionSlug],letters}/error.tsx and not-found.tsx; only articles/[slug]/page.test.tsx:181 renders an error and not-found pair; no test for src/app/(public)/not-found.tsx, src/app/(home)/not-found.tsx or letters pages
Problem: Six error boundaries and the global 404 render without a test that they show recovery search, avoid leaking `error.message`, and keep noindex.
Path to failure: An error boundary prints the raw error text or lacks a reset control.
Checked and not mitigated by: e2e route-skeleton spec (stale risk, needs stack).
Impact: Minor; error text leak is the real risk.
Fix: Tests only.
Test: Vitest table test over each `error.tsx`: render with `new Error("db password")`; expect text absent and a retry button present; each `not-found.tsx` renders a search form and link home.
Verify: Run the tests.
Complexity: Small   Regression risk: Low
Related: none

TEST-013 | Low | Medium | Confirmed
Title: Metadata tests cover no structured data and no publication-date effect
Where: src/backend/reader/public-metadata/article-metadata.test.ts:13,62; src/backend/reader/public-metadata/public-metadata.ts:156
Problem: The code sets `publishedTime` but no `modifiedTime`, and there is no JSON-LD anywhere in `src` (checked by search). The test pins `publishedTime` to the fixture with six-digit microseconds only; it does not assert a backdated story reports the backdated time, nor that draft or archived states produce noindex through the real page (page.test.tsx:87 mocks the not-found result).
Path to failure: Backdated or restored articles report inconsistent dates between metadata, the page and the sitemap with no test noticing.
Checked and not mitigated by: e2e public-metadata spec (not named stale, needs stack).
Impact: SEO correctness only.
Fix: Tests only; add structured data only if the product wants it (not in scope here).
Test: Vitest: metadata `openGraph.publishedTime` equals the sitemap `lastModified` string for the same article fixture; unavailable result gives `robots: {index:false}`.
Verify: Run the metadata tests.
Complexity: Small   Regression risk: Low
Related: TEST-006

Handoffs
- Security: the search, suggestion and sitemap budgets are global sequences (046:74-75, 047:119-120); one anonymous client can spend all 120 search tickets per minute for every reader. Confirm this is accepted (ADR) and whether a per-client edge limit exists.
- Security: Storage policy `article_media_published_read` lets anon read any published article's media directly through the Storage API regardless of owner or section state (migration 20261109050000), see TEST-003.
- Database: `publication_date_allowed` has no lower bound (migration 20261121010000:12-15); a year 0001 date is accepted.

Decision challenges
- None.

Examined with no findings
- Draft and archived exclusion through each public RPC (035, 036, 040-042, 044, 046, 047, 049, 061): covered in pgTAP with real rows; only in-review and deleted are missing (TEST-005).
- Account-less credits and inactive profiles in lists, author archives, sitemap authors and search: covered (042:41-44, 047:99-104, 044:37, 064:43,70).
- Cursor and pagination SQL: microsecond precision, tie-break, cross-filter, forged, partial and oversized cursors, archive between pages: covered (036, 046, 047).
- Rate limits: window, rollover, clock regression, rollback, invalid requests spending no tickets: covered in depth (046:67-94, 047:113-124).
- Hostile body rendering: javascript and data hrefs, unknown nodes, cyclic and deep documents, SQL and TS validator parity through draft-cases.json: covered (article-body.test.tsx, draft-contract).
- Sitemap exclusions and XML escaping, fail-closed above the URL limit: covered (047, public-sitemap.test.ts, route.test.ts).
- Media route cache and error headers, HEAD parity, corrupted bytes: covered (media route.test.ts, public-media.test.ts); profile photo for credit-only and inactive profiles: covered (064).
- robots rules: covered (robots.test.ts).

Not examined
- Playwright specs beyond reading names (not run; stack unavailable); (home) page tests beyond names; letters and about content pages; src/frontend/features/reader components beyond file inventory; public-site-navigation backend test body; supabase/tests 041 and 048-058 beyond keyword searches.

Top five
1. TEST-001 SQL-to-schema contract suite
2. TEST-005 lifecycle-driven visibility matrix including deletion and in-review
3. TEST-002 search scripts into CI
4. TEST-004 detail projection inactive cases
5. TEST-006 backdated ordering and cursor stability
