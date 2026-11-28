# Area 10: database layer overall (architecture review)

Code root: /private/tmp/the-gavel-uiux (eb2f6ff). Read-only; no database commands run. Evidence from migrations (128 files), supabase/config.toml, seed.sql, the catalog snapshot and a few diffs of regenerated function bodies. Paths below are relative to the code root.

## Global advisory-lock convention as found (not documented anywhere in docs/)

Keys: 72300320261102 slug allocator; ...1106 profile writes and the published-profile guard trigger; ...1107 coarse administrator-write lock (membership, taxonomy, homepage, site info, deletion, invitations); ...1112 tag creation; (1617,1) public search budget; (1617,2) sitemap budget. Observed order in the newest definitions: 1107 -> 1106 -> receipts; or lock_draft_actor (auth.users share, memberships share, profiles share, draft_write_limits update) -> articles FOR UPDATE -> media_assets FOR UPDATE -> 1102 (slug) / 1106 (trigger). 1107 -> 1112 in manage_tag. Delete: 1107 -> actor -> homepage_curation -> article -> media nowait -> 1102. The only violation I could build is ARCH-001.

## Findings

ARCH-001 | Medium | Medium | Probable (one link unverified: needs two concurrent sessions)
Title: Lock order is undocumented, and 1106 is taken in opposite order relative to the profile row lock
Where: supabase/migrations/20261106020200_contributor_publication_guard.sql:8 (trigger takes 1106 after the caller holds the article row); 20261022010100_draft_write_guards.sql:9 (lock_draft_actor takes `profiles ... for share` on the actor); 20261111050000_block_linked_profile_deactivation.sql:35-56 (1107, then 1106, then `profiles where id=p_profile_id for update`)
Problem: Publisher A (any publish, save of a published article, or credit change) holds a share lock on A's own profile row from lock_draft_actor, then the `articles_freeze_contributor_slugs` trigger waits for 1106. An administrator B editing A's linked profile holds 1106 and then waits for `profiles ... for update` on A's row. Each waits for the other.
Path to failure: B edits an administrator or editor's profile (save operation) while that person publishes.
Checked and not mitigated by: the 1107 lock (publishers do not take it); the expected-version checks (they run after the locks). Postgres breaks the cycle after about 1 s and aborts one side.
Impact: one request fails; the handler converts the deadlock to `{"code":"unavailable"}` (see ARCH-004), so the user sees a generic failure. Low frequency, but nothing documents the order that would let the next author avoid new cycles.
Fix: write the order into docs/architecture.md or an ADR (actor rows, then 1107, then target rows by id, then article, then media, then 1102/1106/1112, budgets last). In manage_contributor_profile lock the target profile row before 1106, matching the publisher.
Test: concurrency suite case "profile edit versus publish by the same person" asserting both complete.
Verify: run the concurrency suite with the two sessions interleaved.
Complexity: Small   Regression risk: Medium
Related: ARCH-004

ARCH-002 | Low | High | Confirmed
Title: Search and typeahead hold a global advisory lock for the whole request
Where: supabase/migrations/20261110020000_public_search_admission.sql:21; 20261113010000_public_search_suggestions.sql:17 (same claim); 20261110020100_public_search_rpc.sql:36-50 (query runs after the claim)
Problem: `pg_advisory_xact_lock(1617,1)` is transaction-scoped and the claim is the first step of a function that then runs the search (up to the 2 s statement_timeout). Every anonymous search and typeahead call serializes behind it; waiters time out into the 503 handler.
Path to failure: one slow search makes concurrent callers wait up to 2 s, then fail with `search_unavailable`. The global 120 per minute budget already limits throughput, so the lock mostly adds latency under contention.
Checked and not mitigated by: the budget (it limits count, not duration); statement_timeout (bounds the wait but turns it into errors).
Impact: reader search latency and 503s under moderate concurrency. Typeahead (sequential scan on lower(title)) shares the same lock and budget.
Fix: use `pg_try_advisory_xact_lock(1617,1)` and return `rate_limited` with retry 1 when not obtained, so no one queues behind a query. Same for 1617,2.
Test: pgTAP or concurrency: hold the lock in session 1, call the claim in session 2, expect an immediate non-zero retry.
Verify: two parallel searches never wait on each other.
Complexity: Small   Regression risk: Low
Related: none (budget sizing is area 5)

