# Raw report: ui-ux-reviewer (2026-11-27, main a05d5f2)

Condensed copy of the reviewer's final message (ID, severity, confidence, location, problem, fix); the full text is in the session transcript. Static review only; nothing was run, visual claims marked Needs runtime check.

UX-001 | Medium | High | Confirmed. A cancelled "Replace image" leaves stale state, so the next toolbar upload swaps the old photo instead of inserting. Where: draft-body-image-control.tsx:524-527 (set), :420-427 (only reset path), :269-284 (use), :82-83. `setReplacing(selected)` runs on Replace; `setReplacing(null)` only inside onChange for an empty file; a cancelled picker fires no change. Then toolbar Insert image calls applyReplacement and silently swaps image A; the New image panel (alt/caption/credit) stays hidden. Recovery by undo only. Fix: reset `replacing` when the toolbar opens the picker; listen for the input's cancel event. Test: cancel Replace, then insert, expect insert flow.

UX-002 | Medium | High | Needs runtime check. Icon tooltips are clipped and not wrapped or dismissible. Where: icon-button.module.css:9-31 (::after, nowrap, pointer-events none); homepage-editor.module.css:72-83 (.card overflow hidden), :60-66, :227; draft-body-image-control.module.css (.popover overflow-y auto). Slot-card labels are wider than the 10.5rem card; long "Delete article: <title>" labels can run past the viewport; WCAG 1.4.13 (not dismissible, not hoverable). Aria-labels exist. Fix: allow wrapping with max-width, flip below where clipped, or use a portal/popover; Escape dismissal. Related UX-009.

UX-003 | Medium | Medium | Probable. The image settings popover is a dialog that never takes focus and Escape works only inside it. Where: draft-body-image-control.tsx:491-503, :155-159; draft-editor.tsx:193. Popover opens when a chip is selected but focus stays in the editor; no announcement; Escape handled only on the popover; it covers the next lines. Fix: handle Escape at editor level when settings are open; announce via the status line; or Enter on the chip; use group role if focus does not move.

UX-004 | Medium | Medium | Needs runtime check. On a phone the image settings sheet can cover the image and the on-screen keyboard. Where: draft-body-image-control.module.css (max-width 40rem: fixed bottom, max-height 70dvh); draft-image-node.ts:78-100. No backdrop, scroll lock or scrollIntoView; focused input and Save can sit behind the keyboard. Fix: cap near 50dvh, scroll the focused field into view, or a modal route on coarse pointers.

UX-005 | Medium | High | Confirmed. The shared confirm dialog has aria-modal="true" but no focus trap and no inert background. Where: confirm-dialog/use-confirm.tsx:67-108, :128-137 (only Escape handled). Tab from the last button reaches the page behind; row actions are not disabled while open. Affects archive, delete, discard upload, remove image, reload. Fix: native dialog showModal() or a Tab trap plus inert on siblings.

UX-006 | Medium | High | Confirmed. Profile moderation applies irreversible edits with no confirmation. Where: profile-moderation.tsx:48-76, :93-125. Clear biography, Reset display name, Hide public author page are applied by Save with no confirm or person's name; success text only. Design system says to confirm destructive actions. Fix: useConfirm when clearBiography or resetDisplayName is set, naming the person; "cannot be undone" note.

UX-007 | Medium | Medium | Needs runtime check. Sideways rows can clip the keyboard focus ring and give no scroll cue. Where: home-section.module.css:42-55; home-featured.module.css:74-88; reader-layout.module.css:33-36 (outline-offset 4px). overflow-x auto cuts the 3px ring on first cards at 390px. WCAG 2.4.7 and 2.4.11. Fix: padding plus negative margin on the container or an inset outline.

UX-008 | Low | High | Confirmed. Correction textarea takes its accessible name from a long help paragraph; errors not tied to the field. Where: article-correction.tsx:100-115, :133-135. Disabled during save drops focus; Remove correction has no confirm. Fix: short visible label, aria-describedby, aria-invalid, readOnly during save, confirm removal.

UX-009 | Low | Medium | Needs runtime check. Touch users get no label for icon-only controls. Where: icon-button.module.css:32-36 (hover: none hides the tooltip); article-row-actions.tsx:134-141, :158-166, slot cards, library pager. Judgement call. Fix: keep visible text for main row actions on narrow screens, or show the label on :focus/:active; at minimum keep Delete labelled.

UX-010 | Low | Medium | Probable. Homepage curation: lost focus and misleading empty tiles for keyboard users. Where: story-card.tsx:150-158, :208-211; homepage-editor.tsx:100-110. After Remove or edge move the focused button unmounts; empty tiles say "Drop a story" but are not interactive; lead cannot be swapped by keyboard. Fix: restore focus, change tile text, mark decorative.

UX-011 | Low | Medium | Probable. Image text errors are generic and not associated to fields. Where: draft-body-image-control.tsx:39-40, :161-168, :361-402, :488, :553. One TEXT_ERROR string; alt has no aria-invalid; two role=alert regions possible; upload failure invisible after Close during replace. Fix: per-field errors, mirror upload errors into the status region.

UX-012 | Low | Medium | Needs runtime check. Dashboard on phones: signed-in name hidden, nav chip row has no overflow cue. Where: dashboard-shell.module.css:293-322; dashboard-nav.module.css:45-72; dashboard-nav.tsx:70-91 (group headings aria-hidden). Fix: initial or menu for the name, edge fades, aria-label on each list.

UX-013 | Low | Medium | Needs runtime check. Moderation disclosure summary is small (about 20px tall under 24px WCAG 2.5.8; muted colour contrast unchecked). Where: admin-members.module.css:246-284; dashboard-shell.module.css:355-364 covers buttons and inputs only. Fix: min-block-size 2.75rem under pointer: coarse.

UX-014 | Low | Medium | Probable. Archive "Load more" after a failed load keeps its label. Where: archive-more.tsx:48-92, :122-131. Mostly well built. Fix (optional): relabel to "Open next page" after failure.

Handoffs: the role=dialog popover writes panel.style.* through the DOM (CSP-safe) but should be covered by a Playwright test under the strict nonce CSP; draft-body-image-control.test.tsx lacks a cancelled-picker case (UX-001).
Decision challenges: none.
Examined with no findings: reader navigation (Escape, aria-expanded, focus return); dashboard back link; article row actions confirm text; homepage editor live regions; reduced-motion handling.
Not examined: runtime rendering, contrast ratios, Tiptap toolbar keyboard model, draft-form validation timing, lists/tables beyond row actions, public article and search pages, skeletons, taxonomy/site/media-cleanup admin pages, human screen-reader behaviour.
Top five: UX-001, UX-005, UX-002, UX-003, UX-006.
