# Area 4 code quality: article editor (src/frontend/features/articles, contributors)

Code root /private/tmp/the-gavel-uiux (eb2f6ff). Read-only review. About 30 files read. No build or test run.

QUAL-001 | Medium | Medium | Probable
Title: Lifecycle controls stay locked after a successful change that does not remount the form
Where: src/frontend/features/articles/components/article-lifecycle-controls/article-lifecycle-controls.tsx:158,216; src/app/(dashboard)/dashboard/articles/[id]/page.tsx:102
Problem: `blocked = disabled || pending !== null || Boolean(result?.value.ok)` and on success `onBusyChange(false)` is never called (`if (next.ok) router.refresh(); else onBusyChange?.(false)`). The standalone uses in page.tsx are keyed `articleId:version`, so they remount. The copy inside DraftForm is not keyed, and DraftForm is keyed `articleId:status`.
Path to failure: an operation that leaves status unchanged (for example editor returns an in-review draft, which stays "draft") refreshes the route. If the page still renders the editor, DraftForm is not remounted, so `lifecycleBusy` stays true: every fieldset and the Save button stay disabled and buttons stay blocked until a full reload.
Checked and not mitigated by: DraftForm key only includes status; no effect resets `lifecycleBusy`. Whether the route still renders DraftForm after return/submit depends on capabilities (not traced).
Impact: editor appears frozen after a lifecycle action, forcing a manual reload.
Fix: add the server version to the DraftForm key (`${articleId}:${status}:${version}`), safe because lifecycle controls are disabled while anything is dirty; or reset busy in an effect when `version` prop changes.
Test: draft-form test: lifecycle action returns ok, rerender with new `capabilities`/version, expect Save enabled.
Verify: Needs runtime check: as editor, return a submitted article from the edit page, then try typing in the title.
Complexity: Small   Regression risk: Medium (key change drops unsaved local state on refresh)
Related: QUAL-002

QUAL-002 | Low | High | Confirmed
Title: Retry slot is overwritten by any later failure once a retry exists (wrong condition)
Where: article-lifecycle-controls.tsx:208-212; same pattern article-deletion.tsx:52-56
Problem: `!next.ok && (next.code === "unavailable" || retry !== null) ? { operation, command } : null`. `retry !== null` is true even when the run was a different operation than the stored retry, or a fresh command.
Path to failure: operation A fails "unavailable" (retry = A). User clicks B (fresh command), B fails "forbidden": retry is replaced by B's definitive failure, so a later "Retry original A" button vanishes and B shows "Retry original B" forever, resending a request that can never succeed. A's uncertain request id is lost.
Checked and not mitigated by: version-checked writes make a fresh A safe, so no corruption; only the retry UX is wrong.
Impact: misleading button, lost original request handle.
Fix: use `retry?.operation === operation` instead of `retry !== null`.
Test: lifecycle test: submit unavailable, then publish forbidden; expect no "Retry original" for publish.
Verify: unit test above.
Complexity: Small   Regression risk: Low

QUAL-003 | Medium | High | Confirmed
Title: Upload pipeline duplicated between main image and body image controls; non-JSON 429/5xx masked
Where: article-media/article-media.tsx:103-169; draft-editor/draft-body-image-control.tsx:75-130
Problem: both copies do reserve, FormData POST, `await response.json()` before reading status, 429 branch, 4xx cleanup branch, then loose `"ok" in result` check. Messages already differ ("Choose a valid JPEG..." vs "...upload limits"). `response.json()` runs first, so a 429 or 502 with a non-JSON body (proxy/platform page) throws and lands in the generic "could not be confirmed" catch, never showing the rate-limit text.
Path to failure: platform returns an HTML 429 or 413 page; user sees "could not be confirmed. Retry the same file", retries into the same limit.
Checked and not mitigated by: tests mock fetch with JSON bodies only (article-media.test.tsx, draft-body-image-control.test.tsx).
Impact: two places to fix every upload bug; wrong guidance on limits.
Fix: extract one function `uploadReservedImage(articleId, assetId, file)` returning `{kind: "ok"|"rate_limited"|"rejected"|"uncertain"}`, parsing JSON after the status check with `.catch(() => null)`. Keep each component's state handling.
Test: shared helper unit test: 429 with text body gives rate_limited; 413 gives rejected; 200 with `{ok:false}` gives uncertain.
Verify: existing component tests still pass.
Complexity: Medium   Regression risk: Medium (upload path is reliability-critical; recently fixed)
Related: QUAL-004, QUAL-007

QUAL-004 | Low | High | Confirmed
Title: Body image alt/caption validation copied twice, plus the same 240/500 limits hard-coded in the UI
Where: draft-body-image-control.tsx:146-166 and 185-205; maxLength attributes at :240, :247
Problem: `insert()` and `updateSelected()` contain the identical 20-line validation and `onError` payload. Limits 240/500 are literals here and elsewhere (article-media uses 240/400).
Impact: drift risk when limits change.
Fix: local `validBodyImage(): {alt, note} | null` that sets error and calls onError; take limits from the shared document contract if exported.
Test: existing control tests cover both paths; add one over-limit caption for update.
Complexity: Small   Regression risk: Low

