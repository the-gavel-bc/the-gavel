# Area 4 testing review: article editor UI (code root /private/tmp/the-gavel-uiux, eb2f6ff)

Method: read test inventories (about 5,100 lines across 28 test files) and the matching sources. No suites run. Confidence in "untested" claims comes from grep of the test files for the strings and props named.

TEST-001 | High | High | Confirmed
Title: Publication date is untested through the form, the save state and the conflict panel
Where: src/frontend/features/articles/components/draft-metadata-fields/draft-metadata-fields.tsx:126-150; draft-conflict-panel/draft-snapshot.tsx:41; draft-form/draft-form.tsx:122,262 (field error summary)
Problem: only draft-metadata-fields.test.tsx:75 touches publicationDate, and it renders the field with `errors` passed in by hand. No test in draft-form, use-draft-command, draft-input-key, draft-save-state or draft-snapshot mentions publicationDate (grep of src/frontend/features/articles and contributors finds the field only in the field component, the snapshot component and that one test).
Path to failure: a refactor that drops publicationDate from the input key makes date-only edits not dirty, so Save stays disabled and navigation guard stays quiet; a server `invalid_input` for the date never reaching the error summary; a missing conflict-panel row.
Checked and not mitigated by: draft-contract.test.ts covers validation in shared code, not the UI wiring.
Impact: a new field can silently not save or not warn; the owner already deferred the browser test, so unit coverage is the only guard.
Fix: add tests.
Test: (1) draft-form.test: type a date in "Publication date (optional)", expect "Unsaved changes." and Save enabled; save and assert the action receives publicationDate "2026-01-15"; clear it and assert null. (2) draft-form.test: action returns fieldErrors {publicationDate: "..."}, expect the text in the role=alert summary and the input aria-invalid. (3) draft-input-key.test: two inputs differing only in publicationDate give different keys, and undefined vs null behave as intended. (4) draft-snapshot.test: a date shows "Publication date" row; null shows "Day it is published".
Verify: mutate the key function to omit the field; the tests fail.
Complexity: Small   Regression risk: Low
Related: TEST-006

TEST-002 | High | High | Confirmed
Title: Review banners in the form (in review, returned note) have no test
Where: src/frontend/features/articles/components/draft-form/draft-form.tsx:337-346
Problem: `review?.requestedAt` and `review?.note` render role="note" paragraphs. No draft-form test passes a `review` prop (grep for "In review", "Returned by", `review=` in draft-form.test.tsx finds nothing).
Path to failure: the banner swaps or disappears (for example a note shown while still requested) and an author edits a returned draft without seeing why it was returned.
Fix: add tests.
Test: draft-form.test: `review={{requestedAt: "...", note: null}}` shows the "In review" note and no "Returned by"; `review={{requestedAt: null, note: "Fix the lede"}}` shows "Returned by an editor: Fix the lede"; both null shows no role="note".
Complexity: Small   Regression risk: Low

TEST-003 | High | High | Confirmed
Title: Read-only view for authors in review (viewOnly) is untested at page level
Where: src/app/(dashboard)/dashboard/articles/[id]/page.tsx:43-65; page.test.tsx has no viewOnly case (only readOnly, unsupportedContent)
Problem: the branch that tells an author "you cannot edit it until then" and renders lifecycle controls with `disabled={false}` has no render test. The query side is covered (draft-detail.test.ts:115,125) but not what the page shows.
Path to failure: a refactor renders the editable DraftForm for a viewOnly record, or shows Publish to an author, with no test failing.
Test: page.test: mock detail `{kind:"viewOnly", status:"draft", review:{requestedAt:"..."}, capabilities:{}}`: expect heading with the title, text /in review/, no "Save draft" button, no "Publish article", no textbox "Article body". Second case: published viewOnly shows "Editors and administrators make changes" text; and a case with capabilities {publish:true} (editor) shows Publish.
Complexity: Small   Regression risk: Low

TEST-004 | High | High | Confirmed
Title: Return-with-note flow runs against a fake that always supplies a note; the real note dialog is untested
Where: src/frontend/components/ui/confirm-dialog/use-confirm.window.ts:20-25 (ask returns "Please revise."); use-confirm.tsx:66 (note focus branch); use-confirm.test.tsx:30 (only confirm yes/no/Escape/backdrop and focus return)
Problem: article-lifecycle-controls.test.tsx:250 asserts `note: "Please revise."`, which comes from the test double, not user input. Nothing tests the `noteLabel` textarea: empty note blocks confirm (`if (!note) return;` in lifecycle controls), the dialog is labelled, focus goes to the textarea, Escape cancels, whitespace-only note.
Path to failure: the return action could be sent with an empty or whitespace note, or the note field loses its label/focus, and no test fails.
Test: use-confirm.test: opening `ask` with noteLabel shows a labelled textbox "Note to the author" with focus; confirm with empty text keeps the dialog open or returns null (match the code); typing "Fix lede" and confirming resolves "Fix lede"; Escape resolves null and focus returns to the opener. Controls test (with the real hook, not the double): return sends `note: "Fix lede"` and sends nothing when cancelled.
Complexity: Small   Regression risk: Low
Related: TEST-005

