# Area 6 UI/UX review: homepage curation admin

Code root: /private/tmp/the-gavel-uiux. Prefix UX-. Source inspection only; visual claims are marked. Files read: the 7 files in `src/frontend/features/homepage/components/admin-homepage/`, the admin page, `globals.css`, the dashboard shell CSS, `docs/design-system.md`. Short names below: SB = slot-board.tsx, SC = story-card.tsx, SL = story-library.tsx, HE = homepage-editor.tsx, CSS = homepage-editor.module.css (same folder).

UX-001 | High | High | Confirmed
Title: Focus is dropped after Discard, Remove, "move to the end" and library Add
Where: HE:172-178, HE:217, HE:93-101, SC:118,126,137, SL:158
Problem: `discard()` resets choices; the save bar renders only when `dirty || pending || result || notice` (HE:217), so the bar, including the focused Discard button, unmounts and focus goes to `<body>`. Remove deletes the focused card. A move to index 0 or last index disables the very button that was pressed (`disabled={blocked || index === 0}`). Library Add buttons become `disabled` once `taken`.
Path to failure: keyboard user presses Move right on the second-last card, then again, and the button disables under them. Presses Discard, focus is lost to the top of the page.
Checked and not mitigated by: no `ref`/`focus()` code anywhere in the folder; the live region only announces text.
Impact: keyboard and screen-reader users lose their place on every move at a row boundary, remove, discard and add. WCAG 2.4.3, 3.2.
Fix: after remove, focus the next card's remove button, or the row heading if the row is empty (`tabIndex=-1`). After a shift, re-focus the same story's move button; if disabled, focus the opposite one. After discard, focus the page `h1` or the first slot. After library add, focus the new slot card's remove button or keep focus on a button that stays enabled (use `aria-disabled` for "taken").
Test: Vitest + user-event: press right-arrow button until last, `document.activeElement` is still inside that card; discard moves focus to a named element.
Verify: keyboard-only walk through, NVDA or VoiceOver.
Complexity: Medium   Regression risk: Low

UX-002 | High | High | Confirmed
Title: Keyboard path cannot move a story between rows or to or from the lead
Where: SC:114-133 (move buttons only for `group !== "lead"`), HE:102-111, homepage-arrangement.ts:70-81 (`shiftStory` is within one row only)
Problem: the only non-drag operations are reorder within a row, remove, and "add from library". Moving a placed story from Featured to Read This, promoting it to lead, or swapping lead and a row story works only by drag (`placeStory`). The non-drag substitute is remove, then find the story again in the library (which pages 4-12 at a time, search disallows many characters, UX-007), then add.
Path to failure: editor with keyboard or switch input wants the Featured #2 story as lead. No button exists; the lead's own card shows only "Remove".
Checked and not mitigated by: design-system.md:148 claims "every action also works with buttons"; that is false for cross-group moves and lead swaps. `placeStory` is already pure and tested, so a button path is cheap.
Impact: the agent file requires a non-drag path for curation; WCAG 2.1.1 and 2.5.7 Dragging Movements (AA in 2.2) not met for cross-group moves.
Fix: add a "Move to" menu or three small buttons per card (Make lead, Move to Featured, Move to Read This, shown only when valid) calling `placeStory(choices, story, from, {group, index: end})` through `apply`. Also Up/Down or Home/End are optional. Update design-system.md:148 to match.
Test: user-event: from Featured card click "Make lead"; old lead returns to the vacated slot; announcement names both.
Verify: complete a full rearrangement without a pointer.
Complexity: Medium   Regression risk: Low

UX-003 | Medium | High | Confirmed
Title: Save, failure and conflict messages are not reliably announced; the status region mounts with its content
Where: HE:217-251 (`role="status"` / `role="alert"` nodes mounted together with the bar), HE:214-216 (the always-present region only receives arrangement text)
Problem: live regions that are inserted into the DOM already containing text are skipped by several screen readers (NVDA with Firefox, VoiceOver iOS). "Saving selections…", "Homepage selections saved." and the conflict text all live in conditionally mounted regions. `run()` never calls `setAnnouncement`. Also `apply()` errors set both `notice` (role="alert") and `announcement` (HE:77-78), so they are read twice. Identical consecutive announcements (for example "Changes discarded." twice) are not re-read because the text does not change.
Path to failure: user presses Save with a screen reader; nothing is spoken until focus is moved onto the bar.
Checked and not mitigated by: no persistent container for the bar messages.
Impact: success and failure of the main action are silent for SR users; WCAG 4.1.3.
Fix: keep one always-mounted `role="status"` (polite) for save progress and success and one always-mounted `role="alert"` container for failures; set text into it from `run()`. Drop the duplicate announcement for notices. Append a zero-width toggle or a counter to repeated strings.
Test: render, click Save with a mocked action; the pre-existing region's text changes to "Homepage selections saved."
Verify: NVDA + Firefox, VoiceOver + Safari.
Complexity: Small   Regression risk: Low

