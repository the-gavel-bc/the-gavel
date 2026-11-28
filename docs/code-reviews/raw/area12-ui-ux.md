# Area 12: design system and accessibility sweep (UX-)

Code root: /private/tmp/the-gavel-uiux. Read only. Source inspection only: visual claims are marked `Needs runtime check` with page and viewport. Contrast ratios below were computed from the hex values (WCAG relative luminance).

Contrast results for the main pairs (all pass AA unless stated): body ink #14161c on white 18:1; reader muted #5d6470 on white 5.8, on #eef2fc 5.3; dashboard muted on #f6f7fb 5.57; white on band #4a72cf 4.57 (white on the 16 and 24 percent dark pills 5.75 and 6.4); white on #c13584 5.11, #0a66c2 5.69, #1665cc 5.57; #14161c on #1db954 6.99; footer #c4c9d4 and #b8cbf7 on #111 11.4 and 11.6; accent #1e4aa8 on #eef2fc 7.21; danger #b3261e on #fdf1f0 5.92 and on #fdecea 5.72; white on #b3261e 6.54; publish button white on #1e7a46 5.35; field border #848d9c on white 3.35 and on #f6f7fb 3.13 (non-text 3:1 passes); status badges 5.8 to 8.8. Only the white-on-band 4.57 is close to the line, and it passes. The 20 percent white hover disc behind the mobile hamburger gives the white icon 3.21 (icon, 3:1 passes).

## Findings

UX-001 | Medium | Medium | Needs runtime check
Title: Mobile menu panel stays open after a link is followed
Where: src/frontend/components/site/reader-navigation/reader-navigation.tsx:14-56 (effect runs once, `[]`), :90 (`<details open>`), reader-navigation.module.css:110-121 (panel is `position:absolute`, overlays the page)
Problem: the only things that close the primary menu are Escape and the media-query change. `usePathname` is read (line 15) but never used to close the disclosure. The header lives in the shared public layout, so it is not remounted on client navigation.
Path to failure: at under 45rem the reader opens the menu, taps "About". Next performs a soft navigation, the header persists, the `<details>` keeps its `open` property, and the blue full-width panel (up to 100dvh minus 3.5rem) still covers the new page until the reader taps the hamburger again. Category links inside the dropdown behave the same way.
Checked and not mitigated by: the outside-pointerdown handler (lines 31-38) only closes nested category `details`, and the tests (reader-navigation.test.tsx) never navigate.
Impact: every phone reader on every navigation; screen reader and keyboard users also land behind an open panel.
Fix: in an effect keyed on `pathname`, set `menu.current.open = false` when the viewport is narrow (`!wide.matches`) and also close nested `details[open]`.
Test: reader-navigation.test.tsx, "closes the mobile menu after the pathname changes": render narrow, open, re-render with a new mocked pathname, assert `open === false`; at wide width assert it stays open.
Verify: Playwright mobile project, open menu, click About, assert the panel is hidden and the page content is visible. Look at / and /about at 375 px.
Complexity: Small   Regression risk: Low

UX-002 | Medium | High | Confirmed
Title: Every dashboard page has the same document title "Dashboard"
Where: src/app/(dashboard)/dashboard/layout.tsx:8 (`export const metadata = excludedMetadata("Dashboard")`); no dashboard page exports `metadata` or `generateMetadata` (rg over src/app/(dashboard) finds only the layout)
Problem: titles for the editor, members, taxonomy, homepage, audit and site pages are all "Dashboard" (or "Dashboard | The Gavel").
Path to failure: a screen reader user, a tab strip, browser history and the Next route announcer all read "Dashboard" after every navigation, so a route change is not announced as a change. WCAG 2.4.2 (Page Titled, A) asks for a descriptive title.
Checked and not mitigated by: the `h1` on each page (it exists, but the title and the route announcer use `<title>`); no template is defined in the dashboard layout.
Impact: all staff using assistive technology, anyone with several dashboard tabs.
Fix: give the dashboard layout `title: { default: "Dashboard", template: "%s | Dashboard | The Gavel" }` and export `metadata` (with the same robots exclusion) from each page with its h1 text; use `generateMetadata` for the two article pages.
Test: one unit test per page asserting its metadata title equals its h1 text (can share a table).
Verify: open each page and read `document.title`.
Complexity: Small   Regression risk: Low

