# Raw report: ui-ux-reviewer (2026-11-28, working tree on a05d5f2)

Condensed copy of the reviewer's final message (findings, one line each). Source inspection only; no runtime checks.

- UX-001 Medium, needs runtime check: homepage curation drops focus after Move, Remove or library Add (story-card.tsx:127-153, story-library.tsx:154-180, homepage-editor.tsx:95-113; no `.focus()` in the folder). Fix: refocus a still-enabled control.
- UX-002 Medium, confirmed: `src/app/(dashboard)/dashboard/error.tsx` renders ArticleListError ("Unable to load your articles") for every dashboard route. Fix: generic boundary message.
- UX-003 Low, confirmed: archive-more.tsx:67-72,135-142 failure status says "Select Load more articles" but the link now reads "Open next page".
- UX-004 Medium, needs runtime check: confirm dialog has no max-height or scroll (confirm-dialog.module.css:1-20); return-note variant can clip at 320 px, short viewports or 400% zoom.
- UX-005 Low, confirmed: use-confirm.tsx:40-45 returns focus to an opener that may be unmounted after a destructive action.
- UX-006 Low, confirmed: dashboard-nav.tsx:16-24,97-110 group headings aria-hidden; "Administration" link goes to the all-articles list.
- UX-007 Low, confirmed: article-body.tsx:49-56 links use target=_blank with no warning.
- UX-008 Low, needs runtime check: icon-button tooltip can only be dismissed with Escape while the button is focused; may cover neighbouring buttons.
- UX-009 Low, confirmed: draft-navigation-guard.tsx:24-32,49 still uses window.confirm (C-31 overlap).

Handoff: confirm archive-more "Load more" double activation is idempotent (archive-more.tsx:132-142).
Not examined: colour contrast, responsive layouts at 320/375/768/1280, toolbar keyboard model, public templates beyond the diff, admin site/taxonomy/audit forms.