ARCH-003 | Medium | High | Confirmed
Title: Deleting an Auth user is impossible once the user has written anything, and the rules are inconsistent
Where: ON DELETE RESTRICT to auth.users in 20261021040000_content_history.sql:5,17 (revisions, audit_events); 20261022010000_draft_write_state.sql:5,10 (draft_write_limits, receipts); 20261102010000:5 (media_assets.uploader_user_id); 20261102010200:19; 20261106010000:20; 20261106020000:27; 20261106030000:14; 20261107020000:26; 20261107030000:11; 20261107040000:4; 20261116010000:16,18 (invitations). Contrast: 20261111060100:3 (upload_processing_limits CASCADE), foundation memberships CASCADE, profiles.auth_user_id SET NULL.
Problem: Any user who saved a draft or was audited cannot be removed from auth.users; deleting them from the Supabase dashboard fails with a foreign key error. docs/data-model.md:173 records only the approval-state part of this ("Known deferred constraint"). The audit reader renders "Former member" for a null profile, which implies deletion was expected.
Path to failure: a graduate or a takedown or privacy request asks for account erasure; no supported procedure exists and the first attempt fails midway.
Checked and not mitigated by: the SET NULL on profiles and the deferred note (neither covers receipts, limits, revisions, audit, media).
Impact: operational and privacy-compliance dead end; partial deletes are possible if someone drops constraints by hand under pressure.
Fix: decide the policy (DECISION-CHALLENGE below). Cheapest consistent option: make receipt and limit tables (draft_write_limits, *_write_receipts) CASCADE, keep audit_events and revisions RESTRICT but document an erasure runbook that nulls or pseudonymizes actor_user_id (needs the column nullable) in one transaction.
Test: pgTAP: delete an auth user with receipts and no audit rows; expect success; with audit rows expect the documented outcome.
Verify: run the runbook against a seeded local user.
Complexity: Medium   Regression risk: Medium
Related: none

ARCH-004 | Medium | High | Confirmed
Title: Blanket `exception when others` in nearly every mutating RPC turns deadlocks and lock failures into a permanent-looking `unavailable`
Where: 39 migration files; newest copies at 20261121010000_publication_date.sql:231,339,433,541 (outer handler at 545-548 in transition_article); 20261119020000_editor_role_review.sql:172,305,423,581; 20261120010000_media_review_hardening.sql:396,496. `nowait` in 20261107041300_lock_cleanup_readiness.sql:36 returns through the same handler.
Problem: handlers log `raise log '... state=% request=%',sqlstate,p_request_id` and return `{"ok":false,"code":"unavailable"}`. Transient states (40P01 deadlock, 55P03 lock_not_available, 40001) look the same as constraint violations or bugs. The outer handler also rolls back everything since function start, including `consume_draft_attempt`, so attempts that end in an exception do not count toward the 30-per-minute limit.
Path to failure: any contended write (see ARCH-001) returns the same code as a real fault; the client cannot decide whether to retry, and monitoring cannot separate them (only sqlstate in the log, no message).
Checked and not mitigated by: receipts (they make a retry safe, but nothing tells the client to retry); docs/api-contracts.md has no distinct code for it.
Impact: user-facing "unavailable" under normal concurrency; harder incident diagnosis; slightly weaker rate limit.
Fix: before the generic handler add `when deadlock_detected or lock_not_available or serialization_failure then` returning a distinct retryable result. A new contract code needs owner approval (api-contract change), so propose `busy` and list it in docs/api-contracts.md. Log sqlerrm too.
Test: concurrency test forcing lock_not_available through `nowait` on delete; expect the new code, not `unavailable`.
Verify: grep that no handler returns `unavailable` for these sqlstates.
Complexity: Medium (about 20 functions share two bodies)   Regression risk: Medium
Related: ARCH-001, ARCH-005

