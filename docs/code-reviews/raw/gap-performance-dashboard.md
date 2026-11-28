# Gap review: performance lens on the dashboard

Code root: /private/tmp/the-gavel-uiux (read-only). Not repeated: PERF items in COMBINED-REVIEW-REPORT.md (C-22 to C-25), S2-12 (staff list_staff), D-25 audit search index (DEFERRED), media ledger re-sweep (DEFERRED). No build or database was run; every "measure" line is a runtime check.

PERF-101 | High | High | Confirmed
Title: getCurrentAccess is not deduplicated; each call is 3 sequential network round trips and one editor open makes about 12 on its critical path
Where: src/backend/auth/access/access.ts:16-69 (no react `cache`), src/app/(dashboard)/dashboard/layout.tsx:14, articles/[id]/page.tsx:15, draft-queries.ts:126-130 (`reader()`), media-queries.ts:19
Problem: `getCurrentAccess` does `client.auth.getUser()` (a call to Supabase Auth, not local JWT verification), then `memberships`, then `rpc("current_profile")`. Nothing memoizes it per request (`cache` from react is used only in src/backend/public-*; `rg` finds no use for access).
Path to failure: Editor open: layout (3, runs beside the page) + page `requireActiveMembership` (3) + `getDraftEditorData` -> `reader()` (3) + article select (1) + options (1 plus tag/profile pages) + `getArticleMainImage` -> `requireActiveMembership` (3) + select (1). The page's own chain is about 12 sequential calls before first byte. Other pages: My articles 9 (layout, page, `getMyArticlesPage`); admin homepage about 15 (layout, page, `getAdminHomepageCuration`, `listHomepageStoriesAction` -> `getCurrentAccess`, then `getAdminArticlesPage` -> `adminReader`); `reviewDraftAction` (conflict reload) checks access twice (draft-reload-action.ts:17 then `getDraftEditorData`).
Checked and not mitigated by: the proxy only calls `getClaims()` (backend/infrastructure/supabase/proxy/proxy.ts:46) and does not share its result with the server components.
Impact: every dashboard navigation pays roughly 3 to 12 avoidable sequential round trips to Auth and Postgres (about 20 to 60 ms each from Vercel, so 0.2 to 0.7 s per editor open); extra Auth rate and Supabase request volume.
Fix: wrap `getCurrentAccess` in `cache()` from react (same pattern as public-homepage.ts) so layout, page and readers in one request share one result; pass `access` into `getDraftEditorData` or rely on the cache. Cache is per request, so there is no staleness or cross-user risk.
Test: unit test that two `requireActiveMembership()` calls in one request call `auth.getUser` once.
Verify: count Supabase requests (Auth plus PostgREST logs) for one GET of /dashboard/articles/<id>; expect about 12 fewer. Also Server-Timing or Vercel function duration before and after.
Complexity: Small   Regression risk: Low (server actions each get their own request scope, so a stale result cannot leak across actions)
Related: PERF-105, PERF-108, PERF-109

PERF-102 | Medium | Medium | Needs runtime check
Title: Every save runs `revalidatePath` on the page being edited, which likely re-renders the whole editor load inside the action response
Where: src/backend/articles/draft-actions/draft-actions.ts:23-24 (called from lines 69, 93 and the create/lifecycle actions)
Problem: `revalidatePath("/dashboard")` and ``revalidatePath(`/dashboard/articles/${id}`)`` after `save_article_draft`. In a server action, revalidating the currently displayed route makes Next render that route again and return the RSC payload with the action result.
Path to failure: user presses Save -> action (access 3 calls, RPC) -> re-render of articles/[id]/page.tsx: about 12 more sequential calls, all tag and profile catalog pages (PERF-103), and the full RSC payload back to the browser. The client ignores it: DraftForm is keyed on `articleId:status` and holds its own state (draft-form.tsx; page.tsx key).
Checked and not mitigated by: the page is `connection()`-dynamic so there is no data cache to hit; `/dashboard` is not displayed but is still invalidated.
Impact: a save costs about 5 to 10 times the database work of the write itself, and the response size grows with tag and contributor counts.
Fix: drop the revalidate of the open article page (and of /dashboard, since the list is dynamic and not cached), or limit it to cases where the client navigates away; keep the explicit `router.refresh()` where the UI needs new server data (draft-form.tsx:206, lifecycle controls).
Test: action test that a successful save does not call `revalidatePath` for the current article path.
Verify: DevTools Network on Save: size of the action POST response and Supabase request count (expect one RPC plus access calls instead of about 15).
Complexity: Small   Regression risk: Medium (confirm nothing relies on the refreshed RSC, for example the version prop after save)
Related: PERF-101, PERF-103

