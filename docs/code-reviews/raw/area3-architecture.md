# Area 3 architecture review: article lifecycle and drafts (design view)

Code root: /private/tmp/the-gavel-uiux (eb2f6ff). Read-only. Prefix ARCH-. Static review only; nothing executed.
Latest definitions of create_article_draft, save_article_draft, save_published_article, check_draft_input, capture_draft_snapshot and private.transition_article all live in `20261121010000_publication_date.sql` (called PD below), so that file is the reference for "latest". article_authority latest is `20261120030000_editor_read_scope.sql`.

Overall: the latest definitions agree on authority, receipts, audit and revision rules. The weaknesses are structural: copied logic, a backfill with side effects, and unbounded write-only storage.

---

ARCH-001 | Medium | High | Confirmed
Title: Publication-date backfill rewrites updated_at on every published and archived article
Where: supabase/migrations/20261121010000_publication_date.sql:7-8; trigger at 20261021010000_content_articles.sql:34 (`articles_set_updated_at before update ... new.updated_at = now()`)
Problem: `update public.articles set publication_date = (published_at at time zone 'America/New_York')::date where published_at is not null;` is an ordinary UPDATE, so the before-update trigger stamps `updated_at = now()` on every such row. It is also a full rewrite of those rows in one statement.
Path to failure: apply the migration to a database with real articles. Every published and archived article gets the migration time as updated_at. The admin article list orders by updated_at (index in 20261111060200_admin_article_pagination_index.sql), so history order is lost. Later `result_updated_at` values in receipts no longer match the row. The backfill is also unnecessary: the docs and the code treat null as "the day it is published", and public queries read only published_at.
Checked and not mitigated by: no trigger exclusion, no `disable trigger`, and the public pages do not read publication_date (rg found no consumer outside the new draft code). The same backfill makes old clients mismatch: an older client sends no publicationDate, `stored_input` (PD:303, :394) now contains one, so `changed` is true. A no-op save from an old client therefore bumps the version, writes a revision and an audit row, and nulls the date.
Impact: lost "last edited" ordering for the whole archive; spurious versions and revisions during mixed-version rollout.
Fix: delete the backfill. Null already means "published_at day". If a backfill is wanted, wrap it in `alter table ... disable trigger articles_set_updated_at` / `enable trigger`.
Test: pgTAP: after migrating a row with published_at set, `updated_at` is unchanged and `publication_date` is null; saving the same content without publicationDate returns `changed=false`.
Verify: restore a copy of a populated database, compare `updated_at` before and after the migration.
Complexity: Small   Regression risk: Low (the migration is not on main yet; if already applied elsewhere, ship a forward migration that sets the column back to null where it equals the Eastern day of published_at)
Related: ARCH-002

ARCH-002 | Low | Medium | Confirmed
Title: Clearing a publication date does not restore the real publish time, contrary to the docs
Where: PD:19-27 (`published_at_for`), PD:413 (`published_at=private.published_at_for(...,published_at)`); docs/data-model.md:101, docs/api-contracts.md:209 ("null means the day it is published")
Problem: setting a past date overwrites `published_at` with noon Eastern of that day. Clearing the date later calls `published_at_for(null, published_at)`, which returns the already overwritten value. The original publish moment exists only in audit_events (`article.published`).
Path to failure: admin publishes an article, backdates it, then clears the date. The article keeps the backdated time while the form says "blank = the day it is published". Public listings, feeds and the sitemap lastmod all use published_at.
Checked and not mitigated by: no stored original publish time; the pgTAP file 070 was not run here.
Impact: silent loss of true publication time; docs promise otherwise.
Fix: when the date is cleared, set published_at from `select max(created_at) from public.audit_events where resource_id=p_article_id and action='article.published'`, or state in the docs that clearing keeps the current time.
Test: publish, backdate, clear, assert published_at equals the publish audit event time.
Verify: pgTAP 070 plus the new case.
Complexity: Small   Regression risk: Low
Related: ARCH-001

