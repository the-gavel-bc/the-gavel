# Area 9 security review: site information and admin audit log

Code root: /private/tmp/the-gavel-uiux. Read-only review, no execution.

SEC-001 | High | High | Confirmed
Title: Article activity page fails to load for every administrator once a submit, return or image-purge event exists
Where: src/backend/articles/admin-audit/admin-audit.ts:12-19 and :44-51; supabase/migrations/20261120010000_media_review_hardening.sql:209-245
Problem: The SQL reader `list_article_audit_events` now returns nine actions (adds `article.submitted`, `article.returned`, `article.image_purged`). The TypeScript `auditActionSchema` still lists six, and `rowSchema.action` is `auditActionSchema`. `z.array(rowSchema).parse(data)` throws on the first unknown action, and the surrounding `catch` rethrows "Unable to load article activity."
Path to failure: An author submits a draft (the lifecycle RPC writes `article.submitted`, media_review_hardening.sql:488-489), or an editor returns it, or an administrator runs `purge_article_image`. The newest page of activity then contains an unknown action. The page shows the error panel. Paging cannot skip the row because the failing parse covers the whole page, so the audit view is unusable until that row ages out of the first pages, and older pages containing such rows also fail.
Checked and not mitigated by: The filter pills and labels (`labels[event.action]` in the UI) also lack the three actions, so they cannot be filtered or shown. pgTAP 021/065 exercise the SQL only; the unit test uses six actions. Neither catches the contract drift.
Impact: The administrator's only view of article activity breaks in normal operation, including the takedown record (`article.image_purged`) that the audit exists to show. An audit that cannot be read is no audit.
Fix: Add the three actions to `auditActionSchema`, to the `labels` map and the filter pills (and `data-action` styling). Decide whether `article.owner_changed` (written by reassignment, excluded from the SQL reader and its pgTAP rejection test 021:48) should also be listed; see SEC-002. Prefer deriving the TypeScript list from one shared constant used by the page, the schema and the tests.
Test: Unit: feed `listAuditEvents` rows with each of the nine SQL actions and assert they parse and render with a label. Add a pgTAP or Vitest parity check that the SQL action list equals the schema enum.
Verify: Submit, return and purge on a local database, then open /dashboard/admin/audit and filter by each.
Complexity: Small   Regression risk: Low
Related: SEC-002

SEC-002 | Medium | Medium | Confirmed
Title: Ownership reassignment is audited but invisible in article activity
Where: supabase/migrations/20261120010000_media_review_hardening.sql:209-245 (reader allowlist and `p_action` check omit `article.owner_changed`); supabase/tests/021_article_audit_read.test.sql:48
Problem: `article.owner_changed` rows are written (seven migrations reference it) but the reader filters them out and rejects them as an action filter, by an earlier decision ("unimplemented action").
Path to failure: An administrator reassigns an article to another author. The event is stored and never shown in the admin audit, so a reassignment (a privilege-relevant action) leaves no reviewable trace in the UI.
Checked and not mitigated by: No other reader exposes it (grep of `src` finds no consumer). I could not find a decision record that says it is deliberately hidden; docs/security-and-permissions.md:229 only says "rejects unimplemented actions".
Impact: Reduced accountability for an administrator action. Bounded: the rows exist for database inspection.
Fix: Add `article.owner_changed` to the SQL allowlist, the filter check, the TypeScript enum and labels together with SEC-001. If it is deliberately hidden, record that in docs.
Test: pgTAP: an `owner_changed` row appears in the unfiltered list and under its filter.
Verify: Reassign an article, then see it on the audit page.
Complexity: Small   Regression risk: Low
Related: SEC-001

SEC-003 | Low | Medium | Probable
Title: Audit search scans every article event with computed date strings and unindexed `ilike '%term%'`; audit table has no retention
Where: supabase/migrations/20261117040000_article_audit_search.sql:44-60 (carried into 20261120010000:226-243); supabase/migrations/20261021040000_content_history.sql:15-29
Problem: With a search term, every candidate event evaluates a name `ilike`, a correlated `articles` title `ilike`, and a six-way `to_char` concatenation with `ilike`, with no trigram index and no cap on scanned rows. Each article save writes an `article.updated` row, and rows are never pruned (no retention, `on delete restrict` on actor).
Path to failure: Over years the table grows to many thousands of rows; each administrator search is a full scan. Only administrators can call it, the term is at most 80 characters, and wildcards are escaped (injection is not possible), so this is a cost and availability concern, not an exposure.
Checked and not mitigated by: Administrator gate, 80-character limit, `limit` capped at 51. No statement timeout seen on the RPC. Needs a measurement (see Test).
Impact: Slow admin page under growth; a compromised administrator account could repeat the search to load the database.
Fix: Cheapest first: keep as is until measured. If needed, search a date range instead of string matching and add `pg_trgm` on article titles. Decide a retention rule with the audit erasure decision (C-19 in DEFERRED.md) rather than here.
Test: `EXPLAIN (ANALYZE)` with about 100,000 seeded events and a worst-case term such as `zz`.
Verify: Search under 200 ms at that size.
Complexity: Medium   Regression risk: Low
Related: DEFERRED C-18, C-19, C-25