PERF-103 | Medium | High | Confirmed
Title: Editor load reads the whole tag and active-profile catalogs through sequential OFFSET pages, ships them to the client, and repeats on every reload
Where: src/backend/articles/draft-options/draft-options.ts:27-39 (`readAll`), 49-74; used by draft-queries.ts:228 and draft-reload-action.ts
Problem: `readAll` fetches 500-row pages one after another (`await page(...)` in a loop) with `.order("name").order("id").range(...)`. Tags and active profiles are unbounded: authors create tags freely (`ensureTagAction`). All rows are then serialized into the RSC payload as `options` and rendered as a `<datalist>` (draft-taxonomy-fields.tsx:218-224). Contributor names are only needed for selected credits because the combobox already searches on the server (contributor-combobox.tsx:59-65). No (name, id) b-tree exists on tags (only `lower(name)` unique, migration 20261021000000), so every page sorts the table and deep OFFSET pages re-sort and discard rows.
Path to failure: with 5,000 tags, 10 sequential round trips plus 10 sorts on each editor open, conflict reload and (per PERF-102) save, and a payload of roughly 0.3 to 0.5 MB.
Checked and not mitigated by: Promise.all parallelizes the four catalogs but not the pages inside one catalog.
Impact: editor open time and RSC payload grow linearly with the tag and member count.
Fix: load only the names of tags and profiles the draft actually uses (`.in("id", draft.tagIds)`), and use a server typeahead for adding tags (as contributors do); if a full list must stay, fetch pages in parallel with keyset (`id > last`) and cap the datalist.
Test: query test that `loadDraftOptions` issues a bounded number of requests for 2,000 tags.
Verify: seed 5,000 tags; Network tab `?_rsc` size and TTFB for the editor route; EXPLAIN (ANALYZE) of the tag page query at offset 4500.
Complexity: Medium   Regression risk: Medium (duplicate-tag detection in addTag uses the loaded list; ensure_tag already handles duplicates server side)
Related: PERF-102, PERF-107

PERF-104 | Medium | Medium | Needs runtime check
Title: Row-level security on articles calls two security-definer functions per row, so searched and filtered dashboard lists scan with a high per-row cost
Where: supabase/migrations/20261021010000_content_articles.sql:64 (policy `using (private.can_read_article(id))`), 20261119020000_editor_role_review.sql:71-75, 20261111110000_identity_eligibility_consistency.sql:3-21; callers admin-article-queries.ts:156-167, draft-queries.ts:98-103
Problem: for each candidate row Postgres runs `can_read_article` -> `has_eligible_identity()` (auth.users lookup, regex, jsonb checks; no arguments but not hoisted into an InitPlan) and `article_authority` (articles lookup joined to memberships and profiles). `ILIKE` on title is not leakproof, so it runs after the policy and every scanned row pays the cost. `articles_updated_page_idx` (updated_at, id) orders the scan, but `status` and `title ILIKE '%x%'` are only filters, and there is no trigram index.
Path to failure: administrator searches a rare title fragment, or filters Archived when few rows match: the scan walks the whole table in updated_at order, paying about 6 index probes per row. My articles search is bounded by the owner index (articles_owner_profile_id_idx), so it is cheaper but pays the same per row.
Checked and not mitigated by: the limit stops the scan only once `pageSize + 1` rows match; none of the list queries is a security-definer RPC (the review queue and audit list are).
Impact: admin article list and homepage story library latency grows with total articles for selective searches.
Fix: change the policy to `(select private.has_eligible_identity()) and private.article_authority(...)` so the identity check runs once; or serve admin lists from a security-definer RPC like `list_review_articles`; add `pg_trgm` GIN on `lower(title)` only if EXPLAIN shows the search dominating.
Test: pgTAP plan test is not practical; add a seeded EXPLAIN check in a runbook instead.
Verify: seed 50,000 articles; `set local role authenticated` with admin JWT claims; `EXPLAIN (ANALYZE, BUFFERS)` for status=archived and for a rare ILIKE term, before and after.
Complexity: Medium   Regression risk: Medium (policy change needs the existing role pgTAP suites)
Related: PERF-106