ARCH-003 | Medium | High | Confirmed
Title: Stored-input reconstruction and the write skeleton are copied across three function bodies; every field change means regenerating all of them
Where: PD:303-304 (save_article_draft), PD:394-397 (save_published_article), PD:502-505 (transition_article): the same hard-coded strip list `array['id','ownerProfileId','status','publishedAt','archivedAt','createdAt','updatedAt','editVersion','slug']`. The save bodies (PD:242-349 and :351-443) repeat actor lock, receipt replay, rate limit, version check, delete-and-reinsert of links, revision, audit and receipt.
Problem: `changed := stored_input <> draft` only works while the snapshot's article object, the strip list and `check_draft_input` output agree byte for byte. The publication-date change had to special-case `capture_draft_snapshot` ("only when set", PD:138) to keep that true. Any new article column added to the snapshot, or any new field in check_draft_input, silently makes `changed` always true (revision and version churn) or makes submit/publish fail with `invalid_input`, and nothing but pgTAP catches it. Already drifted: the draft save validates references and date before computing `changed`, the published save only when changed; the draft save handles `unique_violation` distinctly, the published save does not.
Impact: regression risk and review cost on every future article field (the PD migration replaced five functions to add one date).
Fix: add `private.stored_draft_input(p_article_id) returns jsonb` (strip list in one place, used by all three), and ideally one private write helper taking a mode ('draft' or 'published') so the two save functions share the skeleton. Do not rewrite now; do the helper before the next article field.
Test: pgTAP: for an article built through create, `private.stored_draft_input(id) = check_draft_input(original).value` for a draft with and without publicationDate.
Verify: existing pgTAP 070 and the concurrency suite still pass.
Complexity: Medium   Regression risk: Medium
Related: ARCH-009

ARCH-004 | Low | Medium | Probable
Title: Save replay uses 'edit' authority, transitions use 'replay'; a lost response can turn into not_found
Where: PD:276-277 and PD:374-375 (`private.article_authority(id,auth.uid(),'edit') for update` in the replay branch) versus PD:479-480 (transition uses mode 'replay'); mode defined at 20261120030000_editor_read_scope.sql (`when 'replay' then role in (administrator, editor) or owner`)
Problem: 'replay' exists to let a committed receipt be answered after the article moved on. The two save functions do not use it. Link not verified: whether the UI retries a save after the author's own submit in another tab.
Path to failure: author saves (commits), response lost, article is submitted from a second tab (edit now false for the author), the retry with the same request id gets `not_found` instead of the recorded success.
Checked and not mitigated by: the receipt is bound to the actor, so 'replay' leaks nothing the receipt does not already prove.
Impact: confusing failure after a successful write; low frequency.
Fix: use 'replay' in the two save replay branches.
Test: pgTAP: save, submit as owner, repeat the save request id, expect `replayed=true`.
Verify: that test.
Complexity: Small   Regression risk: Low