QUAL-005 | Medium | High | Confirmed
Title: DraftForm is an oversized orchestrator with repeated disable predicates and nested ternaries
Where: draft-form/draft-form.tsx (587 lines, 11 useState)
Problem: `!ready || lifecycleBusy || (!article && !inPlace && command.phase === "saved")` is copied three times (:349, :424, :491). The "anything dirty or busy" OR chain appears three times with small differences (:141, :535, :553). `saveStatus` (:209) and the submit label (:568) are 5-deep nested ternaries. The recovery-code list at :275 is an inline string array that restates failure policy.
Path to failure: a future change to one predicate misses its siblings (for example the editor stays enabled while the fieldsets are disabled).
Checked and not mitigated by: tests assert many combinations but a drift between copies is only caught if a test exercises that exact pair.
Impact: maintainability; high regression surface on the main workflow.
Fix: smallest step, no new files: compute `fieldsLocked`, `leaveBlocked`, `submitBlocked` consts once and give `saveStatus` and `submitLabel` small lookup functions; move the recovery codes to a module const. Defer splitting out a `useRecovery` hook.
Test: none new (behavior-preserving); run draft-form.test.tsx.
Complexity: Small   Regression risk: Low
Related: QUAL-006

QUAL-006 | Low | High | Confirmed
Title: Dead return values and repeated status literal in the draft command hook
Where: draft-form/use-draft-command.ts:137 (`locked: false`), :141 (`nativeInvalid`); status union `"draft" | "published"` at use-draft-command.ts:25, draft-form.tsx:77, :107
Problem: `locked` is never read (rg found no `.locked` consumer); `command.nativeInvalid` is not read by DraftForm (it uses its own `editorFailure`, a second source of truth for the same fact, also passed as `nativeInvalid` to the conflict panel). `update` and `submit` are recreated each render but only `editorInvalid` is memoized, which is why DraftForm wraps with `useCallback` ad hoc.
Fix: delete `locked`; either use `command.nativeInvalid` in place of `editorFailure !== null` checks or drop it from the return; export `type DraftStatus`.
Test: type-check only.
Complexity: Small   Regression risk: Low (editorFailure also carries a message; do not remove it)
Related: QUAL-005

QUAL-007 | Medium | Medium | Probable
Title: ArticleMedia holds an implicit state machine in 12 independent useState values
Where: article-media/article-media.tsx:53-68, 189-253
Problem: file, assetId, cleanupAssetId, conflict, uploadRequestId, pendingWrite(+uncertain), busy, status, error are set in combinations across three async functions, with resets copy-pasted (`setAssetId(null); setFile(null); fileInput.value = ""` appears in sendWrite and discardUpload; the 4xx branch has its own). A mount effect disables exhaustive-deps (:95-101) to upload `initialFile` once. `sendWrite` reads `busy`/`conflict` from the render closure; the retry button is guarded by `busy` in props but a second click in the same tick can pass `busy` (state, not ref) before re-render.
Path to failure: double activation before React commits `busy` sends two `setArticleMainImage` with the same command (idempotent by request id, so benign) but the status/error text can interleave.
Checked and not mitigated by: server receipts make duplicate sends safe, so impact is UI only.
Impact: change risk; each new branch must remember every reset.
Fix: smallest: a local `resetUpload()` helper for the three resets, and a `busyRef` guard like the other components use. Larger `useReducer` refactor only if the component grows.
Test: article-media test: double-click Retry image change, expect one action call.
Complexity: Small (helper+ref)   Regression risk: Low
Related: QUAL-003

QUAL-008 | Low | High | Confirmed
Title: Row actions use stringly typed results and a message map missing codes the actions can return
Where: article-row-actions/article-row-actions.tsx:20-32, 68-85
Problem: `run(call: () => Promise<{ ok: boolean; code?: string }>)` and `failure[code as keyof typeof failure] ?? "That could not be done"` discard the typed result unions. The map lacks `invalid_input`, `rate_limited`, `slug_conflict`, `unsupported_content`, which ArticleLifecycleControls handles (failureMessage). A restore of an archive that is no longer valid shows the generic text there but a specific one on the detail page. Three more separate message maps exist (draft-form `messages`, lifecycle `failureMessage`, deletion `messages`).
Fix: type `run` over `ArticleLifecycleResult | DeletionResult`, make the map `Record<code, string>` so the compiler flags a missing code, and share the lifecycle messages that already exist.
Test: row-actions test: restore returns `invalid_input`, expect the specific message.
Complexity: Small   Regression risk: Low

