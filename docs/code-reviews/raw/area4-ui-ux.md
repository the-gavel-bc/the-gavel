# Area 4 UI/UX review: article editor

Code root: /private/tmp/the-gavel-uiux (feat/publication-date, eb2f6ff). Read-only, from source. Visual claims are marked `Needs runtime check` with page and viewport. Paths below are relative to the code root. Already deferred (not repeated): session expiry reading as lost access (LOGIC-002), the iPhone tap-on-Save automation report, stale browser specs.

Good as found (no finding): every text field has a persistent label, hint and `aria-describedby` that adds the error id when present (title, excerpt, SEO, publication date, section); the save status is a `role="status"` live region; the error summary is `role="alert"`, takes focus and links to fields; the confirm dialog moves focus to Cancel (or the note), restores it to the opener and closes on Escape; `scroll-padding-bottom: 6rem` keeps the focused field above the save bar (globals.css:63).

## Findings

UX-001 | Medium | High | Confirmed
Title: In-page confirm and note dialog has no focus trap and does not hide the page behind it
Where: src/frontend/components/ui/confirm-dialog/use-confirm.tsx:64-75, 77-125
Problem: the dialog declares `role="alertdialog" aria-modal="true"` but the only key handling is Escape. There is no Tab/Shift+Tab containment and no `inert` or `aria-hidden` on the rest of the page.
Path to failure: open "Publish article" or "Return to author" (or Cancel with unsaved edits), press Tab twice: focus leaves the dialog into the editor behind the backdrop. Typing then edits a field the user cannot see; a screen reader can read the page behind a "modal".
Checked and not mitigated by: the backdrop only intercepts the mouse (use-confirm.tsx:80-82); tests cover Escape and focus return, not Tab.
Impact: all dialogs in the editor (cancel, publish, archive, return, remove image, load saved version). WCAG 2.4.3, 2.1.2 spirit, ARIA modal contract.
Fix: trap Tab inside the dialog (cycle first/last focusable) and set `inert` on the form's siblings (or use a native `<dialog>` with `showModal()`).
Test: use-confirm test "Tab from the confirm button stays inside the dialog; Shift+Tab from first goes to last".
Verify: open any confirm with keyboard only, press Tab ten times, focus never leaves the two or three dialog controls.
Complexity: Small   Regression risk: Low

UX-002 | Medium | High | Confirmed
Title: Backdrop click and Escape silently discard a typed return note
Where: src/frontend/components/ui/confirm-dialog/use-confirm.tsx:67-72, 80-82, 93-103
Problem: the note textarea state lives in the hook; Escape or a stray mouse-down on the backdrop calls `settle(false)` and clears `note` with no warning. The Confirm button is disabled with no explanation until a note exists, and the field label ("Note to the author", lifecycle controls :176) is not marked required and has no length counter (maxLength 500 truncates silently).
Path to failure: editor writes a long return note, clicks slightly outside the card (or presses Escape), the note is gone and the dialog closes.
Checked and not mitigated by: no confirm-on-dismiss, no draft preservation.
Impact: editors lose written feedback; authors get less useful notes. Wording: required state is invisible (design-system "clear required/optional status").
Fix: when a note is non-empty, ignore backdrop clicks (keep Escape), label "Note to the author (required)", show remaining characters, and add `aria-describedby` text explaining why Return is disabled.
Test: "backdrop click does not close a dialog with typed note"; "Return stays disabled with hint when note empty".
Verify: type a note, click the backdrop, dialog stays.
Complexity: Small   Regression risk: Low

UX-003 | Medium | High | Confirmed
Title: Leaving the editor by browser Back or an unguarded link loses edits; guarded links use a native confirm
Where: src/frontend/components/dashboard/draft-navigation-guard/draft-navigation-guard.tsx:21-27, 40-53; guarded-dashboard-link.tsx
Problem: the guard only covers `beforeunload` (hard unloads) and `GuardedDashboardLink`/sign-out. There is no `popstate` handling, so the browser Back button (or swipe-back on phones) in the App Router leaves the editor with unsaved work and no prompt. Link clicks that are guarded use `window.confirm`, while the same intent via the Cancel button uses the in-page dialog (draft-form.tsx:160-173). use-confirm.tsx:17-19 itself says native dialogs are dismissed by automated and embedded browsers.
Path to failure: edit body, press Back: route changes, form state is discarded.
Checked and not mitigated by: `rg popstate src` finds nothing; `useDraftNavigationGuard` registers only a `() => true` check.
Impact: all authors and editors on phones especially (swipe-back). Inconsistent confirm styling and wording between Cancel and nav links.
Fix: push a sentinel history entry while dirty and handle `popstate` with the in-page confirm; make `leave()` async and use `useConfirm` so one dialog style and wording ("Discard your changes?") is used everywhere.
Test: unit test "popstate while dirty prompts and can be cancelled"; Playwright "Back with unsaved edit asks first".
Verify: edit title, press browser Back, confirm dialog appears; Keep editing restores the URL.
Complexity: Medium   Regression risk: Medium
Related: UX-001