ARCH-005 | Medium | Medium | Probable
Title: Tag merge and a draft save can deadlock; merge has no deadlock handling
Where: supabase/migrations/20261116030000_taxonomy_create_and_tags.sql:124,136,139-141 (tags FOR UPDATE, then `insert into article_tags ... select article_id,p_target_id`, then delete); PD:290-297 (save takes `articles ... for update` then check_draft_references takes `tags ... for share`, 20261022010100_draft_write_guards.sql)
Problem: save order is actor, article, taxonomy. Merge order is advisory 07 and 12, tags, then article_tags rows. Inserting into article_tags makes a foreign-key key-share lock on the article row, which conflicts with the save's `FOR UPDATE`. Save waits for the source tag (held by merge); merge waits for the article (held by save). Draft saves never take the 07/12 advisory locks, so the advisory lock does not order them.
Path to failure: administrator merges tag A into B while an author saves an article tagged A. Postgres kills one after deadlock_timeout. Save is caught by the outer handler and returns `unavailable`. `manage_tag` only handles `unique_violation`, so the administrator gets an unhandled 40P01. Link not verified: not run against the concurrency suite (Needs runtime check).
Checked and not mitigated by: the concurrency suite lists no tag-merge case (names under scripts/draft-concurrency).
Impact: rare failed merge or lost save; self-heals on retry. Merge also changes a draft's tags without bumping edit_version, so the next save from the stale editor returns `invalid_input` with no explanation.
Fix: in merge, lock affected articles first in id order (`select 1 from articles where id in (select article_id from article_tags where tag_id=p_id) order by id for update`) before locking tags, matching the saves' article-then-taxonomy order; add `when deadlock_detected then return unavailable`.
Test: concurrency test: hold an open draft save on an article tagged A, run merge A into B, assert no 40P01 and a defined result for both.
Verify: `pnpm` concurrency suite for the new file (orchestrator to run).
Complexity: Medium   Regression risk: Medium

ARCH-006 | Medium | Medium | Probable
Title: Every draft create and save holds one global advisory lock for the rest of its transaction
Where: supabase/migrations/20261107040000_archived_deletion_no_media.sql:9-13 (`allocate_article_slug` does `pg_advisory_xact_lock(72300320261102)`); called at PD:204 (create) and PD:300 (save) on every call, even when the title did not change
Problem: the lock is transaction-scoped, taken after the article row lock and the reference locks, and held through snapshot capture, link rewrite, revision insert and audit. All authors' saves queue behind each other. The allocator also loops up to 10000 single-row queries under that lock.
Path to failure: several people save at once (a newsroom near deadline). Each save is a plpgsql transaction handling up to about 1 MB of JSON with two snapshot captures (PD:302, PD:328), so the serialized section is not short. Throughput was not measured.
Checked and not mitigated by: unique index `articles_slug_key` is the real guard and would make the lock unnecessary for unchanged titles. Delete order (07, actor, article, 02) is consistent with save order (actor, article, 02), so no deadlock here.
Impact: latency and lock waits that grow with concurrent editors; a wait inside save can also hit the statement timeout and surface as `unavailable`.
Fix: in save, skip the allocator when `draft->>'title' = current_article.title` (keep the slug). Optionally lock per slug base instead of globally.
Test: pgTAP: a save that does not change the title does not call the allocator (slug unchanged while a retired slug for the same base appears); concurrency timing test not needed.
Verify: `select count(*) from pg_locks` during a concurrent save pair in the concurrency suite shows no wait on the advisory key.
Complexity: Small   Regression risk: Low

ARCH-007 | Medium | High | Confirmed
Title: article_revisions is write-only, stores a full snapshot per version and per transition, and has no retention
Where: supabase/migrations/20261021040000_content_history.sql:2-12; inserts at PD:220, PD:327, PD:424, PD:531; trigger `capture_revision_main_image_ref` (20261103010000_media_removal.sql:13-26) fires per insert; the only delete is in delete_archived_article (20261107041300_lock_cleanup_readiness.sql:43)
Problem: each insert copies the whole article including body (bounded at 2 MB by a check; body input up to about 1.1 MB). Submit, return, archive and restore insert a full snapshot although content did not change (PD:531-532). No application code reads the table (only database types and test scripts reference it), so the growth buys nothing yet. The snapshot also omits `review_requested_at`, `review_note` and `published_by_profile_id` (PD:133-137), so history cannot reconstruct review state if a restore feature is ever built.
Path to failure: normal editing; row count is roughly saves plus transitions; manual saves only (no autosave, docs/testing.md:226), so growth is bounded by editor behavior, not by a cap.
Checked and not mitigated by: TOAST compression helps; there is no pruning, dedupe or size alert; the per-actor limit of 30 writes per minute allows about 43,000 per day per actor.
Impact: database size and backup growth, plus per-insert trigger cost, with no current benefit; blocks a decision about what history is for.
Fix: do not snapshot for transitions that leave content unchanged (store a small event row, audit_events already records it), or compare against the previous snapshot hash and skip duplicates. Decide a retention rule (keep last N plus every publish) before building a revision reader. Add the review fields to the snapshot only if restore is planned.
Test: pgTAP: submit then return adds no new full-snapshot row (or one row only if content changed).
Verify: `select count(*), sum(octet_length(snapshot::text)) from article_revisions` on a seeded run.
Complexity: Medium   Regression risk: Medium (tests count revisions; scripts/draft-concurrency expect them)