PERF-105 | Low | High | Confirmed
Title: Main image is fetched after the options, in its own sequence with its own access check
Where: src/app/(dashboard)/dashboard/articles/[id]/page.tsx:92-98, src/backend/media/media-queries/media-queries.ts:15-26
Problem: `getArticleMainImage` runs after `getDraftEditorData` returns and repeats `requireActiveMembership` (3 calls) and one select.
Fix: start it with `getDraftEditorData` in `Promise.all` once `id` is validated (or embed `article_main_images` in the article select); with PERF-101 the extra access calls disappear. The result is only used when `kind === "editable"`, so the speculative read for other kinds is one cheap select.
Verify: Server-Timing or request count for the editor route.
Complexity: Small   Regression risk: Low
Related: PERF-101

PERF-106 | Low | Medium | Probable
Title: Review queue function has an OR branch with no usable index
Where: supabase/migrations/20261119020000_editor_role_review.sql:799-801 (`list_review_articles`), index at line 12
Problem: `where (status='draft' and review_requested_at is not null) or (status='published' and published_by_profile_id=actor_profile)`. The partial index `articles_review_queue_idx` covers only the first arm; `published_by_profile_id` has no index (checked all migrations), so the OR forces a sequential scan of articles on every review page view.
Impact: grows with total articles; editors and administrators open this page often.
Fix: add a partial index on (published_by_profile_id, published_at) where status='published', or write the function as two index-friendly selects joined by UNION ALL. Unbounded-sort note: `order by ... limit 100` over the whole matching set.
Verify: EXPLAIN (ANALYZE) of `select * from list_review_articles()` as an editor at 50,000 articles.
Complexity: Small   Regression risk: Low
Related: PERF-104

PERF-107 | Low | Medium | Probable
Title: Every keystroke re-renders the full form and rebuilds the tag datalist
Where: src/frontend/features/articles/components/draft-form/draft-form.tsx:107-117 (`currentOptions` new object each render), src/frontend/features/taxonomy/components/draft-taxonomy-fields/draft-taxonomy-fields.tsx:36-40, 218-224
Problem: any field change updates `command.draft` state, re-rendering DraftForm and DraftTaxonomyFields (no memo). Each render copies the tag list, filters it with `draft.tagIds.includes`, and creates one `<option>` element per tag. Body typing additionally runs `getJSON`, `fromEditorDocument` and a content key over the whole document (draft-editor.tsx:127-133, draft-save-state.ts:74-77).
Impact: input latency on large catalogs; not noticeable below a few hundred tags.
Fix: after PERF-103 the list is small; otherwise `useMemo` the datalist on (options.tags, draft.tagIds) and memo the taxonomy and contributor field components.
Verify: React Profiler commit time for a title keystroke with 3,000 tags; Chrome INP trace.
Complexity: Small   Regression risk: Low
Related: PERF-103

