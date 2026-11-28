# Raw report: architecture-reviewer (2026-11-28, working tree on a05d5f2)

Condensed copy of the reviewer's final message. No Critical or High. No checks run.

- ARCH-001 Medium, confirmed: three hand-kept copies of the draft-body rules (stored validator redefined in 8 migrations, write validator, TypeScript); stored validator gates every public article read, so a tightening can turn published articles into "unavailable". Fix: one source of truth; hosted count query in future tightening migrations.
- ARCH-002 Medium, probable: every public page view is a live DB call (force-dynamic, no-store reader); no capacity statement in docs/deployment.md. Fix: write a capacity model; consider short cache for one data function; load test.
- ARCH-003 Low, confirmed: correction history `article_id ... on delete cascade` loses the accountability record when an archived article is deleted (docs/data-model.md:219 says so). Policy decision.
- ARCH-004 Low, confirmed: correction limits counted in UTF-16 units in TS (article-correction-actions.ts:29-39) and code points in SQL (`char_length`).
- ARCH-005 Low: TypeScript article-permissions mirror has no shared case table with SQL article_authority (submit already differs, R-38).
- ARCH-006 Low: error-code union and `known` array in actions maintained by hand; no shared code table in docs/api-contracts.md; an unknown code becomes "unavailable".
- ARCH-007 Low, confirmed: `import_demo_article` takes weaker locks (not 106 or 107) and stays executable by service_role; R-35 decision.
- ARCH-008 Low, confirmed: draft-contract-check and draft-editor-check hard-code the container name (same as TEST-005).

Handoffs: docs/data-model.md and api-contracts.md do not mention 20261128010000 or `private.draft_has_edge_space`; `/api/health` unthrottled DB read.
Decision challenge: ADR 0015 note keeping `import_demo_article` in production (see ARCH-007).
Not examined: hosted DB, pgTAP/Playwright runs, db:types:check, most of the 166 migrations in full, C-25 list scopes, receipt retention (C-18).