UX-004 | Medium | Medium | Needs runtime check
Title: Sticky save bar can cover the focused card or button and fills the phone screen when it shows errors
Where: CSS:252-265 (`position: sticky; bottom: var(--space-4)`), globals.css:63-65 (`scroll-padding-bottom` only for `[data-draft-save-bar]`), HE:218 (no such attribute)
Problem: the article editor marks its bar with `data-draft-save-bar` so focused fields are scrolled clear of it. The homepage bar has no such mark, so keyboard focus on a card or library button near the bottom edge can land underneath the bar (WCAG 2.4.11 Focus Not Obscured). The bar wraps (`flex-wrap`): the alert text plus "Retry original request", "Reload selections", Discard and Save can stack to several rows at 320 to 375 px and hide roughly a third of the viewport. `.page` only adds `padding-block-end: 5rem` for a one-row bar.
Path to failure: dirty page on a phone, press Save while offline: message, two secondary buttons and two actions render in a floating card over the content.
Checked and not mitigated by: the bar appears only after a change, so the scroll padding would apply only when present.
Impact: obscured focus, reduced working area on phones.
Fix: add `data-draft-save-bar` (or a homepage equivalent with `scroll-padding-bottom` sized to the bar) while the bar is rendered; on small screens put Discard and Save in one row, and move the failure text and recovery buttons into a block above the board (inline, not sticky) while keeping only status plus the two actions sticky.
Test: unit: bar carries the attribute while rendered. Browser: at 375x667 tab to the last library card, assert its bounding box does not intersect the bar.
Verify: runtime check at 320 and 375 px on /dashboard/admin/homepage after one edit and after a forced "unavailable" result.
Complexity: Small   Regression risk: Low

UX-005 | Medium | High | Confirmed
Title: Discard has no confirmation or undo; Reload (a lesser loss) does
Where: HE:172-178 vs HE:179-190; SC (no undo anywhere)
Problem: one click on Discard throws away every unsaved placement, while the conflict "Reload" button asks "Reload homepage selections? Your unsaved changes will be lost." Placing a story on an occupied lead silently drops the previous lead (`addStory` and `placeStory` replace the lead; only "X added to Lead story" is announced). There is no undo for remove either.
Path to failure: an editor with 8 changes taps Discard next to Save on a phone (44 px targets, 8 px gap, CSS:275-279) and loses all work.
Checked and not mitigated by: the navigation guard only covers leaving the page.
Impact: unrecoverable data entry loss; inconsistent with the dialog already available (`useConfirm`).
Fix: confirm Discard when more than one change exists (or add a "Undo" action in the notice for 8 s). Announce and show "previous lead X was returned to the library / swapped" when a lead is replaced.
Test: click Discard; dialog opens; Keep editing leaves state; Discard confirms and resets.
Verify: manual.
Complexity: Small   Regression risk: Low

UX-006 | Medium | Medium | Probable
Title: After saving, removed slots look empty while the live homepage fills them with the newest stories; auto-filled slots are indistinguishable from chosen ones
Where: page.tsx:27-34 (shows `curation.effective`), HE:152-156 (`setBaseline(choices)`; `useState(saved)` is not reseeded after `router.refresh()`), no explanatory copy in the folder
Problem: on load the board shows the effective homepage, with automatic fill, as if every card were an editor pick. After saving a removal, the client keeps the slot empty ("Add a story"), but the public page is auto-filled (the server comment says so). Nothing says "empty slots show the newest published story". Link to the effective-versus-picked behaviour is unresolved in the docs; unverified link: whether `effective` of the refreshed server render is ever shown to the client (it is not, because state is initialised once).
Path to failure: admin removes a story, saves, opens the public page and sees a different story than the empty tile suggests; or saves without changes and pins the auto-filled stories.
Checked and not mitigated by: pgTAP covers the SQL, not the editor meaning.
Impact: curation outcome surprises the editor.
Fix: add one sentence under the board ("Empty slots show the newest published stories on the live homepage."), and mark auto-filled cards with an "Automatic" badge. Ask the owner whether saving should pin them. Needs a product decision; do not invent.
Test: render with `effective` containing auto items; badge shows.
Verify: compare board with the public homepage after save.
Complexity: Small   Regression risk: Low