PERF-108 | Low | High | Confirmed
Title: Save and lifecycle actions run a 3-call access check before an RPC that re-verifies identity in SQL
Where: src/backend/articles/draft-actions/draft-actions.ts:64-67, 89-92, 41-44
Problem: `getCurrentAccess()` is used only as a gate (`access.status !== "active"`); `save_article_draft` already calls `private.lock_draft_actor()` and returns `forbidden`.
Impact: about 3 extra sequential calls (about 60 to 150 ms) on every save, create and publish.
Fix: drop the TypeScript gate and map the RPC's `forbidden`; or keep a cheap `getUser()` only. Trade-off: the TypeScript check is defense in depth that mirrors the SQL gate, so keep it if the owner wants a layered check and accept the cost.
Verify: request count and action duration per save.
Complexity: Small   Regression risk: Medium (security-adjacent; run the role tests)
Related: PERF-101

PERF-109 | Low | High | Confirmed
Title: Taxonomy and homepage pages issue duplicate or sequential reader calls
Where: src/app/(dashboard)/dashboard/admin/taxonomy/page.tsx:34-45 (second `listAdminTaxonomy` for sections runs after the first, each with its own access check), admin/homepage/page.tsx:22-34 (images lookup runs after both loaders), homepage-stories-action.ts:24-27 (access checked twice)
Fix: `Promise.all` the two taxonomy reads; with PERF-101 the repeated access checks vanish. The section list is at most 50 rows.
Verify: request count per page.
Complexity: Small   Regression risk: Low
Related: PERF-101

PERF-110 | Low | Medium | Probable
Title: Media cleanup status page runs four full counts over a ledger that only grows
Where: supabase/migrations/20261107040900_cleanup_admin_status.sql and 20261120010000_media_review_hardening.sql (get_media_cleanup_status: `count(*)` over private.media_cleanup_ledger three times and retired_article_ids twice)
Problem: three scans of the ledger per page view; the ledger is never pruned (see DEFERRED media item).
Impact: administrator-only page; only matters at tens of thousands of keys.
Fix: one scan with `count(*) filter (where ...)`.
Verify: EXPLAIN (ANALYZE) at 50,000 ledger rows.
Complexity: Small   Regression risk: Low

PERF-111 | Informational | Low | Probable
Title: Body editor chunk starts loading only after the form hydrates
Where: src/frontend/features/articles/components/draft-form/draft-form.tsx:40-44 (`dynamic(..., { ssr: false })`)
Problem: Tiptap is correctly split out, but its chunk is requested after DraftForm hydrates, so the body shows "Loading body editor" after a second network step. Not measured: bundle sizes need a build.
Fix: only if the analyzer shows a long gap: `<link rel="preload">` or call the import on first interaction/idle. No premature change.
Verify: `@next/bundle-analyzer`; Network waterfall of the editor route.
Complexity: Small   Regression risk: Low

## Handoffs
- Correctness: `list_review_articles` orders oldest first (`coalesce(review_requested_at, published_at)`) with `limit 100`, so an editor with more than 100 live items never sees the newest (20261119020000_editor_role_review.sql:801-802).
- Correctness: `auditActionSchema` (admin-audit.ts:15-22) and the SQL action whitelist omit article.submitted and article.returned; confirm those events cannot reach the list RPC.

## Examined with no findings
- My articles and admin list query shape: select excludes the `content` column, keyset cursor with (updated_at, id) matches `articles_updated_page_idx`, page size capped at 50 (medium depth).
- Admin audit RPC shape: bounded limit, partial index; search cost is the already-deferred D-25.
- Taxonomy RPC (`list_admin_taxonomy`): 21 to 51 rows, `exists` probes use existing indexes.
- Autosave and polling: none exist; saves are explicit. The only timer is the 200 ms contributor search debounce.
- Staff directory: skipped (S2-12).

## Not examined
Real bundle sizes (no build); article-media upload path and image processing memory (other lens); the story library search input behavior; article-row-actions and deletion UI weight.

## Top five
PERF-101, PERF-102, PERF-103, PERF-104, PERF-106
