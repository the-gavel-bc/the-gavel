# Data model

Status: Implemented. Identity, content, editorial workflow, media, taxonomy, homepage, site information and audit tables are in production; migrations are in `supabase/migrations`.

## Storage

Supabase PostgreSQL is the authoritative relational store. Supabase Storage holds media objects; database records hold ownership, metadata, and references. Supabase Auth owns authentication identities.

## Relationship overview

```text
auth.users 1--0..1 profiles
auth.users 1--0..1 memberships
profiles 1--* owned articles
profiles *--* articles through article_contributors
sections 1--* categories
sections 1--* articles
articles *--* categories
articles *--* tags
articles 1--* revisions
articles *--* media_assets
auth.users 1--* audit_events
```

## Implemented foundation entities

### profiles

Public contributor identity, independent from login access.

| Field                   | Type          | Rules                                                                    |
| ----------------------- | ------------- | ------------------------------------------------------------------------ |
| id                      | UUID          | Primary key                                                              |
| auth_user_id            | UUID nullable | Unique reference to `auth.users`; null for contributors without accounts |
| display_name            | text          | Required                                                                 |
| slug                    | text          | Required, unique                                                         |
| biography               | text nullable | Sanitized public biography                                               |
| active                  | boolean       | Default true                                                             |
| edit_version            | integer       | Starts at 1; increments on checked profile edits/deactivation            |
| slug_frozen             | boolean       | Stays true after first published ownership or credit                     |
| created_at / updated_at | timestamptz   | Required                                                                 |

### memberships

| Field                    | Type                 | Rules                                                  |
| ------------------------ | -------------------- | ------------------------------------------------------ |
| user_id                  | UUID                 | Primary key; reference to `auth.users`                 |
| role                     | enum                 | `author`, `editor`, or `administrator`                 |
| active                   | boolean              | Default false until approved                           |
| edit_version             | integer              | Starts at 1; increments on role or active state change |
| approved_by              | UUID nullable        | Administrator identity                                 |
| approved_at / revoked_at | timestamptz nullable | Lifecycle timestamps                                   |

Task 9 stores immutable membership request receipts in `private.membership_write_receipts`, keyed by actor and request UUID. Each binds the exact operation and inputs to its result. Successful changes write one `membership.*` audit event in the same transaction. First-time membership creation happens through a live listing claim. Administrator approval is limited to reactivating an existing inactive membership with a positive expected version; it can create a linked profile if one is missing and otherwise retains public fields. Direct authenticated membership writes are closed.

The staff email list (`private.membership_invitations`, migration `20261116010000_staff_email_list.sql`) stores a lowercase `@bc.edu` address, role, optional display name, edit version and who listed it. One live (unclaimed, unremoved) listing per address. The state check requires `claimed_user_id` and `claimed_at` to be set together and prevents a claimed listing from also being removed. `claim_invitation()` creates the membership and profile at the person's first eligible sign-in and marks the listing claimed; removal is soft (`removed_at`). Receipts also cover `invite`, `change_invitation` and `remove_invitation`. Re-adding an unchanged live listing is reported as skipped; changed role or display name is reported as an update.

Membership audit rows retain nullable JSON `detail`; historical rows stay null. New role, invitation, claim and deactivation events record the affected role. Role changes and reactivation record `previousRole` and `newRole`. Reactivation uses the distinct `membership.reactivated` action. `list_membership_audit_events` keeps its original response and action set for deployed clients; `list_membership_audit_events_v2` adds detail and reactivation while preserving administrator checks and subject scoping, including prior listing events for the same address.

The migration `supabase/migrations/20261017000000_foundation_identity.sql` is authoritative for these two tables, their constraints, grants, indexes, helper functions, and RLS policies. `supabase/seed.sql` contains four synthetic, passwordless local identities covering inactive member, two authors, and administrator roles. It contains no production identity or content.

`profile_image_id` remains planned until the media schema exists. Biographies are stored as plain text; rich biography editing is not implemented.

Task 10 adds immutable profile request receipts in `private.profile_write_receipts`. Checked administrator operations create guest profiles, edit public name/biography, and deactivate profiles. Publication and published-credit triggers freeze generated slugs permanently. Existing published/archived references block deactivation; draft references remain. Task 12 adds an own-only checked save using the same version, slug, audit, and receipt controls. Direct authenticated profile updates remain revoked. Existing names, slugs, identity links, and article credits are preserved by the Task 10 migration; its freeze backfill updates timestamps for affected profiles.