TEST-005 | Medium | High | Confirmed
Title: Lifecycle controls tests mock the confirm hook for all flows; submit has no failure, uncertain or stale case; capability matrix is partial
Where: article-lifecycle-controls.test.tsx:4-9, 40-65, 219-270
Problem: the hook is replaced by a double that answers "yes" when no stub is installed, so dialog title, message and danger styling (Archive danger) are never asserted. Cases exist for publish, archive, restore, uncertain retry, but not: submit failure codes (forbidden, rate_limited, invalid_input message text), uncertain retry for submit and return (retry state is keyed on operation), return success then controls locked (`result.value.ok` blocks), no buttons rendered for `capabilities={{}}`, editor-with-only-archive, and default (no capabilities) mapping per status. "returns an article to its author" resolves `{ok:false, code:"conflict"}` and asserts only the call, never the visible conflict message or Reload offer.
Test: parametrize over capability sets and assert the exact set of button names; `submit` rejects with {ok:false, code:"unavailable"} then click again and expect the same requestId and expectedVersion; `return` success shows "Returned to the author" and all buttons disabled; `forbidden` shows "Your access no longer allows this change."
Complexity: Small   Regression risk: Low
Related: TEST-004

TEST-006 | Medium | High | Confirmed
Title: Lifecycle buttons "disabled while dirty/pending/editor failure/media dirty" not asserted in the form
Where: src/frontend/features/articles/components/draft-form/draft-form.tsx:528-545; draft-form.test.tsx:423-450
Problem: the only form-level test shows the Publish/Archive button is visible. The conditions on `disabled` (command.dirty, pending, editorFailure, mediaDirty, bodyMediaDirty, !ready) are never exercised; the controls test only passes `disabled` as a prop. A regression that enables Publish with unsaved edits would publish stale content (the action publishes the saved version).
Test: draft-form.test: render a draft; assert Publish enabled; type in Title; assert Publish disabled and "Unsaved changes."; save; assert enabled again with the new version passed. Add: editor failure (paste rejection case already at :199) disables Publish; submit button in save bar disabled while saving.
Complexity: Small   Regression risk: Low

TEST-007 | Medium | High | Confirmed
Title: Draft form statuses saving, saved and "not saved" are not asserted as text; save bar message is untested
Where: draft-form.tsx:209-227 (saveStatus), 508, 570; draft-form.test.tsx (only "Unsaved changes." at :156)
Problem: grep finds no "Draft saved.", "Article saved.", "Saving draft…" or "not saved" assertions in the form tests. The status text is the screen-reader signal that a save completed; the container role/aria-live is also not asserted.
Test: draft-form.test: with a deferred save promise, click Save, expect the Save button disabled and text "Saving draft…" (published: "Saving article…"); resolve ok, expect "Draft saved." in a role="status"/aria-live element; resolve failure, expect "Draft not saved." plus the code message; published variant reads "Article saved."
Complexity: Small   Regression risk: Low

TEST-008 | Medium | Medium | Confirmed
Title: Returned-note display in the author's article list is untested
Where: src/frontend/features/articles/components/article-list/article-list.tsx:107-109; article-list.test.tsx has no reviewNote
Problem: the only place a returned author sees the note on the desk list has no test; also the in-review status badge for authors.
Test: article-list.test: row with `reviewNote: "<b>Fix</b> the lede"` renders "Returned by an editor: <b>Fix</b> the lede" as text (no `b` element), and a row without a note renders none.
Complexity: Small   Regression risk: Low

TEST-009 | Medium | Medium | Probable
Title: Real confirmation dialog accessibility is covered once; lifecycle and form leave paths use window.confirm stubs
Where: use-confirm.test.tsx:30; draft-navigation-guard.test.tsx:24 spies on window.confirm; draft-conflict-panel.test.tsx:46 spies on window.confirm; draft-form.test cancel at :118
Problem: production uses the in-page alertdialog (use-confirm.tsx:85 role="alertdialog", aria-modal, labelledby, describedby). The one dialog test asserts yes/no/Escape/backdrop and focus return, but not role, accessible name and description, initial focus on the safe (Cancel) button, focus trapping with Tab, or that the page behind is inert. Other suites stub window.confirm, so they pass even if the component stopped calling the real dialog (Probable: whether the guard and conflict panel use the real hook was not traced; the stub would not fire if they did).
Test: use-confirm.test: `getByRole("alertdialog", {name: title})` has description message; initial focus is Cancel; Tab from Confirm wraps to Cancel; danger variant labels the destructive button. Add a navigation-guard test that renders the real provider hook and asserts the dialog appears on dirty leave.
Complexity: Small   Regression risk: Low