UX-003 | Medium | High | Confirmed
Title: Desk form validation is one generic alert; fields are not marked invalid or described, and fields disable on save
Where: src/frontend/features/site-information/components/admin-site/site-information-form.tsx:109-112, 122-195 (every field has `disabled={blocked}`), 196-205; also own-profile-form.tsx:112, create-taxonomy-form.tsx:146, add-people-form.tsx:104,116. Compare the draft forms, which do wire `aria-invalid` and `aria-describedby` (draft-metadata-fields.tsx).
Problem: `siteInformationCommandSchema.safeParse` failure becomes `setResult({ ok:false, code:"invalid_input" })`, shown as "Check the field lengths, email and social links. Plain text only." in a `role="alert"` block. No field gets `aria-invalid`, `aria-describedby` or focus, and the message does not say which field. The same pattern appears in the profile, taxonomy-create and add-people forms. While a save runs, every input and the focused submit button become `disabled`, which drops keyboard focus to the body.
Path to failure: an administrator pastes a bad Facebook URL and presses Save. A sighted user sees one sentence and must guess among five URL fields; a screen reader user hears the alert but has no way to land on the field. After Save, focus is lost from the button.
Checked and not mitigated by: native `type="url"` and `type="email"` validation (partly covers format but not length or scheme rules the schema enforces); the design system requires "inline errors, summary for submission errors" and "form errors associated with fields" (docs/design-system.md, Core patterns and Accessibility).
Impact: WCAG 3.3.1, 3.3.3, 4.1.2 and 2.4.3 for all admin and profile forms.
Fix: map zod issues to per-field messages, render each under its field with an id, set `aria-invalid` and `aria-describedby`, move focus to the first invalid field (or to an error summary with `tabIndex={-1}`, as draft-form.tsx:248 already does). Use `aria-disabled` plus a guard instead of `disabled` on the focused submit button, or restore focus after the save.
Test: site-information-form.test.tsx, "marks the invalid URL field and focuses it": enter "not a url", submit, expect the field to have `aria-invalid="true"`, an `aria-describedby` target with text, and `document.activeElement` to be that field.
Verify: keyboard and screen reader pass over /dashboard/admin/site and /dashboard/profile.
Complexity: Medium   Regression risk: Low
Related: DEFERRED C-36 (field error styling, editor only).

UX-004 | Medium | High | Confirmed
Title: One generic article-list error screen serves every dashboard page, and dashboard 404s fall out of the dashboard
Where: src/app/(dashboard)/dashboard/error.tsx:1-14, article-list-error.tsx:4-18; src/app/(dashboard)/dashboard/articles/[id]/page.tsx:16,34 and admin/articles/[id]/page.tsx:26,42 call `notFound()`; the only not-found files are src/app/not-found.tsx, (home), (public)
Problem: the dashboard error boundary always says "Unable to load your articles" with a link to "Newest articles", on the Members, Taxonomy, Homepage, Site and Audit pages too, and it renders no `h1`. A bad or foreign article id calls `notFound()`, which renders the root not-found (src/app/not-found.tsx): the public shell with the reader navigation, a search box and "find a published story", with no dashboard navigation or way back to the desk except "Home".
Path to failure: a rendering error on /dashboard/admin/taxonomy shows article wording and no heading; an editor following a stale link to a deleted article lands on the public 404.
Checked and not mitigated by: pages catch most data errors themselves (they render their own alert), so this affects only thrown errors and 404s; no `not-found.tsx` exists under the dashboard segment.
Impact: confusing recovery for staff; page without `h1`.
Fix: add src/app/(dashboard)/dashboard/not-found.tsx (inside the shell) and make `error.tsx` generic ("This page could not be loaded", an `h1`, Try again, link to My articles); keep ArticleListError for the list pages only.
Test: render `error.tsx` and assert one `h1`, a retry button and no "articles" wording; render the dashboard not-found and assert the dashboard nav is present.
Verify: visit /dashboard/articles/00000000-0000-0000-0000-000000000000 as an editor.
Complexity: Small   Regression risk: Low