ARCH-008 | Low | High | Confirmed
Title: Draft write receipts are never cleaned up and are not indexed by time or article
Where: supabase/migrations/20261022010000_draft_write_state.sql:9-22 (primary key `(actor_user_id, request_id)` only; no `created_at` index; `article_id` has no foreign key); no migration deletes from `private.draft_write_receipts`
Problem: one row per save, transition or create, forever. Replay only matters for minutes to hours, yet the legacy-slug replay branch (PD:177-187) and every replay path assume the row is still there.
Impact: slow, unbounded growth (small rows, so low urgency); receipts for deleted articles stay (harmless but untidy).
Fix: add `create index on private.draft_write_receipts (created_at)` and a daily delete of rows older than about 30 days, in the existing cron-driven cleanup. Do the same decision for `taxonomy_write_receipts` and `article_deletion_receipts` (handoff).
Test: pgTAP: cleanup function deletes only rows older than the cutoff.
Verify: row count before and after on a seeded database.
Complexity: Small   Regression risk: Low

ARCH-009 | Low | High | Confirmed
Title: Rollout-compatibility code for the old `slug` payload is permanent and has no removal gate
Where: PD:47-52 (check_draft_input strips `slug`), PD:177-187 and PD:259-271 (legacy replay via `private.check_draft_input_with_slug`), supabase/migrations/20261102000000_generated_article_slug_rules.sql:4; docs/deployment.md:66 ("do not contract the old shape until ... a separate compatibility review approves")
Problem: the deployment note names the condition but no owner or date, and receipts never expire (ARCH-008), so "drained" can never be observed from data. Every draft write also pays the extra receipt lookup and `?` check.
Checked: the TypeScript contract (src/shared/articles/draft-contract/draft-contract.ts:296-321) rejects `slug`, so only old clients exercise the branch, and the SQL tolerates it one way only (new client to old database is not supported, which is correct).
Impact: dead-weight branches in the hottest functions; each future regeneration (ARCH-003) must carry them.
Fix: add a dated TODO in deployment.md and drop the legacy branches and `check_draft_input_with_slug` in one migration after the retention window of ARCH-008 has passed.
Test: after removal, a payload with `slug` returns `invalid_input`.
Verify: pgTAP 070 plus the draft validation suite.
Complexity: Small   Regression risk: Low
Related: ARCH-003, ARCH-008

ARCH-010 | Low | Medium | Confirmed
Title: Review columns have no invariants, and publish leaves review_requested_at set
Where: supabase/migrations/20261119020000_editor_role_review.sql:7-11 (columns, only a check on review_note shape); PD:521-523 (publish sets `review_note=null` but not `review_requested_at=null`); article_authority 'publish' mode (20261120030000_editor_read_scope.sql) reads `review_requested_at is not null` without a status test
Problem: nothing ties the columns to `status='draft'`. A published article keeps `review_requested_at` forever. Safety rests on every reader remembering a status guard; the earlier read-mode bug fixed in 20261120030000 (editors saw archived articles) came from exactly that.
Path to failure: any new query or authority branch that tests `review_requested_at is not null` alone treats published articles as in review.
Impact: latent authorization bug class; no present exploit found (transition and the partial index both check status).
Fix: clear `review_requested_at` on publish, and add `check (status='draft' or (review_requested_at is null and review_note is null))` after a backfill of existing rows (use the trigger-safe update from ARCH-001).
Test: pgTAP: after publish, review_requested_at is null; inserting a published row with it set fails.
Verify: pgTAP 067 and 069.
Complexity: Small   Regression risk: Medium (backfill and test fixtures)

