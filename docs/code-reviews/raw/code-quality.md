# Raw report: code-quality-reviewer (2026-11-28, main a05d5f2)

Condensed copy of the reviewer's final message (ID, severity, confidence, location, problem, fix); the full text is in the session transcript. Read-only; knip is not installed so unused-export checks were by grep.

QUAL-001 | Medium | Medium | Probable. The SQL read validator checks edge whitespace with a POSIX class, not the explicit set used by TypeScript and the write path. Where: migrations/20261127010000_body_image_credit_name.sql:140, 144, 149, 154 (private.is_valid_draft_document) vs :33, 37, 43, 48 (write) and draft-contract.ts:125-126, 133-147. [[:space:]] depends on DB locale and excludes U+00A0, U+2007, U+202F, U+0085. A body saved before 20261121150000 with a leading/trailing NBSP in alt/caption/credit/name passes the publish and lifecycle gates (is_valid_draft_document) but the TS read check rejects it, so getDraftEditorData (draft-queries.ts:258) returns unsupportedContent and the editor cannot open the article. Legacy rows only. Fix: use the same explicit-set edge check in the read function or share one helper (QUAL-002). Regression risk Medium (check existing rows first).

QUAL-002 | Medium | High | Confirmed. The two SQL draft validators are near copies, and parity relies on hand sync, which has already drifted. Where: 20261127010000:6-106 (write) and :108-205 (read); diff differs only at the edge-space checks, link-text check (:66-67) and a comment. Fix: one core function with p_strict gating write-only checks plus two thin wrappers with existing names and grants. Test: pgTAP parity table through both wrappers. Complexity Medium, regression risk Medium. Related QUAL-001, ARCH-006.

QUAL-003 | Medium | Medium | Probable. Image file names truncated by UTF-16 units can leave a lone surrogate in the stored body. Where: draft-body-image-control.tsx:44-50 (.slice(0, 200) at :48), used at :208 and :315; draft-contract.ts:139-147, 149-162. scalar() counts with Array.from and does not reject lone surrogates; Postgres jsonb rejects an unpaired \ud83d, so the save fails on every retry until the image is removed. Fix: Array.from(cleaned).slice(0, 200).join(""). Needs runtime check. Same as LOGIC-003.

QUAL-004 | Medium | High | Confirmed. DraftForm repeats busy and dirty lock predicates in four places with diverging members, and the same fieldset expression three times. Where: draft-form.tsx:149-157, :174-175, :226-238, :596-608, :433-437, :526-530, :513-517; hasSelectionErrors :139 recomputed :277. Seven loosely related booleans against the coding-style explicit-state rule. No live bug confirmed; future navigation-guard regressions. Overlaps deferred C-35. Fix: one editLocks and one fieldsetDisabled value at the top.

QUAL-005 | Medium | High | Confirmed. The draft read path drops error causes and mixes throw- and result-based handling. Where: draft-queries.ts:151-153, :337-339 (catch { throw new Error("Unable to load ...") }), :303 ("Invalid stored draft."), :240-241. No log names the article or failing check. Fix: pass { cause } or log { articleId, reason }, keep public messages.

QUAL-006 | Low | High | Confirmed. Size and length limits copied as literals across layers. Where: draft-contract.ts:215, :375; draft-paste.ts:21; draft-body-image-control.tsx:36-40, :368, :383, :394; about-image-control.tsx:17 vs about-image-processing.ts:6; profile-photo-control.tsx:16 vs profile-photo.ts:4. Server enforces all; risk is friction and mismatch. Fix: export from one shared module.

QUAL-007 | Low | Medium | Probable. Both upload paths parse the response as JSON before checking status. Where: draft-body-image-control.tsx:242 then :249-257; article-media.tsx:138 then :145-162. A non-JSON 4xx skips cleanup and shows the wrong message; probably unreachable since the client shrinks to 3.5 MB (shrink-image.ts:4). Fix: check status first.

QUAL-008 | Low | Medium | Needs runtime check. Preview object URL created during render (useMemo) and revoked in an effect; StrictMode in development revokes the live preview. Where: article-media.tsx:89-98. Development only, probably.

QUAL-009 | Low | High | Confirmed. The back link keeps the previous URL in module-level mutable state; stateful path untested. Where: back-link.tsx:41, :68, :70-71 (let currentUrl read during render in useMemo, written in an effect). No wrong target found. Fix: keep backTarget pure; store previous URL in sessionStorage or history.state; add a component test.

QUAL-010 | Low | High | Confirmed. Dead or over-exported code: getDraftDetail (draft-queries.ts:212-217, only caller draft-detail.test.ts) and labelFor (back-link.tsx:34). Fix: delete wrapper, move tests to getDraftEditorData(...).detail, unexport labelFor.

QUAL-011 | Low | High | Confirmed. The draft validator casts values it already narrowed and checks Number() before typeof. Where: draft-contract.ts:327-331, :429, :462-468. Results correct today. Fix: typeof first; drop casts.

QUAL-012 | Low | Medium | Confirmed. draft-contract.ts mixes types, metadata rules, a document walker and input canonicalization in 478 lines (walker :197-356; parseDraftInput :367-478). Fix: move the walker to a sibling draft-document.ts with re-exports.

QUAL-013 | Low | High | Confirmed. Unchecked cast on FormData in the route transition. Where: route-transition.tsx:76-78 (File entries would appear as "[object File]" in the URL). Fix: filter entries to strings.

QUAL-014 | Low | High | Confirmed. draft-form.tsx mixes path aliases and deep relative imports, including a feature reaching into the dashboard shell. Where: draft-form.tsx:27-28, :33. Fix: use @/frontend/... paths.

QUAL-015 | Low | High | Confirmed. Response-header policy and JSON helpers repeated across route handlers. Where: "Cache-Control": "private, no-store" inline in about ten places (articles media route :31, :96, :153, :169; about-image :9, :34; profile photo :11; public media :14; suggestions :9). Fix: one shared headers constant (also eases the C-14 takedown-window decision).

QUAL-016 | Informational | High | Confirmed. A test double with auto-confirm behavior lives in the production source tree. Where: confirm-dialog/use-confirm.window.ts:1-25 (returns true for every destructive confirmation; imported only by seven test files via vi.mock). Latent. Fix: move under a test-support folder or have import-boundaries reject app imports of *.window.ts.

QUAL-017 | Informational | Medium | Confirmed. A shared fixture reads a JSON file with node:fs inside src/shared. Where: draft-test-cases.ts:2-4; import-boundaries.mjs:13, :33 exempt it by name. Latent. Fix: move fixture and draft-cases.json to a test-support folder (eight import paths).

Handoffs: none; SQL parity (QUAL-001) may interest the database reviewer. Decision challenges: none.
Examined with no findings: TS write validator against SQL write validator (read fully; unsafe-character and edge-space sets match); frontend to backend imports; module-level mutable state (only currentUrl); `any` in src, scripts and e2e (none); inline styles (none); upload pipeline duplication (already deferred C-35); getMyArticlesPage input; upload route receipt schemas.
Not examined: draft-editor.tsx, draft-paste.ts (limit line only), use-draft-command.ts, draft-conflict-panel, admin-article-queries.ts, shrink-image.ts (constants only); other security-definer SQL files (only latest validator migrations read); cron routes beyond headers; CSS Modules, scripts/demo-import, e2e specs, most test files.
Top five: QUAL-001, QUAL-002, QUAL-003, QUAL-004, QUAL-005.