Generated application types live at `src/lib/supabase/database/database.types.ts`. Regenerate them with `pnpm db:types` while local Supabase is running and verify drift with `pnpm db:types:check`.

`supabase/migrations/20261018000000_current_profile.sql` adds the parameterless `current_profile()` accessor used by server authorization. It returns only the caller's active profile ID/display name when membership is active, without exposing `auth_user_id` column grants to readers.

`supabase/migrations/20261018010000_identity_eligibility.sql` adds the trusted Auth identity predicate and tightens existing write/admin policies and the scoped accessor. This additive migration changes no stored rows or table columns. Existing application clients remain compatible; identities outside the approved boundary lose privileges intentionally. Apply it before deploying clients that depend on the consistent boundary. Reverting to earlier policies would weaken authorization and is not a safe security rollback.

## Implemented taxonomy

`supabase/migrations/20261021000000_content_taxonomy.sql` is authoritative for the `sections`, `categories`, and `tags` columns, constraints, indexes, updated-at triggers, grants, and RLS. It is an additive migration and changes no existing identity rows.

Sections and categories have names, canonical slugs, non-negative navigation order, and active state. Categories require a section; references restrict deletion and identity changes. Section names are case-insensitively unique and section slugs globally unique. Category names and slugs are unique within their section. Tags have globally unique canonical slugs and case-insensitively unique names, without activation or ordering fields. Names must be nonblank and trimmed; names and slugs accept 1–120 characters. All three tables supply UUIDs and creation/update timestamps.