UX-007 | Medium | High | Confirmed
Title: Story library: no result count, page position or live feedback; search rule rejects common title characters; error shown in the wrong place
Where: SL:11 (`searchPattern`), SL:64-79, SL:115-136, SL:138-141
Problem: (a) pager arrows are "←"/"→" with names "Previous stories"/"More stories" and no page number or count; (b) after search or page change nothing is announced and focus stays on the button; (c) the empty text "No published stories match." is the same whether no stories exist or the search found none, and there is no "Clear search" button; (d) the pattern allows only letters, numbers, space, apostrophe and hyphen, so a title containing a colon, ampersand, quote, period or comma cannot be searched; the rejection goes to `onNotice`, which appears in the sticky save bar far from the field (with disabled Save and Discard), without `aria-invalid` or description on the input; (e) the search input is `disabled` while saving, so a keyboard user's focus is lost; (f) `aria-busy` is only on the list, and a failed load leaves the old list under a `role="alert"` without a retry button (SL:138); (g) no filters at all (section, date, author); only title search.
Path to failure: user searches "Budget: what changed" and sees a bar message at the bottom of the viewport.
Checked and not mitigated by: the server action validates too, so a client pattern only duplicates it; the permitted set is a deliberate rule in the backend (not checked here).
Impact: finding a story to feature is the library's whole job.
Fix: show the validation message under the input with `aria-describedby`/`aria-invalid` and a local `role="alert"`; add a polite status such as "Showing 12 stories, page 2" and "No stories match 'x'"; add a "Clear search" button; give the failed load a "Try again" button; widen the pattern if the backend allows (decision).
Test: search "a:b" shows an inline error linked to the input; page forward updates the status text.
Verify: keyboard and screen-reader pass at /dashboard/admin/homepage.
Complexity: Medium   Regression risk: Low

UX-008 | Medium | Medium | Confirmed
Title: Slot structure semantics: empty tiles are list items, sections double-name, position is not exposed
Where: SB:34-35, 62-71, 88-96; SC:165-182 (`<li>` with only "Add a story")
Problem: each row `ol` always contains four `li`: filled cards plus "Add a story" tiles that are not interactive, so a screen reader announces "list, 4 items" for two stories and "Add a story" reads like a button that does nothing (the add action lives in the library). `section aria-label` repeats the `h2` text (use `aria-labelledby`); the h2 reads "Featured News 2/4" with no word "of". Cards do not say "1 of 4": position is only spoken inside move announcements. The lead `ol` holds one `li`. `libraryStrip`, `strip` have no names.
Fix: render empty tiles `aria-hidden="true"` or label them "Empty slot 3 of 4"; give each `ol` `aria-labelledby` of its heading; give the count `aria-label="2 of 4 stories"`; add visually hidden "Position 1 of 4" in each card.
Test: a11y snapshot: row list exposes only filled items; heading has an accessible count.
Verify: VoiceOver rotor over lists.
Complexity: Small   Regression risk: Low

UX-009 | Low | Medium | Needs runtime check
Title: Native drag and drop on touch; drag affordance and drop feedback
Where: SC:38-54, 85-103, CSS:85-97
Problem: HTML5 drag and drop is unreliable on touch (iOS Safari before 15, Android long-press with page scroll conflicts, horizontal scroll strips with `scroll-snap`). The only cue is `cursor: grab` on the whole card; there is no handle and no hint text, so touch users get no signal that buttons are the alternative. Drop feedback is a ring on the target card; there is no insertion marker, and dropping on an occupied card inserts before it when moving left but after it when moving right within a row (splice order in `placeStory`, arrangement.ts:105-109), which is not shown. The whole `li` is draggable, which also blocks text selection and, in Firefox, can interfere with button clicks.
Fix: add a one-line hint "Drag cards, or use the arrow and Add buttons"; consider a drag handle; test on iPhone and Android Chrome; show an insertion bar. Because the buttons exist, this is low until UX-002 is fixed.
Test: n/a (device).
Verify: runtime check at /dashboard/admin/homepage on iPhone Safari and Android Chrome (375 px): drag a library card to slot 2; scroll the strip while dragging; click buttons inside a draggable card in Firefox.
Complexity: Medium   Regression risk: Low