ARCH-005 | Medium | Medium | Probable
Title: Whole-body function regeneration plus future-dated migration versions makes a silent revert possible
Where: supabase/migrations/20261121010000_publication_date.sql:32-548 (pg_get_functiondef dumps of check_draft_input, create/save draft, save_published_article, transition_article); 20261120010000, 20261119020000 (same pattern). Hot spots by count of definitions: check_draft_input 6, list_article_audit_events 6, finalize_article_image_upload 6, save_article_draft 5, transition_article 5, begin_article_image_upload 5.
Problem: each change re-emits the whole function, so the head body is whatever the last author copied. I diffed three heads against their predecessors (save_published_article 1119 vs 1121; transition_article 1119 vs 1120 vs 1121): each added only the intended lines and kept every earlier fix, so I found no regression. But version stamps run ahead of real time (head commit dated 2026-11-19 carries 20261121; commit of 2026-11-18 carries 20261120). A hotfix created with `supabase migration new` today gets a stamp before 20261120 and sorts before the bodies it patches: `db reset` then silently replaces the fix with the later whole body, and `db push` rejects it as out of order.
Path to failure: hotfix to transition_article or check_draft_input stamped 20261119xxxxxx.
Checked and not mitigated by: pgTAP covers behavior of the current head only; no CI rule on migration ordering.
Impact: a fixed security or integrity bug reappears after a reset or a fresh environment build.
Fix: (a) CI step failing when a new migration's version is not greater than every version on main; (b) stamp new migrations from the clock or max+1, never from plan dates; (c) keep the practice, but add to the PR checklist a diff of old head versus new head (the diff above takes seconds).
Test: shell test in scripts/ that compares the newest file version to the merge base.
Verify: CI fails on a deliberately older stamp.
Complexity: Small   Regression risk: Low
Related: ARCH-004, ARCH-006

ARCH-006 | Medium | High | Confirmed
Title: No catalog-wide invariant test guards the exposure rules the catalog currently satisfies
Where: supabase/tests (83 files); only 069_article_authority_single_source.test.sql and per-feature files read pg_proc/pg_class; none enumerates all objects.
Problem: the snapshot shows the rules hold today: every public table has RLS, every function has `search_path=""`, anon executes only 9 read functions. Nothing fails if migration 131 adds a definer function with the default PUBLIC execute, a public table without RLS, or a function without a fixed search_path (a plain `create function` grants EXECUTE to PUBLIC by default).
Path to failure: any new migration, especially a regenerated function after `drop function` (which resets grants).
Checked and not mitigated by: `supabase db lint` (does not check grants or search_path of definers); code review.
Impact: silent public exposure of an RPC; high cost, low probability.
Fix: one pgTAP file asserting (1) every ordinary table in public has relrowsecurity; (2) every function in public and private has proconfig containing search_path=""; (3) the set of public functions executable by anon equals the 9 expected names; (4) no function in private is executable by anon or authenticated except the four policy helpers (can_read_article, has_eligible_identity, is_active_administrator, can_read_published_media).
Test: the file itself; also prove it fails by adding a temp function in the test transaction.
Verify: `pnpm test:db`.
Complexity: Small   Regression risk: Low
Related: ARCH-007

ARCH-007 | Low | High | Confirmed
Title: 14 private tables have RLS disabled, unlike the earlier ones
Where: catalog snapshot: private.article_deletion_receipts, article_id_registry, homepage_write_receipts, media_cleanup_ledger, media_cleanup_probe, media_cleanup_runtime, media_key_registry, membership_invitations, membership_write_receipts, profile_write_receipts, retired_article_ids, retired_article_slugs, site_information_receipts, taxonomy_write_receipts (the draft, media and profile-photo tables enable it).
Problem: protection rests only on missing grants and the unexposed schema. The catalog shows no anon or authenticated grants on them today, and config.toml exposes only public and graphql_public, so this is defense in depth only.
Path to failure: a later `grant select on all tables in schema private` or a schema added to api.schemas exposes them with no second layer.
Checked and not mitigated by: grants (single layer).
Impact: none today.
Fix: one migration `alter table private.<t> enable row level security;` (no policies; owner and service_role bypass, so no behavior change). ARCH-006 test then enforces it.
Test: part of ARCH-006.
Verify: catalog query shows `t|f` for all.
Complexity: Small   Regression risk: Low
Related: ARCH-006