Anonymous and ordinary authenticated readers see active sections and only active categories with active parents; all tags are readable. Eligible active administrators can also read inactive taxonomy. Direct application writes remain denied. Task 11 adds `edit_version` to sections and categories and checked administrator updates with immutable request receipts and atomic audit events. IDs, slugs, parent links, and article associations remain unchanged. Published or archived references block deactivation; draft references remain and existing save validation rejects unavailable selections. See [security controls](security-and-permissions.md#implemented-taxonomy-controls).

No real publication taxonomy is seeded. Fixtures are synthetic and transaction-local. Tag entry uses `ensure_tag(text)`: trim and collapse whitespace, require 1–120 characters, and reuse a case-insensitive name match. New taxonomy slugs use the [taxonomy slug rules](api-contracts.md#generated-taxonomy-slugs) and collision suffixes under a transaction lock. Tags remain read-only in the administrator catalog; cleanup of unused tags is a follow-up. The unresolved `Outside of BC` label cannot be renamed until the client decision is accepted.

## Implemented article storage

`supabase/migrations/20261021010000_content_articles.sql` is authoritative for `articles`, `article_status`, constraints, indexes, triggers, grants, and the private read predicate. It adds storage without changing existing identity or taxonomy rows/policies.

An article requires an owner profile, primary section, trimmed nonblank title, and unique canonical slug. The [accepted content contract](superpowers/specs/2026-10-21-content-foundation-design.md#accepted-storage-constraints) defines the text bounds. Owner and section references restrict deletion and identity changes. UUIDs and timestamps are supplied automatically, and updates reuse the existing updated-at trigger.

The [accepted Phase 4 editorial contract](superpowers/specs/2026-11-01-editorial-workflow-design.md) requires generated article and contributor slugs fixed after first publication. Task 2 derives draft article slugs from titles with a 180-character bound and collision suffix; Task 5 keeps published article slugs fixed. Task 10 derives profile slugs from display names and freezes them on published ownership or credit. Direct authenticated profile slug changes are closed.

New rows default to `draft`; excerpt, JSONB body, SEO keyphrase, and meta description may be SQL NULL. Present optional text must be trimmed and nonblank. Body storage permits only JSON objects of at most 1,048,576 serialized UTF-8 bytes. This does not validate editor nodes or safe rendering. No editor or renderer is implemented.

Draft rows require both lifecycle timestamps NULL; published rows require publication only; archived rows require publication and archive timestamps. These constraints describe stored states, not authorized transitions or publication readiness. Required publication content/media checks belong to the future publishing operation. Media columns are absent until the media contract exists; the eventual main-image requirement is unchanged.

Authenticated eligible active members read owned articles; eligible active administrators read all. The stable fixed-search-path `private.can_read_article(uuid)` resolves ownership through private profile Auth links and current membership without exposing those links or recursing through article RLS. Anonymous readers have no article grant, even for synthetic published rows. Every application write remains denied, including administrator writes. See [article security controls](security-and-permissions.md#implemented-private-article-controls).

### Editor role and review state

Migrations `20261119010000_editor_role_enum.sql` and `20261119020000_editor_role_review.sql` add the `editor` value to `app_role` and three columns on `articles`: `review_requested_at` (set when an author submits a draft, cleared when an editor returns it; a draft with it set is "in review"), `review_note` (the editor's note, 1 to 500 trimmed characters, cleared on resubmit or publish) and `published_by_profile_id` (who published it; only that editor or an administrator may archive it, and articles published earlier have none). The `articles_review_queue_idx` partial index serves the review queue. Migration `20261121020000_review_lifecycle_fixes.sql` clears stale review metadata on published and archived rows without changing their edit versions or timestamps. The `articles_review_metadata_only_on_drafts` constraint limits review metadata to drafts. `draft_write_receipts.operation` gains `submit` and `return`; `audit_events` gains `article.submitted` and `article.returned` (later `article.image_purged`). `private.article_authority(article, user, mode)` is the single access predicate; see [ADR 0012](decisions/0012-editor-role-and-review-state.md).

### Publication date

Migration `20261124030000_demo_article_import.sql` adds `private.demo_import_ledger` (demo article id, imported article id, content hash) and `private.demo_import_profiles` (the archive owner profile and the one-off writer credits the import created); both have row-level security and no application grants. See [ADR 0015](decisions/0015-demo-article-import.md).

Migration `20261124020000_article_corrections.sql` adds nullable `articles.correction` (1–2,000 plain characters) and `correction_updated_at` (both set or both null) with select grants for `authenticated`; public readers get them only through `get_public_article`. See [API contract](api-contracts.md).

Migration `20261121010000_publication_date.sql` adds nullable `articles.publication_date date` (Eastern calendar date set by whoever may edit the article; null means the publish day) with a select grant for `authenticated`, and backfills it for rows with `published_at`. That historical backfill advanced `updated_at` on affected rows. Its stored dates are preserved because backfilled dates and explicitly chosen dates cannot be distinguished reliably. `published_at` remains the single value public queries order by. `private.capture_draft_snapshot` includes `publicationDate` only when set, so stored-versus-input comparison matches the canonical input. Helpers: `private.publication_date_allowed(date)` and `private.published_at_for(date, timestamptz)`.

## Implemented article/category links

`supabase/migrations/20261021020000_article_categories.sql` is authoritative for `article_categories`. Each row contains required `article_id`, `category_id`, and `section_id`, with primary key `(article_id, category_id)`. Both parent tables have unique `(id, section_id)` constraints; restrictive composite foreign keys require the link's section to match both parents. Changing either parent's section or identity while links exist is rejected, as is deleting a referenced parent. A reverse category/section index complements the article-leading primary key.

Privileged transactions may remove affected links, change a parent section, and attach only matching links atomically. Failed operations restore the original parent and links. This is an integrity capability exercised by transaction-local tests, not an application mutation interface. Normal application writes remain denied to every role, including administrators.

Association reads reuse the private article predicate: eligible active owners read their article's links and eligible active administrators read all. Anonymous, inactive, ineligible, and other-owner reads remain denied. Catalog visibility or untrusted credit-looking metadata grants no private association access. Actual contributor relationships and their denial tests are implemented below.

## Implemented article tags and credits

`supabase/migrations/20261021030000_article_tags_contributors.sql` is authoritative for `article_tags`, `article_contributors`, and `contribution_role`. Tag links require an article and tag, uniquely identified by that pair. Credits require an article, profile, and role (`writer`, `editor`, or `creative`), uniquely identified by all three. All parent references restrict deletion and identity changes. Reverse tag/profile indexes complement article-leading primary keys.

Credit display order defaults to zero, must be non-negative and non-NULL, and permits ties. One profile may hold different roles on the same article, but cannot repeat the same role. Profiles without Auth identities can receive credits. A future presentation layer must supply a deterministic tie-breaker; this migration introduces no renderer.

Both tables grant authenticated SELECT only, with RLS reusing the existing private article predicate. Actual credits never grant private article, category, tag, or credit access: a credited author on another owner's article still cannot read it. Owners retain read access without credits; eligible active administrators read all associations. All application writes remain denied, including administrator writes. Tag creation is exposed through the checked `ensure_tag` RPC; association writes use the existing draft mutation boundary. The editor limits new tag additions to ten while the database draft limit stays 64 for older drafts.

## Implemented revision and audit storage

`supabase/migrations/20261021040000_content_history.sql` is authoritative for `article_revisions` and `audit_events`. Both have generated UUIDs, required actor Auth references, and creation timestamps. Actor references restrict identity changes/deletion. Revision article references also restrict changes/deletion; indexes cover article/resource and actor lookups.

Revisions require an article, snapshot version 1, and a JSON object snapshot of at most 2,097,152 serialized UTF-8 bytes. Owners and eligible active administrators read revisions through the existing private article predicate. A revision's actor or an article credit grants no read authority. Storage alone does not capture history or implement restoration. Phase 3 create-time capture is described below; restoration remains planned.

Audit rows contain only actor, allowlisted action, `article` resource type, resource UUID, creation time, and optional UUID correlation ID. The [accepted contract](superpowers/specs/2026-10-21-content-foundation-design.md#revision-and-audit-storage) defines the seven content actions. There is no arbitrary metadata, body, or snapshot column. Resource IDs have no article foreign key, so records can retain identifiers independently of current article rows. Only eligible active administrators read audits.

`20261105020000_article_audit_reader.sql` adds a recent-event `(created_at DESC, id DESC)` index and a bounded, read-only administrator RPC. It returns only implemented article actions with a safe actor display label, resource ID, and time. The underlying audit table, references, and retention behavior are unchanged.

All application history insert/update/delete operations remain denied, including administrator operations and forged actors. These tables do not emit automatic events or provide an application mutation/capture API. They establish protected storage rather than a completed audit workflow. Restrictive references do not settle future identity-deletion or archive-retention policy; a later deletion design must reconcile those retained references before exposing deletion.

## Planned publishing entities

Taxonomy, private articles, category/tag/contributor links, and protected history storage are implemented above. Public article projections and all mutation/workflow interfaces remain unimplemented. Follow the [accepted contract](superpowers/specs/2026-10-21-content-foundation-design.md) for later Phase 2 storage slices.

### media_assets

Phase 4 Task 3 adds private upload reservations in `20261102010000_private_article_media.sql` and trusted finalization in `20261102010100_media_finalization.sql`. A reservation belongs to one article and uploader, has a generated opaque WebP object key, and has a pending/uploading/finalized/deleting state. A trusted upload claim prevents cleanup while Storage promotion is in progress. Finalized rows record output bytes, dimensions, SHA-256, and time. The private `article-media` bucket has a 10 MiB WebP limit. No pre-existing article, revision, or profile row is rewritten.

`20261102010200_article_main_image.sql` adds one relational `article_main_images` link per article, referencing a finalized asset from that article with required alt text and credit, plus an optional caption. A separate private receipt table preserves exact main-image mutation retries. New article revisions include `mainImage` metadata; old snapshots remain valid. `20261103010000_media_removal.sql` captures each revision's image in a private relational reference table, including a backfill of any earlier new-format snapshots. Cleanup marks unused assets unavailable, refuses any current or historical relational reference, and deletes the asset row only after its object is absent. `20261111060300_unused_article_uploads.sql` permits explicit owner/administrator cleanup on draft and published articles and adds bounded discovery of unreferenced finalized/deleting rows; archived articles remain read-only. It changes no stored data or retention period. Interrupted cleanup retains the deleting state for retry. See the [media API contract](api-contracts.md#implemented-private-draft-main-image) for listing pagination and response fields.

`20261102010200_article_main_image.sql` adds one relational `article_main_images` link per article, requiring a finalized asset for that same article, bounded nonblank alt text and credit, plus a nullable caption of 1–400 trimmed characters (empty input becomes null). The checked `set_article_main_image` operation changes the link, article version, revision, audit event and exact retry receipt atomically. Its snapshot extension affects only new revisions; old rows and draft request fingerprints are unchanged. The upload UI and cleanup flow remain in progress.

Phase 4 Task 4 adds `article_body_images(article_id,asset_id)` and allows multiple retained media references per revision. Version 2 bodies contain only image asset IDs and bounded alt/caption text, plus an optional credit and uploaded file name (`20261127010000`, which updates both the write and stored-content validators; older bodies need no rewrite; `20261128010000` adds `private.draft_has_edge_space`, so the stored-content validator uses the same explicit edge-space set as the write validator); version 1 bodies and old snapshots remain unchanged. Draft save locks finalized same-article assets and updates the body-reference set atomically with content and history. Current or historical references block cleanup. The migrations are forward-only; `20261103020300` and `20261103020400` correct an image-validator predicate before Task 4 is released.

### homepage_selections

Task 13 stores a singleton `homepage_curation` version and ordered `homepage_selections` links, with one lead, up to four Featured News and four Read This stories. A selected article must be published when saved and cannot appear twice. Later archival retains the stored link; the checked administrator reader excludes ineligible selections and fills gaps from published articles ordered by publication time and ID descending, reserving eligible curated choices first. The singleton, links, and private retry receipts deny direct application access. Changed saves atomically record one bounded `homepage.updated` audit event. Public homepage rendering and its safe read projection remain Phase 5 work.

### site_settings

Allowlisted editable values such as mission text, contact email, social URLs, and submission instructions. Do not create a generic store for secrets or executable content.

### slug_redirects

The private table reserves previous public taxonomy paths. Each redirect tracks a target by taxonomy ID, so repeated slug changes and tag merges resolve directly to the current destination.

## Constraints and indexes

- Index published listings by status, section, and publication date.
- Index join tables by both sides of each relationship.
- Add search indexes appropriate to the selected PostgreSQL full-text approach.
- Use unique normalized slugs for public routes.
- Prevent non-administrators from changing ownership, role, audit, homepage-selection, or lifecycle fields outside permitted transitions.
- Use restrictive deletion behavior for referenced content; archive before permanent deletion.

## Migrations and seed data

- Store schema, grants, RLS policies, functions, and seed data as version-controlled Supabase migrations.
- Seed only synthetic development identities/content and the approved initial taxonomy.
- Test migrations from a clean database and from the previous committed schema.
- Favor additive, backward-compatible production changes; pair destructive changes with backup, rollout, and rollback steps.
- Legacy WordPress data migration is out of scope for the MVP.

Hard deletion of an Auth user anonymizes the retained profile, clears approver, uploader and history actor references, and cascades actor-owned receipts and limits. Articles keep their owner and all audit events and revision snapshots survive. See the [account erasure runbook](runbooks/auth-account-erasure.md).

Local reset, pgTAP, lint, and type generation require a running Docker-compatible container runtime. The repository is linked to the hosted production project; `pnpm supabase db push` applies pending migrations there, so run it deliberately.

## Phase 3 write support

The [accepted draft contract](superpowers/specs/2026-10-22-private-draft-workflow-design.md) defines the edit version, private request-receipt/quota records and snapshot semantics implemented in the Task 3 migrations below. Generated public types include the new version field and create RPC. See [ADR 0007](decisions/0007-private-draft-editor-and-mutations.md) and the [implementation plan](superpowers/plans/2026-10-22-phase-three-private-drafts.md).

### Phase 3 write-state support

`20261022010000_draft_write_state.sql` adds `articles.edit_version` (existing/new rows default to 1) and private quota/receipt tables from the [accepted contract](superpowers/specs/2026-10-22-private-draft-workflow-design.md#additive-support-and-transaction-rules). These tables contain bounded metadata, restrict actor deletion and expose no application privileges. This increment alone enables no mutation. Transactional upgrade evidence confirms pre-existing article fields remain unchanged when the default version is added.

`20261022010200_draft_snapshot.sql` adds private snapshot capture: a `gavel-article-snapshot` version-one envelope with an explicit 15-field article object and sorted category/tag/contributor selections. The helper preserves stored bodies and enforces the existing snapshot byte bound; UTC formatting avoids session-dependent timestamps. It creates no revision itself, grants no application execution, and enables no restore endpoint.

`20261022010100_draft_write_guards.sql` implements private locking/quota/hash helpers; `20261022010110_draft_numeric_order.sql` fixes canonical integer-valued credit orders through a new migration. `20261022010300_create_article_draft.sql` enables the narrow authenticated create transaction. Receipts store neither an article foreign key nor a body. Actor receipts now cascade under the account erasure policy. All existing direct table grants/policies are unchanged.

### Versioned draft save boundary

`20261022020000_save_article_draft.sql` adds the save RPC and changes no table columns, existing rows or policies. It reuses the Task 3 version, private receipt/quota and snapshot state. An authorized changed save replaces allowlisted draft fields and associations under an article row lock, increments once and captures the resulting complete state. No-op receipts preserve version/time and emit no history. Old successful receipts return their original result without changing later content. Supported stored bodies are required before any new save; unsupported legacy data is preserved for a separately reviewed transition. The [API](api-contracts.md#implemented-versioned-draft-saving) defines observed error behavior.

### Published content save boundary

`20261104010000_published_article_edit.sql` expands the existing private receipt operation check to `save_published` and adds a distinct authenticated RPC. No existing article row or revision is rewritten. The published save keeps slug, status and `published_at` fixed; a changed edit atomically updates allowlisted fields, links, body-image references, revision, audit and receipt. The private publication-readiness predicate checks nonblank canonical text, selected active references, finalized body assets and a finalized main image. It is reused by publication. Rollback requires stopping published-save callers, dropping the new RPC/predicate, removing only `save_published` receipts, and restoring the prior receipt check constraints; existing draft receipts remain compatible.

### Owner publish and archive boundary

`20261104020000_article_lifecycle.sql` extends private receipt operations with `publish` and `archive` and adds two authenticated RPCs over a private transition helper. Existing rows and receipts remain intact. Publish sets `status=published` and `published_at`; archive sets `status=archived` and `archived_at` while retaining the first publication timestamp. Both preserve slug/owner, advance `edit_version` once, and capture snapshot revision, audit, and receipt in one transaction. Rollback requires stopping lifecycle callers, dropping the two public RPCs and private helper, deleting only lifecycle receipts, and restoring the previous receipt operation constraints. Existing article state must not be reversed automatically.

### Administrator restore boundary

`20261105010000_restore_article.sql` extends the private receipt operation check to `restore`, replaces the existing private transition helper with the administrator-only archived-to-published case, and adds the narrow authenticated restore RPC. Existing article rows and prior receipts are unchanged. Restore rechecks publication readiness, retains `published_at`, clears `archived_at`, increments `edit_version` and captures a revision, audit event and receipt atomically. Rollback requires stopping restore callers, dropping the restore wrapper, removing only restore receipts and replacing the helper and operation checks with their Task 6 definitions. Already-restored articles need a separate editorial decision; rollback must not silently archive them.

### Archived deletion and media retention

Task 15 retains article-ID and public-slug tombstones, opaque deletion receipts, a permanent media-key ownership registry and a permanent cleanup ledger. Deleting an archived article removes its revisions and article associations, while existing audit events, Auth identities and request receipts survive. Asset retirement records exact object keys transactionally; deleted-article prefix records permit recurring discovery of late or previously untracked uploads. Worker leases and attempt metadata are operational state, not evidence of final erasure. The deletion RPC requires a recently healthy cleanup worker. See the [Task 15 plan](superpowers/plans/2026-11-07-archived-article-deletion.md).

### About page image

`private.site_about_image` holds the single administrator-set About page image as re-encoded WebP bytes plus alt text, with no direct grants; it is read only through functions (`20261124010000_site_about_image.sql`).

### Article correction history

`private.article_correction_history` (`20261128020000`) keeps every change to an article's correction: previous and new text (null for none or cleared), the acting user's UUID (no foreign key, so it survives account erasure), the request ID and a timestamp. `article_id` is a plain uuid without a foreign key, and the table is unique on (`actor_user_id`, `request_id`), so retries add nothing. It is append-only, rows are kept after the article is deleted, RLS is enabled with no policies and no application role can read it; `set_article_correction` writes it in the same transaction as the change.

### Review-pass database additions (2026-11-28)

- `pg_trgm` is installed in the `extensions` schema, with GIN index `articles_title_lower_trgm_idx` on `lower(title)` of `public.articles`. It serves administrator title search (`search_admin_articles`, `20261128060000`); contract in [api-contracts.md](api-contracts.md).
- Private helpers, none granted to any application role: `private.strip_image_names(jsonb)` removes the image `name` attribute at every depth (`20261128040000`); `private.draft_has_edge_space(text)` is the explicit edge-space test shared by the draft validators (`20261128010000`); `private.draft_is_blank(text)` is the explicit Unicode-space blank test used by the publish-readiness and main-image alt and credit checks (`20261128050000`). The table CHECK constraints on `article_main_images` still use POSIX `[[:space:]]`.

### Site information

Task 14 adds one permission-closed `site_information` record with an edit version and nullable mission, contact email, Instagram URL, and submission instructions. Mission and instructions are plain text of at most 5,000 characters; email is at most 254 characters and Instagram URL at most 255. Unknown values stay null. Private request receipts bind an administrator's request ID and payload to the committed result. See the [Task 14 plan](superpowers/plans/2026-11-07-admin-site-information.md).

### Phase 4 verification corrections

`20261109010000_trusted_media_actor_locks.sql` retains supplied-actor Auth/membership/profile locks for the existing trusted media functions. `20261109010100_active_profile_reads.sql` adds active caller-profile checks to the existing read predicates. They preserve public signatures, grants and stored rows; no new public mutation or schema backfill is added. See [Phase 4 verification](reviews/phase-4-editorial-workflow.md).

## Private search index foundation (Phase 5 Task 16)

No source table/column or application grant changes. Five GIN expression indexes cover published article title/excerpt/meta-description/canonical body words and active profile/section/category names plus tag names. Canonical extraction reads validated text nodes and captions only; arbitrary JSON/attributes, revisions, SEO keyphrase and identity fields are excluded. Current association joins supply public labels without copying them onto articles. Private candidate IDs remain inaccessible to anonymous/authenticated callers until the separate bounded public search operation exists.

[ADR 0010](decisions/0010-private-search-lexeme-indexes.md) owns normalization, size-limit and rebuild decisions. The [Task 16 plan](superpowers/plans/2026-11-10-search-index-foundation.md) records migration compatibility, query measurements and exact checks. Private helpers and indexes add no public generated-type fields.

Explicit interrupted-upload cancellation uses the existing uploading → deleting state transition, followed by row deletion and the existing permanent retired-key registry/ledger trigger. No table, column, retention timer or application grant changes. See the [recovery plan](superpowers/plans/2026-11-11-recovery-cleanup-fixes.md).

## Optimization support

`20261111060100_upload_processing_admission.sql` adds private `upload_processing_limits`, keyed to Auth user with cascading deletion, a window start and bounded attempt count. It is separate from draft-write quota and has no application table grants. `20261111060200_admin_article_pagination_index.sql` adds `articles_updated_page_idx(updated_at DESC,id DESC)` without changing pagination, RLS or article data. The index adds storage and write maintenance; the existing OR continuation predicate still filters newer rows. Design measurements and rollback are recorded in the [optimization plan](superpowers/plans/2026-11-11-low-priority-optimizations.md).

## Author-created guest contributors

Since 2026-11-16 these are one-off credits: each typed name creates its own credit-only profile (no account link) and is not reused across articles or suggested by search. Credit-only profiles are hidden from anonymous profile reads, so they have no public page. Existing guest credits were not rewritten; they follow the same rules. A bounded cleanup removes one-off credits after 30 days only when a private marker proves one-off creation and no current article or revision refers to the profile. The marker survives the creator’s account erasure. Frozen slugs, article ownership, publishing attribution, and stored photos also keep a profile from being removed.

Active members can search active profiles through `search_contributors(text)`, a bounded ten-result substring projection returning only ID, display name and slug. `create_guest_contributor(uuid,text)` accepts a request UUID and the existing trimmed 1–120-character profile-name contract, creates a separate no-login guest profile with the existing slug allocator. Actor/request receipts bind exact payloads and preserve replay; creation writes one profile audit event. Administrators retain profile editing/deactivation. Credits still grant no permissions. See the [editor plan](superpowers/plans/2026-11-12-editor-tags-contributors-photo.md).

## Main-photo caption

The caption migration adds nullable `article_main_images.caption`. Main-photo write fingerprints bind caption alongside asset/alt/credit; snapshots and the published-only detail projection include it. Existing rows and historical snapshots remain valid with no caption. Caption precedes credit in the article figure caption. See the [editor plan](superpowers/plans/2026-11-12-editor-tags-contributors-photo.md).

## Published main-photo mutations

Published owners/administrators may reserve, process, finalize, attach, replace and remove main images using the existing media tables and caption-aware versioned RPC. Article identity, publication timestamp and ownership remain fixed. Changes capture a revision and audit atomically; retained revision media references continue blocking cleanup even after replacement/removal. New finalized assets stay private until a current published reference exists. No new table or retention period is introduced.

## Profile photos

`private.profile_photos(profile_id, bytes, updated_at)` holds one processed WebP per profile (at most 512 KB; deleted with the profile). It has no direct grants. `public.profiles.photo_updated_at` records when it last changed and is readable by anonymous and authenticated roles, like other public profile fields. Migration `20261117030000_profile_photos.sql`.

## Unused image expiry log

Migration `20261118010000_expire_unused_uploads.sql` adds the expiry functions; `20261120010000_media_review_hardening.sql` adds `media_assets.expiry_attempted_at` (rotates failed rows to the back of the claim window), drops the write-only `private.media_expiry_log` (the cleanup ledger already records each expired key), and adds an index on the cleanup ledger claim ordering.

## Author credit links

Migrations `20261130040000_author_credit_links.sql`, `20261130050000_author_credit_commands.sql` and `20261130060000_author_credit_erasure.sql` add `private.profile_credit_links` ([ADR 0018](decisions/0018-author-credit-links.md)). Each row connects one credit-only profile to one author page, and stores who connected it and when. RLS is on, and no role has grants. Connecting or disconnecting a credit does not change articles, credits, revisions or profiles.

A credit can be connected only if it is active, used on an article and has no account. It must have a `guest_credit_provenance` marker. It must not own articles, be the recorded publisher of one, or be a page that other credits connect to. If the unused credit cleanup removes a credit, its link is removed too. If the page is hidden or its member is deactivated, the name becomes plain text but stays connected.

Connecting and disconnecting add `profile.credit_connected` and `profile.credit_disconnected` audit events for the page. Their details include only the credit's ID. When a member's account is erased, each connected credit becomes "Gavel contributor" with an `erased-` address. Its name and address are also replaced in the saved `create_guest_author` result, its `demo_import_profiles` row and marker are deleted, and the link is removed. This cannot be undone.

## Invited author pages

Migrations `20261130070000_invited_author_pages.sql`, `20261130080000_invited_author_page_commands.sql` and `20261130090000_invited_author_page_takeover.sql` add `profile_id` and `page_public` to `private.membership_invitations`. The page is a separate profile with no account, so it can never pass an access check. Only a live invitation can have a public page. A public page can belong to only one invitation. `profile_id` stays after a page is removed, so an administrator can reuse it.

`private.is_public_author_page(profile_id)` is the only public page rule, and replaces `has_public_author_page`. The profile must be active and not hidden. A profile with an account needs an active membership. A profile without one needs an invitation with `page_public` set.

A trigger on invitations covers every way they can end. Removing a page or ending the invitation makes the page private and deletes its credit links. At the first sign-in, `claim_invitation` gives the account the same profile, so its address, name and links stay. The role comes from the invitation. Correcting the name on an invitation also updates its public page, but not its address. A page gets the next available address, such as `jane-doe-2`, because there is no proof that a credit's address was never public.

If the account already has a profile, it keeps that profile. The page becomes one of its credits, and its links move with it. The app should never reach this case, so there is no redirect from the page's old address.

Creating and removing pages add `profile.page_created` and `profile.page_removed` audit events. They include the invitation's ID, not a name or email. A creation event also records that the person was told first and whether a page was reused. Removing a page does not add an event for each credit it disconnects. Removing an invitation adds only the invitation event. Account erasure also anonymizes any page for the same email or user that was never taken over, and the credits connected to it.

## Reader messages

Migrations `20261130010000_reader_messages.sql` and `20261130020000_reader_inbox.sql` add `private.reader_messages`: type, sender name and email, subject, message, a unique request ID from the form, a version, when it arrived, and when it was closed (null while open). It stores no IP address, user agent or account. RLS is on and no role has grants, including `service_role`. It is used only through the [functions](api-contracts.md#reader-messages).

Closing, reopening and deleting add `reader_message.*` audit events with the staff member and message ID. They never include the reader's details or message. The article and member activity pages do not show these events.

`20261130030000_reader_message_cleanup.sql` adds daily automatic deletion. A closed message is deleted 90 days after closing. An open one is deleted 365 days after it arrived. Reopening clears the closing time, so the arrival date applies again. Automatic deletion adds no audit event. Backups keep deleted messages until those backups expire.