UX-010 | Low | Medium | Needs runtime check
Title: Library card buttons may overflow at the narrowest card width; ambiguous visible labels
Where: CSS:239-248, 224; SL:155-178
Problem: three flex buttons share one row in a 12 rem card (168 px inner) with 13 px bold text and padding; "Lead", "Featured" and "Read" min-contents plus padding plus gaps are about 180 px, so the row may exceed the card and be clipped by `overflow: hidden`. The visible "Read" does not say "Read This"; "Lead" does not say it replaces the lead.
Fix: let `.addRow` wrap (`flex-wrap: wrap`) or stack at narrow widths; visible text "Read This".
Verify: runtime check at 375 px, library strip at /dashboard/admin/homepage, strip tracks at 12 rem (the track grows to 14 rem only if space exists).
Complexity: Small   Regression risk: Low

UX-011 | Low | Medium | Confirmed
Title: "Already placed" is shown only by 55% opacity and disabled buttons; focus styles are missing on search controls
Where: CSS:236-238, CSS:188-215 (no `:focus-visible` for `.search input/button`), SC:107-111
Problem: taken cards drop to `opacity: 0.55`, which lowers the title text below 4.5:1 and carries state by colour/dimming alone (WCAG 1.4.1, 1.4.3; disabled controls are exempt, titles are not). Search input and button rely on the global `:focus-visible` rule (globals.css:44), which is acceptable, but the field rule in the dashboard shell (:where(.main) :where(input...):focus-visible) is zero-specificity; module `border` can override. Warn text "(archived; remove before saving)" is red on white (#b3261e, about 6:1, fine).
Fix: show a text badge "In Featured News" or "Placed" on taken cards and keep full-contrast text; verify the focus ring on the pill search input.
Verify: runtime check at desktop, tab through the search form.
Complexity: Small   Regression risk: Low

UX-012 | Low | High | Confirmed
Title: After a conflict, Save stays enabled on stale data and failure copy is generic; the "unavailable" state cannot be cancelled
Where: HE:33-43, HE:238-248, HE:72
Problem: after `conflict` the user can press Save again, which will conflict again; the copy "Reload to review the latest version" is the only path and it discards local edits (the only copy of the intended arrangement) without showing what changed. During `retry` the whole board, search and Discard are disabled (`blocked`), so on a persistent outage the user cannot cancel the retry or edit; only the leave-page guard remains. `invalid_input` also offers Reload although the fix is to edit. The bar stays after a successful save with two disabled buttons until the next edit.
Fix: disable Save with a hint after `conflict` until reload; add a "Cancel retry" action (clears `retry`, keeps edits); show Reload only for conflict codes; hide the bar a few seconds after success.
Test: after a conflict result Save is disabled; after unavailable, Cancel retry re-enables editing.
Verify: mock action results.
Complexity: Small   Regression risk: Low

Handoffs
- Server `listHomepageStoriesAction` search rules (backend) are the reason for UX-007(d); owner should decide whether to widen them.
- Sticky save bar consistency with the editor's save bar (`data-draft-save-bar`, globals.css:63) belongs to area 12 as a shared pattern.
- No browser tests for keyboard-only curation exist (the admin-homepage spec is stale per DEFERRED.md): add after UX-002.

Decision challenges
- docs/design-system.md:148 says "every action also works with buttons": not true for cross-row and lead moves (UX-002). Update the doc or add the buttons.

Examined with no findings
- Contrast of primary text, brand focus ring (3 px brand outline on action buttons), 44 px control size (`--dash-control`; 36 px on fine-pointer desktop, still above 24 px AA), reduced motion (no animation in this feature): source-level only.
- Navigation guard coverage (`useDraftNavigationGuard`) and the pending double-submit guard (`busy` ref).

Not examined
- Rendered appearance at any viewport (all visual claims need the runtime checks listed). Public homepage components, SQL, and `homepage-editor.test.tsx` coverage. Dark mode (none found).

Top five: UX-002, UX-001, UX-003, UX-004, UX-007