ARCH-011 | Low | High | Confirmed
Title: Documentation drift for the lifecycle and for the last three migrations
Where: docs/api-contracts.md:154 ("Create and save are implemented below; application query/actions and editor UI remain planned") is stale; docs/deployment.md has no release unit for 20261119010000/20261119020000 (editor role, replaces article_authority, transition_article and both save functions), 20261120* (media hardening, published_by set null, read scope) or 20261121010000 (publication date); docs/data-model.md:101 states the null-date meaning that ARCH-002 breaks
Problem: the editor-role migration changes who may publish (authors lose it) and rewrites the whole write path; an older app still offering author publish gets `not_found`. Deployment notes exist for every earlier risky chain but not these.
Impact: an operator has no order or compatibility guidance for the biggest recent change; readers of api-contracts.md are misled about what exists.
Fix: add a short release note (apply 20261119010000 and 20261119020000 together before serving the editor UI; apply 20261121010000 before the app that sends publicationDate; older apps remain writable except for publish by authors) and correct the sentence in api-contracts.md:154.
Test: none (documentation).
Verify: reread against ADR 0012.
Complexity: Small   Regression risk: Low

---

Handoffs
- Security/DB: `private.check_draft_references` and `check_body_image_assets` take FOR SHARE locks on sections, categories, tags, profiles and assets after the article row lock; admin profile and section operations (20261106020100, 20261106030100) take advisory 07 and 06 and were not traced against that order.
- Database layer: `taxonomy_write_receipts`, `article_deletion_receipts`, `membership_write_receipts` share the no-retention pattern of ARCH-008.
- Backend: `list_review_articles` (20261119020000:782-) returns `published_at` for the editor's own articles; check pagination and ordering of the review queue (not read).

Decision challenges
- None raised. ADR 0012 decisions (article_authority evaluated in FOR UPDATE, no eligibility check inside it, published media admin-only) were not re-reported.

Examined with no findings
- Authority, receipts, audit and snapshot consistency between create, save_article_draft, save_published_article and transition_article in PD: read line by line; consistent apart from ARCH-003/004. Audit action names match the check constraint in 20261119020000.
- check_draft_input versus the TypeScript `checkDraftInput`: key list, caps, optional publicationDate stripping and null handling agree; shared cases exist in draft-cases.json (not executed). Only edge: TypeScript `isCalendarDate` accepts year 0000, Postgres rejects it; the database is the authority and returns `invalid_input`, so no finding.
- Canonical JSON and fingerprints: `canonical_draft_json` rounds numbers to integers, but the validator bounds every number in content (`start` 1 to 2147483647 integer, displayOrder integer), so no collision found.
- Media lock order (article before asset) in begin/finalize versus save: consistent.
- Generated types: `publication_date`, `review_requested_at`, `review_note`, `published_by_profile_id`, `submit_article`, `return_article`, `restore_article` are present in database.types.ts; `pnpm db:types:check` not run (needs a running database), so drift is not ruled out.
- Pass-through lock order lock_draft_actor (users, memberships, profiles share; limits row update) versus staff operations: not fully traced.

Not examined
- Runtime behavior (all Needs runtime check items), pgTAP and concurrency test contents beyond filenames, the list/read RPCs (list_review_articles, admin queries, audit search), the TypeScript backend actions and UI, the sitemap and public queries beyond a grep for publication_date.

Top five by priority
1. ARCH-001 (drop the backfill; not yet on main)
2. ARCH-003 (single stored-input helper before the next field)
3. ARCH-005 (tag merge deadlock)
4. ARCH-007 (revision growth policy before anyone builds on it)
5. ARCH-006 (global slug lock on every save)