SEC-004 | Low | Medium | Confirmed
Title: Site text rules reject `<` and `>` but allow other markup-capable or direction-changing characters
Where: supabase/migrations/20261112010000_site_social_links.sql:44-49 (mission, instructions); src/shared/site-information/site-information/site-information-command.ts:7-16
Problem: Control characters (`[[:cntrl:]]`, `\p{Cc}`) and angle brackets are blocked. Unicode format characters (right-to-left override U+202E, zero-width and bidi isolates) are not, and `&` text is stored raw.
Path to failure: A compromised or careless administrator pastes text with a bidi override into the mission. It renders on the about page, in the footer on every public page, and as the meta description. React escapes the text, so there is no script injection; the effect is visual spoofing only.
Checked and not mitigated by: React text rendering (safe, no `dangerouslySetInnerHTML` in the consumers I read); CSP. Nothing strips format characters.
Impact: Cosmetic spoofing by an administrator only; no anonymous input reaches this path.
Fix: Reject `\p{Cf}` in the shared schema and the SQL (`[​-‏‪-‮⁦-⁩]`), mirrored in the public projection.
Test: Command schema and pgTAP: a mission containing U+202E returns `invalid_input`.
Verify: Save attempt fails; existing values unchanged.
Complexity: Small   Regression risk: Low
Related: none

SEC-005 | Informational | High | Confirmed
Title: Site save audit event records no before or after, so an administrator cannot see what changed
Where: supabase/migrations/20261112010000_site_social_links.sql:109-111; src/frontend (audit reader lists only article events)
Problem: `site_information.updated` stores actor, time and correlation id only (a deliberate "without copying settings text" design, docs/security-and-permissions.md:279). It also has no reader: the article activity page lists article events only, so site changes can be read only through database access.
Path to failure: A malicious edit of the contact email or a social link (a plausible phishing redirect for readers) leaves a trail nobody can review in the product.
Checked and not mitigated by: URLs are limited to official hosts (instagram, open.spotify, linkedin, facebook), but the path is free, so a look-alike profile is possible; the email is any valid address.
Impact: Detection gap for the one anonymous-facing, administrator-written setting.
Fix: Optional. Add a site activity listing (event, actor, time) beside membership activity, or store a hash of the new values. Not needed for MVP unless you want review of public contact changes.
Test: n/a (observation).
Verify: n/a.
Complexity: Medium   Regression risk: Low
Related: none

## Handoffs
- src/frontend/features/articles/components/admin-audit/admin-audit.tsx and the lifecycle UI: add labels and styling for the new actions (UX lane, see SEC-001).
- supabase/migrations/20261112010000_site_social_links.sql:112 stores `exception when others` as `unavailable` and logs only SQLSTATE (fine); no issue, noted for the database lane.

## Decision challenges
None.

## Examined with no findings
- Site information writes: administrator-only at both layers. Server action checks `getCurrentAccess` (active, administrator) and the RPC re-checks `private.has_eligible_identity()`, `is_active_administrator()` and an active profile under an advisory lock. Table `site_information` and receipts have RLS on and all grants revoked; the two RPCs are executable by `authenticated` only (not anon). Checked deeply.
- Validation: SQL and Zod rules match (mission and instructions 1 to 5000 characters, no `<>`, no control characters; email rule shared; Instagram, Spotify, LinkedIn and Facebook limited to `https` and official hosts, 255 characters). No `javascript:` or `data:` scheme can be stored. `strictObject` on the command. Versioned write with receipts (request-conflict, replay, version overflow) read in full.
- Anonymous reads: only `get_public_site_navigation` (anon-executable) re-validates every field and returns null for bad stored values; `get_site_information` (all fields) is administrator-gated. Public consumers (about page, how-to-submit, footer, social links, metadata, sitemap) render text through React, build mail links with `contactMailto` (validated ASCII, local part encoded) and use stored URLs only after the strict Zod re-check. One bad field makes the whole navigation `unavailable`, which the pages handle with a retry panel. Checked at moderate depth.
- Audit reads: administrator-only at both layers (`audit_events_administrator_read` policy; RPC `is_active_administrator()` with `search_path=''`; page and `listAuditEvents` re-check the role). Reader returns display name or "Former member", never actor ids, emails, correlation ids or bodies. Search escapes `\`, `%`, `_`, caps at 80 characters, restricts characters in Zod; cursor is strict base64url JSON bound to the action and search and fully validated. Checked deeply.
- Audit integrity: authenticated has `select` only, with no insert, update or delete grant or policy; no migration deletes or updates rows; the action and resource constraint is allow-listed and includes site, taxonomy, homepage, membership and profile events. Events exist for publication-date saves (`article.updated`), submit, return, restore, delete and image purge. There is no tamper-evidence trigger for the table owner or service role (acceptable for this scale; noted only).
- Deleted-article events survive (resource id kept, `article_exists` false, title not shown).

## Not examined
- Runtime behavior (no execution); the pgTAP and unit test bodies beyond 021/065 were skimmed only.
- Admin audit CSS and form markup beyond the lines grepped; `publicPageMetadata` description truncation (the full mission, up to 5000 characters, is passed in as a description; I did not confirm that it is truncated).

## Top five
1. SEC-001 (fix the enum; the audit page breaks as soon as one submit exists)
2. SEC-002 (make reassignment visible)
3. SEC-004 (bidi characters, small)
4. SEC-005 (decide whether site changes need a reader)
5. SEC-003 (measure before changing)
