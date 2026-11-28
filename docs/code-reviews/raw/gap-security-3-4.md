# Security review: areas 3 (lifecycle and drafts) and 4 (editor input handling)

Code root: /private/tmp/the-gavel-uiux (read-only). Prefix SEC-. Prior IDs referenced: C-xx (COMBINED-REVIEW-REPORT.md), D-xx (AREAS-6-9-12-REPORT.md). Nothing was executed; claims needing a database or browser are labeled.

SEC-001 | High | High | Confirmed
Title: One long-emoji title or note makes the review queue, My articles list, admin list and the article's own editor page throw for everyone
Where: src/backend/articles/review-queue/review-queue.ts:24 (`title: z.string().max(240)`, whole array `.parse`); src/backend/articles/draft-queries/draft-queries.ts:59,69,122,231; src/backend/articles/admin-article-queries/admin-article-queries.ts:51; src/backend/homepage/homepage-curation/homepage-curation.ts:10. Write side: src/shared/articles/draft-contract/draft-contract.ts:~118 (`scalar` uses `Array.from(value).length`), SQL `articles_title_check` (`char_length(title) between 1 and 240`).
Problem: Writes count code points (240 allowed); the dashboard readers count UTF-16 units via zod `.max(240)` / `.max(500)`. A title of 121 to 240 astral characters (emoji, CJK extension B, math letters) is accepted by the browser check, the server action, and SQL, then fails every dashboard parse. The public side already handles this (public-article.ts:17 comment: "char_length counts Unicode code points").
Path to failure: Author types or pastes about 130 emoji into the title (no maxLength on the input; draft-metadata-fields.tsx), saves, submits. `getReviewQueue` does `z.array(row).max(100).parse(data)`: one bad row throws "Unable to load the review queue." for every editor and administrator. The article's editor page and the author's list throw the same way, so the offending article cannot be opened to fix or return it. Same for a return note over 500 UTF-16 units written by direct RPC (server action schema is stricter, so only direct RPC reaches it).
Checked and not mitigated by: SQL accepts it; TS write checks accept it; no try/catch per row; no maxLength on inputs; no test for astral titles found.
Impact: Any member can take down the editorial queue and admin article list (cross-user denial of service) until a database edit; also accidental.
Fix: Reuse the public code-point helper (`Array.from(v).length <= max`) in the five dashboard schemas and the review note; parse list rows per row so one bad row is skipped, not fatal.
Test: Vitest: `getReviewQueue` and `getMyArticlesPage` accept a 240-code-point emoji title; pgTAP/e2e: save a 240-emoji title then load /dashboard/review.
Verify: Needs runtime check to demonstrate: seed a title of 130 "😀", submit, open /dashboard/review as an editor.
Complexity: Small   Regression risk: Low
Related: C-26 (schemas not parsed against real RPC output)

SEC-002 | Medium | High | Confirmed
Title: Full 1 MiB draft validation runs before the per-actor rate limit and on every replay
Where: supabase/migrations/20261121010000_publication_date.sql:174,257,366 (`checked := private.check_draft_input(p_draft)`) versus :197,284,381 (`consume_draft_attempt`); legacy second validation at :177-178 and :262-263 when `p_draft ? 'slug'`.
Problem: `create_article_draft`, `save_article_draft`, `save_published_article` validate the whole payload (up to 1.1 MB, 5000 nodes, up to 5000 link checks in plpgsql) first; only later do they spend one of 30 attempts per minute. A receipt replay (same request id and payload) returns before `consume_draft_attempt`, so replays are unmetered. Invalid payloads never reach the budget until after validation.
Path to failure: A member calls the RPC directly (PostgREST with their own session; the server action is not a gate) in a loop with maximal, deliberately invalid or replayed 1 MiB bodies. Each call costs a validator pass (twice with a `slug` key plus a receipt) while holding the actor lock.
Checked and not mitigated by: the action only does the same checks; Next body limit (next.config.ts:47, 4 MiB) is above the contract; actor row lock serializes one user's calls but not across users.
Impact: CPU and connection pressure from one authenticated account; bounded by serialization per actor, so Medium not High.
Fix: Cheap size gate first (`octet_length(p_draft::text) > 1100000` then return invalid without validation, and check the size limit before parsing nested structure); charge the attempt before the full validation, or add a separate cheap invalid-input counter. Add a platform request-size limit on the API.
Test: pgTAP: 31 oversized or invalid calls in a minute return `rate_limited` by the 31st.
Verify: Needs runtime check: time `check_draft_input` on a 1 MiB, 5000-link document (EXPLAIN ANALYZE or `\timing`).
Complexity: Small   Regression risk: Medium (changes error precedence tests rely on)
Related: C-20, C-21