UX-004 | Medium | Medium | Probable
Title: Contributor combobox keeps stale typed text and an open list after focus leaves
Where: src/frontend/features/contributors/components/draft-contributor-fields/contributor-combobox.tsx:152-195 (no `onBlur`), 196-234
Problem: `onChange` sets `text` to what the user types and opens the list, but nothing reverts or closes on blur. Selection only changes through `select`. Tabbing away leaves the input showing "Jan" while the credit is still the previous person, with the listbox still open (`open` stays true).
Path to failure: type to search, press Tab: field text and the saved credit disagree; a user reading the field believes it changed. The open list also stays over the Role select.
Checked and not mitigated by: `aria-controls` points at `${id}-list`, which does not exist while closed; no blur or outside-click close.
Impact: wrong or ambiguous bylines on public articles. WCAG 3.3 error prevention; ARIA combobox pattern.
Fix: on blur (not caused by clicking an option; options use `onMouseDown preventDefault`) close the list and reset `text` to the selected label; render `aria-controls` only while open.
Test: "blur after typing restores the selected contributor name and closes the list".
Verify: type, Tab away, field shows the selected person again.
Complexity: Small   Regression risk: Low

UX-005 | Medium | Medium | Probable
Title: "Add contributor" silently pre-selects the first person in the catalog
Where: src/frontend/features/contributors/components/draft-contributor-fields/draft-contributor-fields.tsx:169-177
Problem: `profileId: options[0]?.id ?? ""` creates a credit for whoever sorts first. The combobox then shows that name as if chosen. If the catalog is empty, the row shows "Unavailable contributor:  (unavailable)".
Path to failure: click Add contributor, forget to pick, Save: the first catalog member is credited on a public article.
Checked and not mitigated by: validation only checks the id is valid, not that the user chose it.
Impact: mis-credit; confusing blank-catalog state.
Fix: add the row with no selection (empty combobox, focus moved into it) and let validation say "Choose a contributor for credit N"; show "No contributors yet. Type a name to add a one-off credit." when the catalog is empty.
Test: "add contributor leaves selection empty and save reports an error".
Verify: add, save without choosing, error links to that combobox.
Complexity: Medium   Regression risk: Medium (contract allows empty id only if validation changes)

UX-006 | Medium | Medium | Probable
Title: Contributor reorder and remove lose keyboard focus and are not announced
Where: draft-contributor-fields.tsx:55-70, 128-155
Problem: rows are keyed by index (`keys[index]`) but rendered in `order`, so a move reorders DOM nodes. Moving to the first or last position also disables the pressed button (`disabled={position === 0}`), which drops focus to the body. Remove deletes the focused button's row. There is no live region ("Moved Jane to position 1"), and labels are positional only ("Move contributor 2 up").
Path to failure: keyboard user presses "Move contributor 2 up" twice to reach the top; after the second press focus is lost and the position change is silent.
Checked and not mitigated by: no focus management or status text in the component; the homepage editor announces moves (design-system, Homepage curation), this one does not.
Impact: keyboard and screen-reader editors cannot reorder bylines reliably. Inconsistent with the homepage curation pattern.
Fix: after a move keep focus on the same button (or on the opposite one when the edge disables it) and add a polite status "Jane Doe moved to position 1 of 3"; after remove focus the next row or "Add contributor"; include the name in button labels.
Test: "moving to the top keeps focus inside the contributors group and announces the new position".
Verify: reorder with keyboard only with a screen reader.
Complexity: Medium   Regression risk: Low
Related: UX-004