UX-005 | Low | Medium | Needs runtime check
Title: Sign-in and access-pending use the public chrome without the reader surface and with the legacy blue
Where: src/app/(auth)/sign-in/page.tsx:20-37, (auth)/access-pending/page.tsx; src/frontend/components/site/public-shell/public-shell.tsx (no `ReaderSurface`; compare src/app/_components/public-reader-shell/public-reader-shell.tsx:25 and src/app/not-found.tsx, which wrap it); src/app/globals.css:2 (`--color-brand: #164f86`), button.module.css:3
Problem: these pages render `PublicShell` outside `ReaderSurface`, so the reader tokens, display font on headings and the scoped focus ring are absent, and the shared `Button` takes the global palette: #164f86 with #0c3459 hover, while the dashboard remaps `--color-brand` to #1e4aa8 and the reader uses #1e4aa8 and #4a72cf. The h1 and body copy fall back to Arial (globals.css:10) between a serif masthead and a navy footer.
Path to failure: the first screen every staff member sees looks unrelated to both the site and the desk. (Contrast is fine: #164f86 on white 8.4.)
Checked and not mitigated by: the nav and footer modules carry hex fallbacks (that is why the chrome still renders); nothing styles the page body.
Impact: brand inconsistency on the one screen shared by all staff; low risk of misread controls.
Fix: wrap both pages in `ReaderSurface` (as not-found does) and give the page a small module (centered card, 46rem). Retire or document the legacy `--color-*` roles in globals.css.
Test: render sign-in and assert it sits inside `[data-reader-surface]`.
Verify: look at /sign-in and /access-pending at 1280 px and 375 px, signed out.
Complexity: Small   Regression risk: Low

UX-006 | Low | High | Confirmed
Title: Design tokens: three parallel palettes, 60-odd raw hex values, and the badge colours copied six times
Where: src/app/globals.css:1-18 (legacy), reader-layout.module.css:1-23 (`--reader-*`), dashboard-shell.module.css:2-17 (`--dash-*`); status colours repeated in status-badge.module.css:10-24, dashboard/admin-list/admin-list.module.css:77-87, memberships/admin-members.module.css:187-204, articles/admin-audit.module.css:94-112, taxonomy/taxonomy-list.module.css:65-70, media/media-cleanup.module.css:10-19; `var(--dash-x, #hex)` fallbacks repeated in button.module.css and confirm-dialog.module.css
Problem: docs/design-system.md says "Use semantic color roles rather than raw colors inside components" and promises tokens. In code the same "draft/published/archived/in review" pairs are literal hex in six files and have already drifted: in review is #e6eefc/#1e3f8f in the badge and #e7edfb/#1e3a8a in the members list; danger tint is #fdf1f0 (tokens) and #fdecea (audit); the publish button is green #1e7a46 while the Published badge is #1e6b3a (article-list.module.css:98-104). Radii are 8, 10, 12 and 14 px by feel (rg: 17 uses of 12px, 11 of 8px, 6 each of 10 and 14px) with no radius token; font sizes are 12 different rem values.
Path to failure: the next tweak to a status colour must be made in six places; one will be missed (it already has).
Checked and not mitigated by: every pair still passes AA, so this is consistency debt, not a contrast failure.
Impact: maintainability and visual drift; no user harm today.
Fix: define `--status-draft/-published/-archived/-review` (fg and bg), `--radius-card/-control` and a type scale once on the dashboard surface (and a shared `StatusPill` class) and replace the literals; update docs/design-system.md to name the three palettes and why they are separate.
Test: a lint-style unit test (rg over *.module.css) that fails on new `#[0-9a-f]{6}` outside the token files and an allowlist.
Verify: grep count falls; screenshots of lists unchanged.
Complexity: Medium   Regression risk: Low

UX-007 | Low | High | Confirmed
Title: Reduced-motion handling is incomplete, and the design doc claims more than the code does
Where: motion without a `prefers-reduced-motion` rule: reader/article-card.module.css:21,33 (image scale on hover, `:active` scale), home-section.module.css:29,37 (arrow translate), archive-lead.module.css:31,61, pagination.module.css:19, category-chips.module.css:21, site-information.module.css:39, home-hero.module.css:58, home-latest.module.css:37, reader-states.module.css:23, article-context.module.css:39, site-header.module.css:17. Compare docs/design-system.md ("All motion is off under prefers-reduced-motion" and "grids and lists rise into view with scroll-driven CSS"). rg finds `animation-timeline` only for the article progress bar (articles/[slug]/page.module.css:27, correctly gated), no entrance animation.
Problem: the large movements (image zoom, scale on press, arrow slide) still animate; the ones that do honour the preference are the nav, skeletons, shimmer, dashboard and Button. The docs describe an entrance animation that does not exist.
Path to failure: a user with vestibular sensitivity sees the 5 percent zoom and slide on every card hover and press.
Checked and not mitigated by: these are short 180 ms hover transitions, so severity is low (WCAG 2.3.3 is AAA); the shimmer runs 4 times then parks (story-image.module.css:26).
Impact: small. Doc is inaccurate.
Fix: one global rule in ReaderSurface: `@media (prefers-reduced-motion: reduce){ .surface *,.surface *::before{ transition:none; animation:none } }` (the nav already uses this form); correct the doc sentence.
Test: none practical in jsdom; add a CSS-text assertion that the reduced-motion block exists in reader-layout.module.css.
Verify: DevTools "Emulate prefers-reduced-motion" on / and an archive; hover a card.
Complexity: Small   Regression risk: Low

UX-008 | Low | Medium | Probable
Title: Confirm dialog loses typed text on backdrop click and can return focus to a removed element
Where: src/frontend/components/ui/confirm-dialog/use-confirm.tsx:80-82 (`onMouseDown` on the backdrop calls `settle(false)`), :38 (`opener.current?.focus()`), :64-75
Problem: with `noteLabel` (return-with-note) a stray mouse press outside the dialog cancels it and discards the written note, with no confirmation. After confirm, `settle` focuses the opener; when the action removed that element (delete, archive, return from the queue) the call is a no-op and focus drops to the body. The missing focus trap and inert page are already DEFERRED C-31 and not repeated here.
Path to failure: an editor types a long return note, drags a text selection out of the textarea and releases on the backdrop; or confirms "Delete" on a row that then disappears.
Checked and not mitigated by: Escape handling is correct (document keydown); Cancel is focused first for plain confirms (safe default).
Impact: lost note text; keyboard users restart from the top of the page after destructive actions.
Fix: ignore backdrop presses when `noteLabel` is set and the note is non-empty; if the opener is no longer connected, focus the dialog's owner heading or `main`.
Test: use-confirm.test.tsx, "backdrop press keeps a typed note dialog open".
Verify: manual in the review queue.
Complexity: Small   Regression risk: Low
Related: DEFERRED C-31.

UX-009 | Low | High | Confirmed
Title: Navigation semantics: dashboard group names hidden, section "current" only for exact paths
Where: src/frontend/components/dashboard/dashboard-nav/dashboard-nav.tsx:68-86 (the "Workspace" and "Admin" `<p aria-hidden="true">`), reader-navigation.tsx:170-177 (section link gets `aria-current` only on exact `pathname === href`, otherwise only `data-active`)
Problem: the dashboard nav is one landmark holding two lists whose only labels are `aria-hidden`, so a screen reader user cannot tell that the second seven links are the admin group. On category and article-in-section pages the reader nav marks the section with a style hook only; `aria-current` is unset, so assistive technology reports no current location (the pill is conveyed visually only).
Path to failure: tabbing the dashboard nav as an administrator reads 11 unlabelled links; browsing /sections/news/categories/campus shows a highlighted "News" that is not exposed.
Checked and not mitigated by: the page `h1` and the visible styling; `aria-current` is correct for exact matches in both navs.
Impact: WCAG 1.3.1 and 2.4.8 context for screen reader users.
Fix: make the group headings real (use `aria-labelledby` on each `ul` with the `p` ids, drop `aria-hidden`) and set `aria-current="true"` on the section link when `data-active` applies.
Test: dashboard-nav.test.tsx asserts two lists with accessible names "Workspace" and "Admin"; reader-navigation.test.tsx asserts `aria-current="true"` on the section for a category path.
Verify: VoiceOver rotor list of links on /dashboard/admin/taxonomy.
Complexity: Small   Regression risk: Low

UX-010 | Low | Medium | Needs runtime check
Title: Fine-pointer controls shrink to 36 px, against the documented 44 px; hybrid touch laptops match `pointer: fine`
Where: dashboard-shell.module.css:315-320 (`--dash-control: 2.25rem` for `(pointer: fine) and (min-width: 48rem)`); docs/design-system.md (Public shell, "44px minimum-height controls"; Dashboard refresh); also the 11 px uppercase tag labels at search-form.module.css:196 (0.6875rem) and the 12 px nav headings at dashboard-nav.module.css:6
Problem: desk buttons, fields and pills drop from 44 to 36 px on wide screens with a mouse. 36 px still passes WCAG 2.5.8 (24 px minimum), so this is not an AA failure, but the doc promises 44 px and touch-screen laptops and tablets with a trackpad report a fine primary pointer.
Path to failure: an editor on a touch laptop taps Save or the sticky bar buttons with a 36 px target and 8 px gaps.
Checked and not mitigated by: the pill padding and 8 px margins between adjacent buttons (dashboard-shell.module.css:254).
Impact: marginal; documentation drift and fine type in two small labels.
Fix: keep 44 px as default and only compact with `(hover: hover) and (pointer: fine) and (any-pointer: fine) and not (any-pointer: coarse)`, or state the 36 px rule in the design doc; raise the two small labels to at least 0.75rem.
Test: none (CSS); manual.
Verify: Chrome DevTools touch emulation at 1280 px on /dashboard and /dashboard/admin/members.
Complexity: Small   Regression risk: Low

UX-011 | Low | Medium | Needs runtime check
Title: Most dashboard routes have no loading state
Where: src/app/(dashboard)/dashboard/admin/articles/loading.tsx and admin/articles/[id]/loading.tsx are the only `loading.tsx` files under src/app (rg `loading.tsx`); /dashboard, review, profile, members, taxonomy, homepage, audit, site, media-cleanup have none; the nav links use `prefetch={false}` (dashboard-nav.tsx:36)
Problem: with prefetch off and no `loading.tsx`, a click on a nav item waits for the server render with no feedback (no skeleton, no busy state) while the old page stays; slow admin queries (audit, taxonomy) look like a dead link. The two existing loading states are a bare `<p role="status">` with no layout and no `h1`.
Path to failure: administrator clicks "Article activity" on a cold database and sees nothing for 1 to 2 s, clicks again.
Checked and not mitigated by: Next shows nothing by default for a dynamic route without a boundary; the reader side has a deliberate client-side skeleton (route-transition.tsx) that explicitly skips /dashboard (line 17).
Impact: perceived responsiveness for staff on slow connections.
Fix: add one shared dashboard `loading.tsx` (a card skeleton with `role="status"` text "Loading…") at src/app/(dashboard)/dashboard/loading.tsx; keep the page-specific ones.
Test: render test for the boundary text and role.
Verify: throttle to Slow 4G, click through the admin nav; note the feedback delay.
Complexity: Small   Regression risk: Low

UX-012 | Informational | Medium | Confirmed
Title: Dark mode and forced colours are not supported, and that is not documented
Where: src/app/globals.css (no `color-scheme`), no `prefers-color-scheme` or `forced-colors` in any CSS (rg finds none); docs/design-system.md silent; dashboard-shell.module.css:279-297 styles `table`, but no `<table>` is rendered anywhere in src (rg finds none)
Problem: all surfaces are light-only and `color-scheme` is not declared, so a browser dark mode paints only native controls (scrollbars, date pickers) light-on-light by default and some UI (autofill, select popups) may clash. Under Windows forced colours the transparent focus outline on dashboard inputs (dashboard-shell.module.css:192) is fine, but the pill current-page backgrounds (reader nav 24 percent dark tint, dashboard nav soft fill) rely on background colour that forced colours removes; the reader keeps an underline, the dashboard nav keeps an inset shadow that is also removed, so the current page is not marked.
Path to failure: Windows High Contrast user on /dashboard/admin/members cannot see which nav item is current.
Checked and not mitigated by: `aria-current="page"` is correct (assistive technology is fine); reader nav also underlines the current item.
Impact: low; a deliberate absence is acceptable for MVP but should be recorded.
Fix: add one line to docs/design-system.md ("light only; forced-colors supported by outlines and underlines"), set `color-scheme: light` on `:root`, add `@media (forced-colors: active){ .link[aria-current="page"]{ border-inline-start: 4px solid CanvasText } }` in dashboard-nav.module.css; delete the dead table rules.
Test: none.
Verify: Chrome DevTools "Emulate forced-colors: active" on /dashboard.
Complexity: Small   Regression risk: Low

## Handoffs

- DEFERRED C-31 (dialog focus trap) and C-33 (save bar on phones) still stand; not re-reported.
- homepage-editor.module.css and slot-board (area 6) were not read for keyboard and drag behaviour.

## Decision challenges

None.

## Examined with no findings

- Focus-visible: no `outline:none` or `outline:0` anywhere in *.css (rg); global ring in globals.css:34, reader `:where` ring with white overrides on blue and dark surfaces, Button and dialog rings: consistent, 3 px, contrast above 3:1 on their backgrounds (the one exception, the blue ring on the band at 1.77, is overridden with white in nav, search and desk link). Skim level on the draft editor controls.
- Skip link on both shells: present, off-screen until focus, fixed, target `#main-content` exists on both (the dashboard main has no `tabIndex=-1`; relied on browser fragment focus, which works in current engines).
- Headings: one `h1` per page in every route and state read (rg of `<h1`), reader home uses a screen-reader-only `h1`, footer headings are `h2`/`h3`. Landmarks: header, labelled navs, single main, footer.
- Public search: form role, label, Escape and arrow-key behaviour, suggestions list; adequate for keyboard. Contrast of all main token pairs computed above.
- Article body renderer typography: 18 px serif, 46 rem measure, h2/h3 hierarchy, caption 5.8:1, underlined links, overflow-wrap; no issues.
- Shared Button, LinkButton and StatusBadge: reduced motion, 44 px, disabled state, text labels (not colour only).
- Reader category dropdowns: hover, click, touch, blur and Escape handling read in full; sound apart from UX-001.

## Not examined

- Any rendering, spacing or responsive claim (needs the runtime checks named above); screen reader behaviour; the editor toolbar and homepage curation UI (areas 4 and 6); admin-list, admin-members and taxonomy list markup; page-level copy.

## Top five by priority

1. UX-001 mobile menu stays open after navigation
2. UX-003 form errors not associated with fields; focus lost on save
3. UX-002 identical dashboard document titles
4. UX-004 generic dashboard error and 404 outside the shell
5. UX-006 token and badge palette duplication (prevents the next drift)