ARCH-008 | Low | Medium | Probable
Title: Request receipts and revisions are never purged and have no retention rule
Where: no `delete from private.*receipts` in any migration; tables draft_write_receipts, media_write_receipts, membership/profile/taxonomy/homepage/site_information receipts; public.article_revisions (snapshot up to 2 MiB per save, 20261021040000:11); public.audit_events. Docs say receipts "survive" (data-model.md:207) but give no limit.
Problem: a receipt only needs to outlive the client retry window, yet each is kept forever; revisions of live articles grow with every manual save. There is no created_at index on the receipt tables to make a later purge cheap.
Path to failure: growth is human-paced (no autosave found; 30 writes per minute cap per user), so this is slow: measured need arrives in years, not weeks.
Checked and not mitigated by: per-actor rate limit (caps rate, not total).
Impact: storage and backup size; slower future cleanup migrations.
Fix: decide retention in data-model.md (suggest receipts 30 days, revisions kept, audit kept); add a daily purge through the existing cleanup cron plus `(created_at)` indexes when the first purge is added. Not urgent.
Test: pgTAP: receipt older than the window is deleted, a newer one is not, a replay inside the window still returns the stored result.
Verify: row counts before and after on a seeded database.
Complexity: Medium   Regression risk: Low
Related: ARCH-003

ARCH-009 | Low | Medium | Probable
Title: The audit_events action constraint is consistent now but is rewritten, with a full-table check, by every new action
Where: 20261106010000, 20261106020000, 20261106030000, 20261107020000, 20261107030000, 20261116010000, 20261116030000, 20261117020000, 20261119020000:15-30, 20261120010000:163-176 (10 drop and re-add cycles); reader lists in 20261120010000:241-243, 20261117040000:42, 20261107040200:42, 20261105020000:44.
Problem: I compared the head constraint (1120) with the 1119 list: it keeps every earlier action and adds `article.image_purged`; the newest reader includes all article actions except `article.owner_changed` (no writer emits it). So no drift today. But each change re-adds the CHECK, which validates the whole audit table under an ACCESS EXCLUSIVE lock, and the action list is duplicated in the constraint and four readers.
Path to failure: audit_events grows without limit; the next action addition holds a table lock for the validation time, and a forgotten reader list hides the new action from the audit screen.
Checked and not mitigated by: pgTAP covers specific actions, not constraint versus reader parity.
Impact: future migration cost and a hidden-event risk; none today.
Fix: for the next change use `add constraint ... not valid` then `validate constraint` (short lock), and add a pgTAP parity check: the set of article actions allowed by the constraint equals the reader list. Consider dropping `article.owner_changed` or noting it as reserved.
Test: parity test as above.
Verify: `pnpm test:db`.
Complexity: Small   Regression risk: Low
Related: ARCH-005

ARCH-010 | Low | High | Confirmed
Title: Dead or uncallable database functions remain in the public schema
Where: public.record_media_cleanup_health(boolean) (20261107040600:6; execute revoked from every role at 20261107041200:24; no caller in migrations or src); public.register_retired_media_key(uuid,uuid,uuid) and public.finish_retired_article_scan(uuid,uuid,integer,boolean) (granted to service_role at 20261107040500:70; src/backend/media/retired-media-cleanup/retired-media-cleanup.ts uses only the plural register and `finish_retired_article_scan_v2`). `list_unused_article_uploads` is already in DEFERRED.md and not repeated.
Problem: three security-definer functions that nothing can or does call keep their bodies, tests and generated types alive and widen what a reviewer must read. The v1 scan finisher is callable with the service key and may bypass the v2 safeguards.
Impact: small maintenance cost; v1 is a stale path to the same ledger.
Fix: one migration dropping the three functions, plus their pgTAP cases (032) and regenerated types.
Test: none new; existing cleanup tests still pass.
Verify: `pnpm db:types:check`, `pnpm test:db`.
Complexity: Small   Regression risk: Low
Related: DEFERRED (media list_unused_article_uploads)

