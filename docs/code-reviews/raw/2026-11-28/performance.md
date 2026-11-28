# Raw report: performance-reviewer (2026-11-28, working tree on a05d5f2)

Condensed copy of the reviewer's final message. Read-only; no builds, queries or load.

- PERF-001 Medium, probable: resize gate (`createImageProcessingGate(2)`) returns 503 (no-store, Retry-After) instead of queueing; `<img>` does not retry, so cold `?w=` variants on a busy page show broken images (route.ts:11,45-48; processing-gate.ts). Fix: short queue (about 8, 2 s) or serve original; ETag from sha256 (re-opens C-24).
- PERF-002 Medium, probable: public search and typeahead lanes use `pg_try_advisory_xact_lock(1617, lane)` held until commit, so one query per lane at a time site-wide; global budget 80 search and 40 suggestions per minute (20261121130000_split_public_search_admission.sql:20-45). Needs runtime check.
- PERF-003 Medium, confirmed (measured in G09-DATABASE-SCALE.md): admin title search is a per-row regex scan, 6.7 to 13.6 s at 50k articles (admin-article-queries.ts:160-172). Growth risk, not present failure.
- PERF-004 Low, confirmed: public article page chains 3 to 5 sequential round trips (page.tsx:30-33, public-article.ts:101-102,119-135, article-context.ts:15-27).
- PERF-005 Low, probable: editor load reads full tag and active-profile catalogs on each open (draft-options.ts:41-76); D-28.
- PERF-006 Low, probable: "Load more" server action does a label lookup plus list RPC per click, no budget (archive-more-action.ts:25-55).
- PERF-007 Informational: every ReaderImage is a hydrated client component just to catch load errors.

Handoffs: suggestions route caches arbitrary `q` for 30 s (distinct CDN keys); hosted PostgREST statement_timeout decides whether PERF-003 shows as timeout; no timing test for is_valid_draft_document on a 5,000-node body.
Examined, fixed since last review: getCurrentAccess now `cache()`d; prefetch off everywhere.
Not examined: bundle sizes, EXPLAIN, dashboard curation and taxonomy queries, audit RPCs, draft-form render churn, SQL bodies of get_public_homepage/get_public_article/search RPCs.
