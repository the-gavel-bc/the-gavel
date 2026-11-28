# Security review: area 6 (homepage curation) and area 7 (taxonomy and tags)

Code root: /private/tmp/the-gavel-uiux. Read-only. Prefix SEC-. Known and not repeated: C-10, C-11, D-04, D-08, D-09, D-10, D-11, D-12, D-13 (profile functions only), D-28.

SEC-001 | Medium | Medium | Probable
Title: Taxonomy and homepage RPCs take the global advisory lock before the administrator check
Where: supabase/migrations/20261107020300_homepage_scoped_delete.sql:22-25; 20261116030000_taxonomy_create_and_tags.sql:41-49, 110-120; 20261117020000_taxonomy_delete.sql:26-34; 20261111050100_admin_input_guards.sql:21-29
Problem: Each function checks only `private.has_eligible_identity()` (any confirmed Google bc.edu account), then runs `pg_advisory_xact_lock(72300320261107)` (manage_tag also takes `72300320261112`), and only afterwards checks `is_active_administrator()`. The grants are `to authenticated`.
Path to failure: Any signed-in bc.edu user, including a non-member, calls `save_homepage_selections`, `create_taxonomy`, `merge_tags`, `delete_taxonomy`, `update_*_taxonomy` through PostgREST in a loop with random request ids. Each call queues on the same lock used by membership, site information, profile, article deletion and cleanup writes. Calls to `merge_tags`, `rename_tag` and `delete_unused_tag` also hold the tag-creation lock that `ensure_tag` needs, so editors' tag creation stalls.
Checked and not mitigated by: The server actions check the role, but a client can call the RPC directly. There is no rate limit on these functions (the draft budget applies only to draft writes). The final admin check returns `forbidden` but the lock is already taken.
Impact: Any bc.edu account can slow or stall unrelated administrator writes and tag creation. Each call is short, so this needs volume. It is the same class as D-13, in functions D-13 does not cover.
Fix: Before the lock, return `forbidden` if `not private.is_active_administrator()` (a cheap read), and keep the existing recheck after the lock.
Test: pgTAP: as an author and as a non-member eligible identity, call each function and assert `forbidden`. Add a check that `pg_locks` shows no advisory lock after the call, or a source test asserting the admin check precedes the lock.
Verify: Run the new pgTAP file on a clean database.
Complexity: Small   Regression risk: Low
Related: D-13, C-12

SEC-002 | Low | Medium | Confirmed
Title: Stored request receipts are replayed before the administrator check
Where: 20261116030000_taxonomy_create_and_tags.sql:42-49 and 113-120; 20261117020000_taxonomy_delete.sql:27-34; 20261111050100_admin_input_guards.sql:22-29 (homepage saves check authority first, at 20261107020300:25-27)
Problem: The receipt lookup `where actor_user_id=actor and request_id=p_request_id` comes before the role check, and returns `receipt.result` with `replayed:true`.
Path to failure: An administrator who has since been demoted or deactivated resends an old request id and its payload. It gets `ok:true` with the stored result (created item id, slug, moved count) instead of `forbidden`. Receipts are keyed by actor, so there is no cross-actor replay. No state changes.
Checked and not mitigated by: The server action checks the current role, but the RPC can be called directly. Nothing deletes receipts when a role changes.
Impact: Stale success for a revoked administrator, and a replay of resource ids. A client that retries after a demotion reads this as success. Bounded.
Fix: Move the administrator check above the receipt lookup in the four functions, as the homepage function does.
Test: pgTAP: create a section as an administrator, demote the user, replay the same request id, assert `forbidden`.
Verify: Run the pgTAP file.
Complexity: Small   Regression risk: Low
Related: SEC-001 (same edit)