ARCH-011 | Low | Medium | Needs runtime check
Title: `graphql_public` is exposed beside `public`
Where: supabase/config.toml `[api] schemas = ["public","graphql_public"]`; the search RPCs already guard against "nested GraphQL/other RPC entry points" (20261110020100:10-12).
Problem: with pg_graphql enabled, the anon-executable RPCs and anon-readable tables are reachable through /graphql/v1 as well as REST, which doubles the surface and bypasses PostgREST-specific controls the code has to guard for. The app does not appear to use GraphQL (no mention in src or docs).
Checked and not mitigated by: the request.path guard (covers two functions only).
Impact: extra anonymous surface; none shown to be exploitable.
Fix: remove graphql_public from api.schemas locally and disable it in the hosted project (or revoke execute on graphql_public.graphql from anon and authenticated).
Test: none in repo; verify manually.
Verify: `curl -s -X POST <project>/graphql/v1` with the anon key returns 404 or permission denied (runtime check on the hosted project; not run).
Complexity: Small   Regression risk: Low
Related: none

## Handoffs

- Area 5: typeahead and search share one global budget of 120 per minute across all visitors (20261110020000:21-28, 20261113010000:17); a few concurrent typists can exhaust it for everyone. Product decision, not a database defect.
- Area 11: config.toml sets `[auth] enable_signup = true` and `minimum_password_length = 6` locally (lines 177, 183); confirm hosted Auth settings match the Google-only policy.
- Area 3: `publication_date` has no database relation to `published_at` (20261121010000:5-8); a later edit of one does not constrain the other except through RPC code.

## Decision challenges

DECISION-CHALLENGE: docs/data-model.md:173 defers "preserved-history versus deletion semantics" for Auth identities. ARCH-003 shows the deferral also covers about twelve RESTRICT foreign keys, not only approval state; decide it before the first real erasure request.

## Examined with no findings

- Foreign key delete behavior on article graph (articles, tags, contributors, images, revisions): RESTRICT or CASCADE as intended; composite section and asset FKs enforce consistency; published_by SET NULL fixed in 20261120020000. Read in full.
- Function search_path and grants (catalog): all 190-odd rows have empty search_path; anon executes only the nine public read functions (get_public_*, list_public_*, search/suggest, sitemap) all needed; private helpers executable by authenticated are exactly the four policy helpers. Full read of the catalog.
- Public tables without RLS: none. Private RLS gap is ARCH-007.
- Enum evolution: `app_role` editor value added in its own migration (20261119010000) before use; invitation role validation updated at 1119:1002,1098. Read.
- Regression check on regenerated heads: save_published_article, transition_article (three versions), check of finalize/begin/admit lineage by definition list; no lost fix found. Other multi-version functions were not diffed.
- Index coverage versus query shapes: public listing, sitemap, review queue, admin pagination, audit recents, search expression indexes all have matching indexes; missing FK indexes (media_assets.uploader_user_id, article_main_images.asset_id) are small tables, not reported.
- Migration safety: no table rewrites, destructive drops are limited to a two-day-old log table (20261120010000:156) and constraint swaps; backfill in 1121 is one small UPDATE; seed is synthetic with no passwords.
- Advisory lock usage: global order table at top; only ARCH-001 is a plausible cycle.

## Not examined

- supabase/tests content beyond grep for catalog-wide checks; docs/data-model.md versus every migration (spot checks only); database.types.ts drift (only counted publication_date and three recent functions present; `pnpm db:types:check` not run).
- Hosted Supabase settings (cannot be read from the repo).
- Storage policies in 20261109050000 and later beyond the catalog rows.

## Top five by priority

1. ARCH-005 (migration ordering and whole-body regeneration guard)
2. ARCH-006 (catalog invariant pgTAP test)
3. ARCH-003 (Auth user deletion policy)
4. ARCH-004 (distinguish transient lock errors from `unavailable`)
5. ARCH-001 (document lock order, fix profile versus publish cycle)