TEST-010 | Medium | Medium | Confirmed
Title: Contributor reorder and max-five are only partly tested; the five cap is not reached through the add control
Where: draft-contributor-fields.test.tsx:35,80,100
Problem: the cap is tested only by rendering five already-present rows and checking the disabled Add button; no test adds rows up to five by clicking and asserts the sixth cannot be added, nor that removing one re-enables Add. Reordering: tests assert "orders by position and renumbers", but no move up/down control interaction (keyboard) with assertions on the emitted `displayOrder` after moving first to last, or boundary buttons disabled (first row "move up"). Role edits per row after reorder are not checked to stay with the right person. The test at :80 depends on a stale `displayOrder` input ordering and is the only guard for the display sort.
Test: click Add four times from one row, expect Add disabled at 5 and aria-live text; remove one, expect enabled; move row 1 down and assert emitted array order and renumbered displayOrder 0..n-1 and roles stay attached to profileIds; first row's move-up disabled.
Complexity: Small   Regression risk: Low
Verify: the control names must be read from the component first.

TEST-011 | Medium | Medium | Probable
Title: Form tests replace the media component with a stub, so media dirty state and lock rules are only proven in isolation
Where: draft-form.test.tsx:49-90 (mocks ../article-media/article-media and media actions); article-media.test.tsx (673 lines, separate)
Problem: the form relies on the callbacks `mediaDirty` / `bodyMediaDirty` from the real component to disable Save, lifecycle buttons and Cancel guard. With the stub, the contract between the two (callback names, when called) is not tested together; only a stub button "Start deferred image write" exists. The deferred editor-account browser test (DEFERRED.md row 1) means nothing proves an author in review cannot upload. The page-level test at page.test.tsx:72 does check missing body-image controls for published.
Test: one integration test without the media mock (mock only the actions): choose a file, expect form Save/Publish disabled until upload settles and a leave attempt warns; for `status` in review (viewOnly) assert no file input.
Complexity: Medium   Regression risk: Low

TEST-012 | Low | Medium | Confirmed
Title: Toolbar link validation and editor failure states are covered, but assertions rely on mocked editor internals in places
Where: draft-toolbar.test.tsx:33-86, draft-editor.test.tsx:64-103
Problem: toolbar tests use the real editor (good), but only unsafe schemes are covered per the title "rejects unsafe URLs"; missing: whitespace, `javascript:` with mixed case or entities, `mailto:`, protocol-relative `//host`, link removal when selection empty, and the error cleared on the next valid input announced through role=alert/aria-describedby. Toolbar buttons also lack aria-pressed assertions per formatting state (only "toggles supported formatting").
Test: table test of URLs with expected accepted/rejected result; assert `aria-pressed` toggles and the error is associated (aria-describedby) with the URL input.
Complexity: Small   Regression risk: Low

TEST-013 | Low | Medium | Confirmed
Title: Conflict panel focus management and live-region announcements are not asserted
Where: draft-conflict-panel/draft-conflict-panel.test.tsx:34-93
Problem: tests cover the explicit-confirm gate and read-only failure states. They do not assert that after clicking "Review latest saved version" focus or an announcement (role=status/alert) tells a screen-reader user the review loaded, that "Load latest saved version" is the same control that stays after error, or that publicationDate differences appear (TEST-001). The load confirmation uses a `window.confirm` spy (line 46) rather than the in-page dialog.
Test: after review loads, expect `role="region"` accessible name and a status message; on failure expect role="alert" and focus not lost (document.activeElement within panel).
Complexity: Small   Regression risk: Low

TEST-014 | Low | Low | Probable
Title: Tests that call the mock back and assert the value they passed in
Where: article-lifecycle-controls.test.tsx:250-270 (note "Please revise." from the double), draft-form tests asserting `toHaveBeenCalledWith(expect.objectContaining(...))` on mocked actions
Problem: `expect.objectContaining` on actions proves only a subset of the command; extra or missing fields (requestId reuse, expectedVersion) can regress unnoticed. Informational where the full command is checked elsewhere (retry tests do use exact commands).
Test: for each lifecycle action assert the full argument with `requestId: expect.any(String)` and no other keys.
Complexity: Small   Regression risk: Low

## Handoffs
- DEFERRED.md row 7 (editor upload e2e) and the stale specs: nothing in the unit layer proves "author in review cannot upload"; see TEST-011.
- draft-actions barrier support was not found in this tree as a separate directory under features/articles; the barrier in src/backend/articles/draft-actions was not reviewed (area 3).

## Decision challenges
None.

## Examined with no findings
- use-draft-command.test.ts, draft-save-state.test.ts, draft-save-recovery.test.ts, draft-input-key.test.ts: skimmed titles; uncertain retry, stale version and replay are well covered (mounted form tests at draft-form.test.tsx:175, 291, 334, 453, 535, 562, 611).
- draft-editor.test.tsx paste, delayed echo and native-invalid cases: titles read, deep body not.
- draft-navigation-guard.test.tsx: dirty warning, beforeunload and sign-out cancel are present.

## Not examined
- article-media.test.tsx (673 lines) and draft-body-image-control.test.tsx internals, admin-audit, admin-articles, review-queue, article-deletion bodies, draft-selections tests, accessibility of toolbar beyond titles.

## Top five
1. TEST-001 publication date end to end in the form
2. TEST-006 lifecycle disabled while dirty (form level)
3. TEST-003 viewOnly read-only page
4. TEST-004 real note dialog for return
5. TEST-002 review banners