SEC-003 | Low | High | Confirmed
Title: ensure_tag accepts control characters that rename_tag and create_taxonomy reject
Where: supabase/migrations/20261112050000_ensure_tag.sql:25-29; src/shared/taxonomy/ensure-tag/ensure-tag.ts:3-6; compare 20261116030000_taxonomy_create_and_tags.sql:30 and 99-102 (`p_name ~ '[[:cntrl:]]'`)
Problem: `ensure_tag` only collapses `[[:space:]]+`, trims and checks length 1 to 120. It does not reject `[[:cntrl:]]` (for example ESC, BEL, DEL, C1 characters). The zod schema is the same. Any author can store a tag with such characters. NUL is the exception, because Postgres rejects it.
Path to failure: An author submits a tag name containing C0 or C1 control characters. It is stored and shown on the public tag page, in article tag lists and in the admin list. An administrator who tries to rename it to a clean name works, but the stored name can never be re-entered through the form, because the admin forms forbid it.
Checked and not mitigated by: The table check only forbids leading or trailing whitespace and bounds length. React escapes output, so there is no markup injection, and `plainText` in public-metadata sanitizes metadata.
Impact: Inconsistent catalog data and odd rendering in logs, exports and screen readers. Not exploitable for injection.
Fix: Add `or normalized ~ '[[:cntrl:]]'` to the ensure_tag guard and the matching zod refine. Cover invisible format characters with the shared rule planned for D-11.
Test: pgTAP: `ensure_tag(E'a\u0007b')` returns `invalid_input`. Unit: `tagNameSchema` rejects it.
Verify: Run the new tests.
Complexity: Small   Regression risk: Low
Related: D-11

SEC-004 | Low | High | Confirmed
Title: Administrators can create the 101st active section and take down the public homepage
Where: supabase/migrations/20261116030000_taxonomy_create_and_tags.sql:23-90 (no count check); 20261109090100_public_homepage.sql:6-8; src/backend/public-homepage/public-homepage.ts:28 (`.max(100)`)
Problem: `get_public_homepage` returns `{"kind":"unavailable"}` when more than 100 sections are active. `create_taxonomy` and `update_section_taxonomy` (reactivation) have no cap, and the admin form does not warn.
Path to failure: An administrator creates or reactivates a section until 101 are active. Every public homepage request then renders "unavailable", with no error to the administrator.
Checked and not mitigated by: The navigation reader may have its own limit (D-28), but nothing blocks the write.
Impact: Public homepage outage caused by a legitimate admin action. Unlikely in a student newspaper, but the failure is silent and hard to diagnose.
Fix: In `create_taxonomy` and the reactivation branch, return `conflict` when 100 sections are already active.
Test: pgTAP: with 100 active sections, create returns `conflict` and the homepage still returns `ok`.
Verify: Run the pgTAP file.
Complexity: Small   Regression risk: Low
Related: D-28

## Handoffs
- Logic: `delete_unused_tag` checks only `article_tags`, and `manage_tag` catches only `unique_violation`, so another referencing row would end as a generic "unavailable" (20261116030000:94-170). Not confirmed that another referencing table exists.
- Observation for C-10: `/tags/[slug]` (src/backend/public-articles/public-tag-archive/public-tag-archive.ts:33-38) returns a page for any tag row, including tags no published article uses, so an author-created tag name becomes a public, indexable page.

## Decision challenges
None.

## Examined with no findings
- Homepage save (`saveHomepageAction`, `save_homepage_selections` in 20261107020300): administrator and active-profile checks at both layers, strict zod (uuid ids, at most 4 per group, no duplicates, version range), SQL repeats the array checks, published-only check, receipts keyed by actor with a payload hash (replay across actors impossible), audit row written, anon, public and authenticated revoked then granted to authenticated only.
- Homepage readers: `get_admin_homepage_curation` is administrator-only and returns only id, title, status. The public homepage RPC and its zod schema (slugs, 120 code point names, uniqueness) are consistent with the database constraints. Curated values reach the page only through React escaping, `plainText` metadata and an escaped sitemap; there is no JSON-LD or `dangerouslySetInnerHTML` in `src`.
- Story library action and its inputs: administrator check, then `getAdminArticlesPage` re-checks it. The search regex `[\p{L}\p{N} '-]` excludes `%`, `_`, `\`, `,` and `()`, so there is no LIKE wildcard or `.or()` filter injection. The cursor is base64url JSON, bounded, bound to the status and search, and checked for a uuid and a timestamp before it enters the `.or()` string. Errors are mapped to codes, not messages.
- Taxonomy readers and writes: `list_admin_taxonomy` is administrator-only with a limit range check. The cursor is a validated uuid. Names, slugs and order values are bounded at both layers. Delete protects used items. Public pages are dynamic, so renames show immediately.
- `ensure_tag`: member and rate-limit checks at both layers, length and uniqueness enforced; creation volume is D-08.

## Not examined
Runtime behavior (no database or tests run); the editor tag picker and the `articles` save paths that write `article_tags`; the full text of `create_taxonomy` tests; the admin pages' client components.

## Top five
1. SEC-001
2. SEC-002 (same edit as SEC-001)
3. SEC-003
4. SEC-004
