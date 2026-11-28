# Raw report: code-quality-reviewer (2026-11-28, working tree on a05d5f2)

Condensed copy of the reviewer's final message. Grep-level; no checks run; unused-export items are probable (knip not installed).

- QUAL-001 Medium, confirmed: upload pipeline duplicated in article-media.tsx:108-170 and draft-body-image-control.tsx:240-300; 4xx copy already differs (400/413 vs every 4xx), 429 string repeated three times.
- QUAL-002 Medium: DraftBodyImageControl (~550 lines) and ArticleMedia (~470 lines) are single functions; sequence after QUAL-001.
- QUAL-003 Low, confirmed: eight hand-rolled cursor decoders repeat the base64url and JSON envelope (list in report); draft-cursor.ts is precedent.
- QUAL-004 Low, confirmed: about 17 `as string` casts hide nullable RPC args (site-information-actions.ts:35-41 and others); SQL accepts null, generated type says string.
- QUAL-005 Low, confirmed: draft-action-contract.test.ts in shared imports a backend test client.
- QUAL-006 Low, confirmed: docs/deployment.md:35-37 say media-admin.ts is the sole service-role constructor, but orphan-credit-cleanup/route.ts imports createServiceSupabaseClient directly; doc omits startup.ts env reads. Handoff to security.
- QUAL-007 Low, probable: dead `src/frontend/lib/supabase/browser.ts`, unused ArchiveIcon, and exports used only in-file.
- QUAL-008 Low, confirmed: About image and profile photo routes duplicate scaffolding; serve caps (1_048_576, 524288) are literals mirroring SQL.
- QUAL-009 Low, confirmed: public-cache.ts NO_STORE constant not used by ten other routes carrying the same header; wrong module home.
- QUAL-010 Low, probable: dashboard and reader CSS copy a parallel palette; brand colour differs (#1e4aa8 vs #164f86); 168 hex fallbacks. Needs owner decision.
- QUAL-011 Low, confirmed: 6 `*-action.ts` vs 17 `*-actions.ts`; 37 deep relative imports.
- QUAL-012 Low, confirmed: truthiness-only assertions (use-draft-command.test.ts:119, staff-roles.test.ts:12, startup.test.ts:15,41 asserts no warning).

Examined, no findings: frontend-to-backend boundary, `any` usage, result-type consistency, CSS modules, cron guards.
Not examined: database.types.ts drift, all 52 client components, scripts/ and supabase/tests duplication, e2e duplication.