QUAL-009 | Low | High | Confirmed
Title: Same busy-ref, pending, retry, catch-to-unavailable skeleton copied in three components
Where: article-lifecycle-controls.tsx:160-218; article-deletion.tsx:41-64; article-row-actions.tsx:68-85
Problem: identical `busy.current` guard, `try { await } catch { { ok:false, code:"unavailable" } }`, and retry bookkeeping, already diverged (QUAL-002 is the symptom).
Fix: optional: a tiny `useServerCommand` hook; not required before QUAL-002 is fixed. Skip unless a fourth user appears.
Complexity: Medium   Regression risk: Medium

QUAL-010 | Low | High | Confirmed
Title: Duplicate helpers: canonical JSON and the Eastern date formatter
Where: draft-editor/draft-editor.tsx:17-25 vs draft-save-state/draft-input-key.ts:2-8 (identical canonicalJson); `new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeStyle:"short",timeZone:"America/New_York"})` in article-list.tsx:9, admin-article-list.tsx:10, admin-audit.tsx:16, review-queue.tsx:6
Fix: export `canonicalJson` from draft-input-key.ts and import it in the editor; put one `formatEasternDateTime` beside publication-date helpers in shared.
Test: existing tests.
Complexity: Small   Regression risk: Low

QUAL-011 | Low | High | Confirmed
Title: Dead CSS class and import-style inconsistency
Where: article-list/article-list.module.css:47,61,83,91 (`.action` never referenced; list uses `styles.actions`); relative imports `../../../../shared/...` in draft-save-state.ts:7, draft-input-key.ts:1, draft-document.ts:7, draft-selections.ts:1-2 and `../../../../components/...` in draft-form.tsx:32-33, against the single `@/` alias rule in docs/coding-style.md.
Fix: delete the `.action` rules; switch the relative imports to `@/`.
Complexity: Small   Regression risk: Low

QUAL-012 | Low | Medium | Probable
Title: Contributor cap of 5 exists only in the browser
Where: draft-selections/draft-selections.ts:4,35; contributors/.../draft-contributor-fields.tsx:163; server limits: shared/articles/draft-contract/draft-contract.ts:336 (`> 32`), supabase migration 20261112070000_main_photo_caption.sql:183 (`> 32`)
Problem: the product rule "at most 5" is enforced by the add button and `draftSelectionErrors`; the server contract accepts 32.
Path to failure: any caller that bypasses the form (server action posted directly) can store 6 to 32 credits. Authoring access is required, so low impact.
Fix: confirm the rule with the owner; if real, move `MAX_CONTRIBUTORS` to the shared draft contract and enforce it in `checkDraftInput`; otherwise remove it from the UI copy.
Test: draft-contract test: 6 contributors rejected.
Complexity: Small   Regression risk: Medium (existing articles with more than 5 credits would fail to save; check data first)

QUAL-013 | Low | Medium | Probable
Title: Contributor field files lack "use client" and use an unchecked role cast
Where: contributors/components/draft-contributor-fields/draft-contributor-fields.tsx:1,119; contributor-combobox.tsx:1
Problem: both files use hooks and server actions but rely on a client parent for the boundary (all sibling interactive components declare it); `e.target.value as DraftContributor["role"]` is a cast of a DOM string, and `draftSelectionErrors` re-validates roles later.
Fix: add the directive; replace the cast with a roles tuple shared with the option list.
Complexity: Small   Regression risk: Low

QUAL-014 | Low | Medium | Confirmed
Title: Large test files with heavy repeated setup
Where: draft-form/draft-form.test.tsx (1,083 lines, 20 tests, 16 mock sites), article-media.test.tsx (673 lines)
Problem: roughly 50 lines per test of rendering and mocking; they do assert behavior (roles, labels) rather than internals, with a few `querySelector("form")` and `[data-draft-save-bar]` hooks. Not harmful but slows changes to QUAL-005.
Fix: extract one `renderForm(overrides)` helper per file when QUAL-005 is done.
Complexity: Small   Regression risk: Low

## Handoffs
- Area 3: client-only contributor cap vs server limit 32 (QUAL-012) needs a product answer.
- Area 5/accessibility: ArticleMedia and DraftForm both use id `article-image-file` (never mounted together today: gated on `command.article`); draft-body-image-control fieldset has both `aria-label` and `<legend>`.

## Decision challenges
None.

## Examined with no findings
- draft-save-state reducer (draft-save-state.ts): read fully; transitions are guarded for stale resolve, uncertain retry and reload. No defect found; its rules are well commented. Tests (draft-save-state.test.ts) not read.
- use-draft-categories.ts, draft-conflict-panel.tsx, draft-document.ts: read fully, stale-request handling looks right.
- Boundaries: every runtime import from frontend into backend/media/contributors targets a `"use server"` module; the rest are `import type`. No shared to frontend/backend imports found.
- `any` and unchecked casts: none besides QUAL-013 and `JSON.parse` in draft-document.ts:22 (validated afterward).

## Not examined
draft-toolbar, draft-snapshot, taxonomy components, admin-audit, review-queue, status-badge, src/frontend/components/ui, article-body, all CSS beyond a dead-class scan, test files other than structure counts.

## Top five
QUAL-001, QUAL-003, QUAL-002, QUAL-005, QUAL-007