UX-007 | Medium | Medium | Needs runtime check
Title: Save bar likely overflows or hides content on phones when it holds three or four buttons
Where: src/frontend/features/articles/components/draft-form/draft-form.module.css:47-111; article-lifecycle-controls.module.css:1-41; draft-form.tsx:505-578
Problem: `.saveLeft` is a non-wrapping flex row inside a `1fr auto` grid. An editor reviewing an article has Cancel, Return to author, Publish article and Save article; each Button has 24px side padding (button.module.css:12) and 44px height. At 375px the left column is about 215px for roughly 400px of buttons, with no `flex-wrap` or `min-width: 0`. The floating success and error notes are `position:absolute` above the bar (lifecycle css :11-41) with no dismiss and can cover form fields at 320px or at 200% text zoom. The doc claim "single compact row on small screens" (design-system.md, Desk fixes) is not what the CSS does (still two grid rows).
Path to failure: open an in-review article as an editor on a phone.
Checked and not mitigated by: the 38rem media query only changes padding and hides the visibility note.
Impact: clipped or horizontally scrolling bar, overlapped Save, or a bar taller than the 6rem scroll padding that then covers the focused field (WCAG 2.4.11, 1.4.10).
Fix: let `.saveLeft` wrap (`flex-wrap: wrap; min-width: 0`), stack the buttons full width under 38rem, and render the lifecycle result inline in the bar instead of an absolute overlay.
Test: Playwright mobile spec "save bar buttons stay inside 375px and 320px viewports" (no horizontal scroll, Save visible).
Verify: Needs runtime check: /dashboard/articles/{id} for an in-review article as editor, at 320, 375 and 390px, text zoom 200%.
Complexity: Small   Regression risk: Low

UX-008 | Medium | High | Confirmed
Title: Lifecycle buttons are disabled with no visible or accessible reason in the editor
Where: article-lifecycle-controls.tsx:226-230, 241-245, 256-260; draft-form.tsx:535-547
Problem: in compact mode (the editor) the per-action hints and "Save or finish pending changes before changing status." are `hidden`; the only explanation is a `title` on a disabled button. Disabled buttons are not focusable, and `title` does not show on touch. The `disabled` expression has many causes (dirty form, media busy, categories loading or failed, recovery blocked, any failure) and only the first is covered by the "Unsaved changes." status text.
Path to failure: an author with a category-load error or a pending image sees Submit for review greyed out and cannot tell why.
Checked and not mitigated by: the save status text (draft-form.tsx:209-228) does not name these causes.
Impact: Submit and Publish, the core workflow, look broken.
Fix: show one visible line in the save bar naming the first blocking cause ("Save your changes first", "Finish the image upload", "Category choices failed to load") and link it with `aria-describedby` on the disabled buttons (use `aria-disabled` instead of `disabled` so they stay focusable).
Test: "publish disabled while dirty shows the reason text".
Verify: edit a field; the bar says why Publish is unavailable.
Complexity: Small   Regression risk: Low

UX-009 | Medium | Medium | Probable
Title: Conflict recovery does not lead the user to the recovery panel and the wording does not match it
Where: draft-form.tsx:56-57, 247-271, 272-321; draft-conflict-panel.tsx:99-107
Problem: on a version conflict the focus goes to the error summary, which says "reload to review the latest version". There is no "reload" control: the recovery lives in a separate "Review saved changes" section (button "Review latest saved version", then "Load latest saved version") rendered below the summary and not linked or focused. The same panel is also shown for `forbidden` and `not_found`, where the review can only report failure. After loading, nothing is announced except focus moving to the title.
Path to failure: two editors save the same article; the second sees the alert, looks for "Reload", and may copy text, refresh the page and lose input.
Checked and not mitigated by: summary does not link to `Draft recovery`; panel has no `role` or heading focus.
Impact: editors in conflict risk losing work; wording differs across alert, panel and dialog ("Review", "Load", "saved version", "latest").
Fix: for conflict codes, change the message to "Open Review saved changes below" with an in-summary link, focus the panel heading, and announce "Saved version loaded. Your previous input is listed under Your previous local input."
Test: "conflict message links to the recovery panel and focuses it".
Verify: force a conflict from two tabs.
Complexity: Small   Regression risk: Low

UX-010 | Low | High | Confirmed
Title: Typed-but-not-added tag text is lost on Save with no warning
Where: src/frontend/features/taxonomy/components/draft-taxonomy-fields/draft-taxonomy-fields.tsx:20, 42-92, 200-226
Problem: the tag input value is local `text` state. Save and the dirty flag ignore it. The hint says "Press Enter or comma to add", but a user who types a tag and clicks Save sees "Draft saved." and the tag is not there. Adding or removing a tag is also not announced (chip list changes with no live region), and the add error (`role="alert"`, :233) is not tied to the input via `aria-describedby`.
Impact: silently dropped tags.
Fix: on Save, if `text.trim()` is non-empty, set an error "Press Add tag to keep 'x'" (focus the input), or add it automatically; announce add and remove in a polite status.
Test: "save with pending tag text shows an error".
Verify: type a tag, click Save.
Complexity: Small   Regression risk: Low