SEC-003 | Medium | Medium | Confirmed
Title: One author can write about 30 MiB to 60 MiB of permanent revision snapshots per minute
Where: supabase/migrations/20261121010000_publication_date.sql:332-333 (revision insert on every changed save), :512-ish (every transition); supabase/migrations/20261021040000_content_history.sql:2 (snapshot cap 2 MiB, no retention).
Problem: Each changed save inserts a full snapshot (up to 2 MiB) plus a receipt row and an audit row, permanently; the only limit is 30 attempts per actor per minute.
Path to failure: A member alternates one character in a near-1 MiB body 30 times a minute (requests ids fresh each time): about 30 to 60 MiB per minute, 40 to 80 GB per day, from a single account; no per-article, per-day or total quota.
Checked and not mitigated by: rate limit is per minute only; no revision count cap; no retention job (C-18 notes no retention but not the abuse rate); receipts have no cleanup.
Impact: Database storage and backup growth, hosted-plan exhaustion for the whole newsroom.
Fix: Coalesce revisions (skip if the previous revision is under N minutes old by the same actor on the same status), cap revisions per article, add retention; add a daily draft-write quota per actor.
Test: pgTAP: 40 changed saves in a minute create at most the coalesced number of revisions.
Verify: Needs runtime check: loop saves and read `pg_total_relation_size('public.article_revisions')`.
Complexity: Medium   Regression risk: Medium
Related: C-18

SEC-004 | Medium | Medium | Probable
Title: No cap on drafts per author, and slug allocation probes linearly under one global lock
Where: supabase/migrations/20261107040000_archived_deletion_no_media.sql:9-23 (`allocate_article_slug`: `pg_advisory_xact_lock(72300320261102)`, loop 1..10000 with two lookups each); create at 20261121010000_publication_date.sql:208.
Problem: Creating drafts is limited only by 30 per minute per actor. Every create and every save takes the same global advisory lock, held to commit, and walks `slug`, `slug-2`, ... until free.
Path to failure: An author creates thousands of drafts titled "Editorial" (about 5.5 hours at the rate limit for 10,000): each new create does n probes under the global lock, slowing every author's create and save, and finally returns `unavailable` for that title base for everyone (slug squatting). Also unbounded `articles`, revisions, audit rows per author.
Checked and not mitigated by: rate limit is only per minute; no per-author open-draft cap; the slug is not unique-checked in a single indexed query.
Impact: Newsroom-wide slowdown and a title-based denial of service by one member; bounded by 10,000 probes.
Fix: Per-author cap on open drafts (for example 100); allocate with a single `like 'base%'` max-suffix query or a random suffix on the second collision; take the slug lock only when the title changes (C-17).
Test: pgTAP: the 101st open draft returns a stable code; slug allocation for 500 duplicate titles stays under a probe budget.
Verify: Needs runtime check: create 2000 same-titled drafts and time the last create.
Complexity: Medium   Regression risk: Medium
Related: C-17, D-08

