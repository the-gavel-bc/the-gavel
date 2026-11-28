# Raw report: business-logic-reviewer (2026-11-28, working tree on a05d5f2)

Condensed copy of the reviewer's final message. Static review only.

- LOGIC-001 Medium, confirmed: typeahead (20261126010000_keyword_search_suggestions.sql:24-31) picks ids with only status=published, then `homepage_card_map` returns null when any id is dropped (inactive section or owner, bad image), so the whole prefix returns `unavailable`. Fix: add `private.is_homepage_card_eligible(a.id)` to the WHERE; pgTAP case.
- LOGIC-002 Low, confirmed: anonymous `get_public_article` still returns editor-only image `attrs.name` (20261124020000_article_corrections.sql ~160); only the TypeScript adapter strips it.
- LOGIC-003 Low, probable, needs runtime check: `is_publication_ready` and main-image checks use locale-dependent `[[:space:]]` (20261104010000:19,24; 20261102010200:5-8; 20261119020000:448), so NBSP-only text or alt can pass.
- LOGIC-004 Low, confirmed: docs/security-and-permissions.md:372 says profile photos are reauthorized on every request; :308 and api-contracts.md:347 say five-minute cache; api-contracts.md:261 wording about no-store Storage download.
- LOGIC-005 Low, probable: correction length counted in UTF-16 units in TS/client vs code points in SQL (same as ARCH-004).
- LOGIC-006 Informational: footer year uses UTC (site-footer.tsx:118) while site clock is Eastern.

Handoffs: `save_homepage_selections` maps every exception to `unavailable` instead of `retryable` (20261122000000:65); new document-level Escape listener in draft-body-image-control may close image settings while a confirm dialog is open; `/api/health` uncapped read.
Examined, no findings: lifecycle transitions, authority matrix, slugs, publication date, staff and invitations, homepage slots, corrections, expiry, orphan credit sweep, edge-space migration, image query parsing.
Not examined: pgTAP/Playwright/hosted DB, draft-form lock predicates, media upload/finalize/removal flows, taxonomy redirects, demo import, erasure beyond history table.