UX-011 | Low | High | Confirmed
Title: Destructive and discard actions in the media controls use the primary fill; wording is inconsistent
Where: draft-body-image-control.tsx:258-302 ("Remove selected image", "Delete image"); article-media.tsx (Delete image button, about line 408-427)
Problem: the design system says destructive actions are outlined red, never primary (design-system.md "Desk fixes"). These buttons have no `variant="danger"`, so they look like "Upload" and "Insert" while the lifecycle buttons and "Remove image" are red. The same action is called "Delete image" on the button and "Discard upload" in its dialog; "Remove selected image" vs "Remove image". The archive confirm (lifecycle controls :94-97) does not name the article, though the design system asks for the affected title in destructive confirmations.
Fix: `variant="danger"` for removal and discard buttons; one verb ("Discard upload") for unattached uploads and "Remove image" for attached ones; include the article title in the archive confirm.
Test: render test asserting `data-variant="danger"` on those buttons.
Verify: Needs runtime check: editor page at 1280px, compare button styles.
Complexity: Small   Regression risk: Low

UX-012 | Low | Medium | Needs runtime check
Title: Field error text has no error styling, and the dialog note field fails non-text contrast
Where: draft-metadata-fields.tsx:77, 122, 149 (`<p id=...-error>` with no role or class); draft-metadata-fields.module.css (no error rule); confirm-dialog.module.css:72-78
Problem: inline errors are plain `<p>`: the base red alert style applies only to `role="alert"` elements, so title, excerpt, section, date and SEO errors render in body ink next to a red border (colour only on the input). The textarea in the note dialog uses `var(--dash-line)` (#e3e6ee, about 1.3:1 on white); the design system sets field borders at #848d9c for 3:1 (design-system.md Dashboard refresh, Tokens). Also `aria-invalid` is set on `fieldset` elements (draft-taxonomy-fields.tsx:122, 168; contributor fields :76), which ARIA does not support on a group, and the tag error is not described (UX-010).
Fix: class the error paragraphs (danger colour, "Error:" prefix or icon), move `aria-invalid` to the controls, use `--dash-field` for the dialog textarea.
Test: markup test that each `-error` element has the error class; none for contrast.
Verify: Needs runtime check: /dashboard/articles/new, submit empty, 375px and 1280px.
Complexity: Small   Regression risk: Low

UX-013 | Low | Medium | Confirmed
Title: Unavailable options expose raw database ids to users
Where: draft-metadata-fields.tsx:109-114; draft-contributor-fields.tsx:94-98; draft-taxonomy-fields.tsx:112-115, 176-178
Problem: option and chip labels read "Unavailable section: 3f2a...", "Unavailable contributor: ...", "Unavailable category: ...", "Unavailable tag: ...". Design system: do not expose internal details; plain, direct language.
Fix: "Unavailable section (no longer active). Choose another." without the id (keep the id in a `data-` attribute).
Test: assert no UUID appears in the rendered label.
Complexity: Small   Regression risk: Low

UX-014 | Low | Medium | Confirmed
Title: Body image control shows raw error codes, has no per-field error association, and always occupies space
Where: draft-body-image-control.tsx:71, 87, 155-166, 213-306
Problem: messages read "Image upload could not start (rate_limited). Retry." and "Image cleanup failed (conflict)". Alt text is required (insert refuses without it) but its label "Body image alt text" shows no required marker and the error is one `role="alert"` paragraph not tied to the alt field (no `aria-invalid`/`aria-describedby`). A five-field upload form, a "Video embeds await approved providers." line and a duplicate name (`fieldset aria-label` plus `legend`) sit above every body, even with no images. The same applies to main image Alt text, Image credit and Caption (article-media.tsx labels have no required or optional marker, unlike the article fields).
Fix: map codes to plain sentences, mark alt "(required)", associate the error with the alt input, hide the video line, collapse the controls behind "Add image".
Test: component test for alt error association.
Complexity: Small   Regression risk: Low

UX-015 | Low | Medium | Confirmed
Title: Rich-text toolbar is a plain group with about twelve tab stops and thin link feedback
Where: src/frontend/features/articles/components/draft-toolbar/draft-toolbar.tsx:92-149; draft-editor.tsx:157-163
Problem: `role="group"` with nine buttons, a URL box and two link buttons, all in the tab order before the body; no `role="toolbar"` with arrow-key roving. The URL input has only an sr-only label and a placeholder, is never prefilled from the link under the cursor, and "Apply link" gives no confirmation. The body is introduced by a bare `<p>Article body</p>` (not a heading or label) and `section aria-label="Draft body"` even for published articles; the page has no headings between the h1 and "Main image", so heading navigation skips every form section.
Checked and not mitigated by: invalid URL does show an associated alert (good).
Fix: `role="toolbar"` with roving tabindex (or accept and document), prefill/clear the link box on selection, announce "Link added", use a real heading and "Article body" naming.
Test: toolbar keyboard test (arrow keys move between buttons).
Complexity: Medium   Regression risk: Low

UX-016 | Low | Low | Needs runtime check
Title: Combobox and form status messages may render as tinted pills; small copy defects
Where: components/dashboard/dashboard-shell/dashboard-shell.module.css (base `p[role="status"]:not(:empty)` card style); contributor-combobox.tsx:235-244; draft-metadata-fields.tsx:10-30; draft-form.tsx:247-253, 209-228
Problem: every non-empty `role="status"` paragraph gets the blue tinted padded style, including each contributor row's "Searching contributors…" and "1 contributors found." (wrong plural; excludes the "Add one-off credit" option), which may shift row layout. Hints "Max 240." give no unit. The summary says "Review the highlighted selections." for plain field errors. Status "Ready for your draft details." reads oddly.
Fix: pluralise, "Up to 240 characters", "Review the highlighted fields.", and scope the status style.
Verify: Needs runtime check: /dashboard/articles/{id} contributors group at 375px.
Complexity: Small   Regression risk: Low

UX-017 | Low | Medium | Needs runtime check
Title: Lifecycle success message is unmounted by the refresh, and focus is dropped
Where: article-lifecycle-controls.tsx:208-216, 262-272; src/app/(dashboard)/dashboard/articles/[id]/page.tsx (keys `${id}:${version}`)
Problem: after Submit, Return, Publish or Archive the controls show "Submitted for review. Refreshing…" then `router.refresh()` swaps the page (editor to the view-only page, or a new key), which unmounts the live region and the clicked button. Focus falls to the body, and the new page does not state what just happened (the view-only page text only describes the state).
Fix: move focus to the page h1 after refresh and show a persistent status banner ("Submitted for review at 14:02") from the new page.
Verify: Needs runtime check: submit as author at 1280px with a screen reader.
Complexity: Medium   Regression risk: Low

UX-018 | Informational | High | Confirmed
Title: Docs and code disagree on the sticky formatting toolbar and the 36px toolbar size
Where: docs/design-system.md ("Desk fixes": formatting toolbar is sticky) vs draft-toolbar.module.css:2-11 (no `position: sticky`; comment says the body box scrolls); draft-toolbar.module.css:34 (`var(--dash-control, 2.25rem)` actually resolves to 2.75rem, so the 2.25rem fallback is dead).
Fix: correct the doc (or restore sticky, then recheck overlap with the save bar and long articles on mobile).

## Handoffs

- `window.confirm` text in draft-navigation-guard.tsx and `signed-out` behaviour belong with area 1 (already deferred as LOGIC-002).
- Contributors "Add contributor" default (UX-005) needs the draft contract's rule for an empty `profileId` checked by the lifecycle or database reviewer.

## Decision challenges

None.

## Examined with no findings

- Publication date field: label, hint and error association are correct; `max` set to Eastern today; blank handling clear. Deeply read (draft-metadata-fields.tsx).
- Title, excerpt, section, SEO label and error association: correct.
- Save status live region and error summary focus: sound apart from the repeated-click case (a second failed Save with identical selection errors does not refocus the summary because the effect depends on a boolean, draft-form.tsx:132-140; minor).
- Role-specific states: author in review gets a read-only page with explanation (articles/[id]/page.tsx:41-62); editor review banner and returned-note banner are present as `role="note"` in draft-form.tsx:337-347. Administrator editor path is the same form.
- Loading, error and empty states for catalog loading and no sections exist and are announced (draft-form.tsx:241-246, 365-375); the no-sections message is a plain `<p>` not tied to the section select (minor).

## Not examined

- Admin article detail page and deletion UI, article list and review queue, homepage curation, dashboard shell navigation.
- article-media.tsx lines 1-330 (upload logic) and draft-snapshot.tsx; tests under `*.test.tsx`.
- Actual rendering at any viewport (no runtime).

## Top five by priority

1. UX-003 (browser Back loses unsaved work)
2. UX-001 (confirm dialog focus trap)
3. UX-007 (phone save bar with three or four buttons)
4. UX-008 (disabled lifecycle buttons with no reason)
5. UX-004 (stale combobox text and open list)