SEC-005 | Low | Medium | Needs runtime check
Title: SQL and TypeScript disagree on which Unicode spaces are rejected in links and edge whitespace
Where: src/shared/articles/draft-contract/draft-link.ts:2-3 (comment claims "Same whitespace/control set as the SQL validator") versus supabase/migrations/20261022000000_draft_validation.sql:10-12 (`p_href ~ '[[:space:][:cntrl:]]'`); edge trim: draft-contract.ts `EDGE_SPACE` versus SQL `~ '(^[[:space:]]|[[:space:]]$)'` (also alt and caption at 20261103020400_body_image_validator_predicates.sql:~30).
Problem: POSIX classes in Postgres depend on the database locale and omit some code points the TypeScript set includes (for example U+00A0, U+202F, U+2007 are not spaces to glibc `iswspace`). The TS reader (`isValidDraftDocument`) is stricter than the SQL writer.
Path to failure: A member calls the RPC directly with a link whose path contains U+00A0, or an alt text ending in U+00A0. SQL stores it; every TS render (editor, reader, search extraction in TS paths) treats the body as invalid: editor shows unsupported content and the public page shows "Article content is unavailable." Publish passes SQL checks (transition re-runs the SQL validator only).
Checked and not mitigated by: the server action's TS check would reject it, but the RPC is directly callable; a shared case file exists (draft-cases.json) but I did not find a case for these code points.
Impact: A member can make their own article unreadable (and, if an editor publishes it, a published page unavailable); no data exposure.
Fix: Make SQL explicit: reject `[\u0000- \u007f-   -     　﻿]` with a character-class list rather than POSIX classes; add the same list to the edge-space checks.
Test: shared `draft-cases.json` rows for U+00A0, U+2007, U+202F, U+0085 in link paths and at alt/caption/title edges, asserted in both Vitest and pgTAP.
Verify: Needs runtime check: `select private.is_valid_draft_link('https://a.com/'||chr(160))` on the target database; expect false.
Complexity: Small   Regression risk: Low
Related: C-20

SEC-006 | Low | Medium | Probable
Title: Free text allows control characters and bidirectional overrides (title, alt, caption, link text, return note)
Where: src/shared/articles/draft-contract/draft-contract.ts (`scalar`, text node check), supabase/migrations/20261121010000_publication_date.sql check_draft_input; article-body.tsx renders text and alt as is; return note: 20261121010000_publication_date.sql:453 (`btrim` only strips spaces), articles.review_note check at 20261119020000_editor_role_review.sql:8-9.
Problem: Only leading and trailing whitespace is checked. U+202E (right-to-left override), zero-width characters and C0 controls other than NUL are accepted and shown to readers, editors and authors. React escapes markup, so this is spoofing, not script injection.
Path to failure: A title or return note with U+202E reverses the displayed text; link text can show one domain while the href goes elsewhere (inherent to links; bidi makes it harder to spot).
Checked and not mitigated by: React escaping (prevents XSS only).
Impact: Spoofing in the review queue, bylines, notes; low.
Fix: Reject `[[:cntrl:]]` except newline in notes, and the bidi controls U+202A-202E, U+2066-2069 in title, excerpt, alt, caption, note, and text nodes, in both layers.
Test: shared draft cases for U+202E in title, alt, text, note.
Verify: save a title containing U+202E; expect `invalid_input`.
Complexity: Small   Regression risk: Low
Related: SEC-005

SEC-007 | Low | Medium | Confirmed
Title: Publication date has no lower bound and the publish step does not show the chosen date
Where: src/shared/articles/publication-date/publication-date.ts:25-35 (`isCalendarDate` accepts year 0000 to 9999; only the future is refused); supabase/migrations/20261121010000_publication_date.sql:12-15 (`publication_date_allowed` checks only `<= today`) and :19-26 (`published_at_for` sets noon Eastern of that date).
Problem: A date such as 0001-01-01 or 1900-01-01 is accepted, becomes `published_at`, and then drives list order, sitemap, and the byline. `0000-01-01` passes the TS check but SQL rejects it as a generic `invalid_input`, so the message "Enter a valid date" is wrong there.
Path to failure: An author sets an old date on a draft; an editor who publishes without opening the field publishes a backdated article. Which article date readers see is attacker-chosen within the allowed set.
Checked and not mitigated by: editors can see the field in the editor; no confirm step names the date.
Impact: Misleading dates, ordering games; no injection (the value is regex-checked, cast to `date`, and re-formatted by `to_char`).
Fix: Add a floor (for example 2000-01-01) in both layers and show the date in the publish confirmation.
Test: Vitest and pgTAP: 1999-12-31 rejected; 2000-01-01 accepted.
Verify: save a draft with 0001-01-01; expect `invalid_input`.
Complexity: Small   Regression risk: Low
Related: C-05, C-06

SEC-008 | Informational | Medium | Confirmed
Title: Links may point to plain http, loopback and private IP literals, and carry no `ugc` token
Where: src/shared/articles/draft-contract/draft-link.ts:5-45; supabase/migrations/20261022000000_draft_validation.sql:20-45; rendered at src/frontend/components/article-body/article-body.tsx:~48 (`rel="noopener noreferrer nofollow"`, `target="_blank"`).
Problem: The allowlist is http and https with a strict host grammar, which blocks `javascript:` and `data:`, userinfo, backslashes and legacy numeric hosts. It does allow `http://localhost`, `http://10.0.0.1`, and `[::1]`. Nothing in the server fetches these links (no SSRF path found).
Impact: Phishing-grade only (editors review before publishing). Informational.
Fix: Optional: reject http on publish, reject private and loopback ranges, add `ugc`.
Test: link cases for `http://127.0.0.1`, `http://[::1]/`.
Verify: n/a
Complexity: Small   Regression risk: Low

## Handoffs
- Direct RPC callability of the draft and lifecycle functions makes every TypeScript check advisory; keep SQL as the authority (all new rules in this report need a SQL change, not only TS).
- Review notes exist only as draft metadata cleared on submit; no separate disclosure issue found. A public-side parity check for `created` dates after SEC-007 belongs to the public-reader lens (C-05).
- `next.config.ts:47` sets server action body limit to 4 MiB, above the 1.1 MB contract; harmless given bounded walkers, but align it (performance lens).

## Decision challenges
None.

## Examined with no findings
- XSS in stored rich text: no `dangerouslySetInnerHTML` or `innerHTML` anywhere under src/; the reader renders text and attributes through React; links get `target=_blank` with `noopener noreferrer nofollow`; image `src` is rebuilt from validated uuids, never from stored values (article-body.tsx `validImage`); editor image node view uses `textContent` and uuid-checked ids; `parseHTML` returns no rules for images; link paste uses `isAllowedUri` with the strict validator and `linkOnPaste/autolink` are off. Deep read.
- Grammar parity of the node allowlist (doc, paragraph, heading 2 to 3, blockquote, lists, listItem, text, hardBreak, image with version 2; marks bold, italic, link; depth 16; 5000 nodes; 1 MiB; 3 marks; key sets): SQL and TypeScript match line by line except SEC-005. Deep read.
- Server actions (draft-actions.ts, article-lifecycle-actions.ts): strict zod commands, errors map to fixed codes (no SQL text or ids leak), Next default same-origin check for actions (no `allowedOrigins` override), request ids client generated with `crypto.randomUUID`, receipts keyed by (actor, request id) so one user cannot collide with another. Normal read.
- Review note rendering: plain React text, 500 limit and check constraint; return requires reviewer mode. Normal read (only length-unit mismatch, folded into SEC-001).
- Deletion and restore: `delete_archived_article` is administrator-only, archived-only, deletes revisions and body image links in the same transaction and retires the slug; restore re-checks administrator in both layers. Normal read.
- Revision snapshots: select granted only on non-actor columns to authenticated, policy uses `can_read_article`, which follows the article authority predicate; no reader beyond the article's authorized readers; hard delete removes them. Normal read.
- Query string building: `.or(...)` filter in draft-queries.ts uses a cursor validated by strict timestamp and uuid grammars; title search is limited by `searchSchema`. Normal read.
- Rate limit scope: `draft_write_limits` is per actor, so one author cannot consume another's draft budget.

## Not examined
Playwright and pgTAP behavior (no execution); media upload quotas (earlier reviews); tag and one-off credit caps (D-08); public detail rendering performance (C-25); the hosted PostgREST request body limit.

## Top five
1. SEC-001 review queue and lists break on astral-character titles
2. SEC-003 unbounded revision storage per author
3. SEC-002 validation runs before the rate limit
4. SEC-004 no draft cap with global slug lock probing
5. SEC-005 SQL and TypeScript space-set mismatch
