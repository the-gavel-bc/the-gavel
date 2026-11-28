# Area 12 code quality review: shared UI and styling code

Code root: /private/tmp/the-gavel-uiux. Read-only static review (rg, sed). No build or test run. Paths are relative to `src/` unless noted. Line numbers are from this checkout.

## Findings

```text
QUAL-001 | Medium | High | Confirmed
Title: Dashboard base link rule strips the underline from links in rendered article bodies
Where: frontend/components/dashboard/dashboard-shell/dashboard-shell.module.css:108-115; frontend/features/articles/components/draft-editor/draft-read-only-body.tsx (renders frontend/components/article-body/article-body.tsx:43-52); frontend/components/article-body/article-body.module.css (no `a` rule)
Problem: `.main a:is(:not([class]), [class=""]) { font-weight: 600; text-decoration: none; }` matches every class-less anchor under `.main`. ArticleBody emits class-less `<a href target=_blank>` for link marks, and it is rendered by the dashboard read-only body. article-body.module.css has no link rule, so the dashboard rule wins.
Path to failure: an editor or admin opens a submitted article in the dashboard. Inline links show as bold blue text with no underline (hover only). Text links in running prose are then distinguished by colour and weight only (WCAG 1.4.1 risk), and the preview no longer matches the public page.
Checked and not mitigated by: `:where()` in the other base rules does not apply here, this rule is the one non-zero-specificity link rule; ArticleBody does not style `a`; no test asserts link styling.
Impact: reviewers see a different link look from readers; weak non-colour cue in body text.
Fix: add `.body a { text-decoration: underline; font-weight: inherit; }` (or the public link style) to article-body.module.css, using a selector that outranks the dashboard rule's (0,2,1) specificity, for example `.root a[href]` (class plus attribute plus element) on the module's root class.
Test: component test cannot see CSS; add a Playwright computed-style check on a dashboard read-only article with a link: `text-decoration-line` contains `underline`.
Verify: open a draft with a link mark as a reviewer; link is underlined.
Complexity: Small   Regression risk: Low
Related: QUAL-002
```

```text
QUAL-002 | Medium | High | Confirmed
Title: Dashboard base styles are unscoped element selectors that reach into every feature and into shared content
Where: frontend/components/dashboard/dashboard-shell/dashboard-shell.module.css:92-215 (about 25 `:where(.main) :where(tag)` rules), 108-135 (`.main a:is(:not([class]), [class=""])`, `.main nav[aria-label$=" pages"] a...`), 54-57 (`.account :global(button)`), 247-255 (`.main select:not([multiple])`)
Problem: the shell styles h1, h2, a, label, input, select, textarea, fieldset, legend, table, th, td, `button:not([class])`, `p[role=status]`, `div[role=alert]` for the whole dashboard. Features then depend on that implicitly (42 raw `<button>` elements in src, only 3 with a className; only 18 files use the Button component). Three rules break the "`:where()` so feature classes always win" comment at the top of the file: the class-less link rules, the pagination rule keyed on the string suffix `aria-label$=" pages"`, and `.main select:not([multiple])` whose comment admits it "outranks the per-component select rules". `.account :global(button)` styles a button in another component by element name.
Path to failure: any new class-less `<a>`, `<button>`, `<table>` or `<select>` rendered under `.main` (including shared components such as ArticleBody, ConfirmDialog internals, or a future widget) silently inherits dashboard styling; renaming an aria-label ("Next pages") silently drops the pill style; a feature that wants a different select needs a higher-specificity override.
Checked and not mitigated by: CSS Modules do not scope element selectors; no visual or style test exists for the shell.
Impact: hidden coupling and specificity fights; maintenance cost grows with every feature. Not a runtime bug today apart from QUAL-001.
Fix: smallest step: (a) make the pagination links use an explicit class or LinkButton instead of the aria-label selector; (b) move the select arrow rule under `:where(.main)` plus `:where(select:not([multiple]))` and drop the specificity hack by making feature select rules use `:where` or order; (c) change `.account :global(button)` to a class on the sign-out button. Leave the rest, it is a deliberate design (documented in the file header).
Test: Playwright screenshot or computed-style check for pagination link and select on one admin list.
Verify: pagination and selects look unchanged on /dashboard/articles.
Complexity: Medium   Regression risk: Medium
Related: QUAL-001, QUAL-004
```

```text
QUAL-003 | Low | High | Confirmed
Title: Dead CSS: most of admin-list.module.css, and unused classes in other modules
Where: frontend/components/dashboard/admin-list/admin-list.module.css:26-101 (`.card`, `.row`, `.rows`, `.group`, `.meta`, `.badge` and its three states, `.row p`, `.card > h2`); frontend/styles/shell/shell.module.css (`.identity`, composed in dashboard-shell.module.css but see below)
Problem: the only importer of admin-list.module.css is features/taxonomy/components/admin-taxonomy/create-taxonomy-form.tsx:5, which uses only `list.toolbar` (line 79) and `list.inline` (line 121). rg finds no other import and no `composes ... from` pointing at it. The file header still says it is the shared look for "members, contributors, taxonomy" rows and badges, which is no longer true (members use admin-members.module.css, taxonomy uses taxonomy-list.module.css). The `.badge` block (68-85) is a third copy of the status palette (see QUAL-005). Other modules whose class names looked unused in a first grep are in fact referenced dynamically (`styles[status]`, `styles[key]`) or through another file, so they are not dead.
Path to failure: not a failure; dead code misleads contributors into thinking a shared card or badge exists.
Checked and not mitigated by: grep of `admin-list` across src/ (one importer); `styles.<name>` and `list.<name>` usage; composes.
Impact: about 75 dead lines, misleading "shared" label.
Fix: delete everything except `.toolbar`, `.toolbar label`, `.toolbar label.inline` and the mobile toolbar rule, or move those into taxonomy's own module and delete the file; correct the header.
Test: none needed (typecheck and CSS Module import resolve it); run `pnpm build`.
Verify: taxonomy create form unchanged.
Complexity: Small   Regression risk: Low
Related: QUAL-005
```

```text
QUAL-004 | Medium | High | Confirmed
Title: Two button systems: the Button component, the global class-less button rule, and a third copy in ConfirmDialog
Where: frontend/components/ui/button/button.module.css:1-40; frontend/components/dashboard/dashboard-shell/dashboard-shell.module.css:166-215 (`button:not([class])`, `[type=submit]`, `[data-variant=danger]`); frontend/components/ui/confirm-dialog/confirm-dialog.module.css:46-72 (`.cancel`, `.confirm`); frontend/components/ui/link-button/link-button.tsx
Problem: three implementations of the same pill button: filled-brand-by-default `.button` (secondary and danger via data-variant), outlined-by-default class-less buttons that turn primary only when `type=submit`, and a bespoke dialog pair with its own `border-radius: 999px; min-height: 2.75rem`, a hard-coded `#fff` and fallback hex values. The defaults are opposite: a Button without `variant` is filled, a bare `<button>` is outlined. Button and the global rule share the `data-variant="danger"` attribute name, so the same attribute means different things on the two. `grep` shows 62 `2.75rem` and 11 `border-radius: 999px` blocks with `min-height`, so touch size is repeated rather than tokenised (the dashboard token `--dash-control` exists but ConfirmDialog does not use it). LinkButton is used in only 2 files, while 11 modules draw link-as-button pills themselves (for example article-row-actions, admin-articles).
Path to failure: a new feature picks whichever it finds; design changes (radius, hover colour, disabled opacity) must be made in three or more places and drift (the global rule hover uses literal `#173b87` at dashboard-shell.module.css:233 although `--color-brand-dark` is defined as that value at line 15).
Checked and not mitigated by: docs/design-system.md lists no button spec; no test.
Impact: inconsistent controls and drift risk.
Fix: smallest: have ConfirmDialog render `Button` (variant secondary / danger) instead of its own classes, and replace the literal `#173b87` with `var(--color-brand-dark)`. Defer unifying the global class-less rule (QUAL-002) and document Button as the preferred component in docs/design-system.md.
Test: use-confirm.test.tsx already clicks by role and name; extend it with an assertion that the danger confirm button has `data-variant="danger"`.
Verify: delete dialog looks like other danger buttons; use-confirm test passes.
Complexity: Small (dialog only) / Medium (all)   Regression risk: Low / Medium
Related: QUAL-002, QUAL-006
```

```text
QUAL-005 | Medium | High | Confirmed
Title: One status-colour palette copy-pasted into five modules with raw hex
Where: frontend/features/articles/components/status-badge/status-badge.module.css:9-26; frontend/components/dashboard/admin-list/admin-list.module.css:68-85; frontend/features/articles/components/admin-audit/admin-audit.module.css:93-113; frontend/features/taxonomy/components/admin-taxonomy/taxonomy-list.module.css:58-70; frontend/features/media/components/media-cleanup/media-cleanup.module.css:9-20
Problem: the same pill shape (`border-radius: 999px; font-size: 0.8125rem; font-weight: 700; padding` about `0.375rem 0.625rem`) and the same colour pairs (`#fff4e0/#8a4b00`, `#e8f5ec/#1e6b3a`, `#eceef2/#4a515c`) each appear in 5 files; `#b3261e` appears in 11 files and `#e3e6ee` in 35 files across 18 modules. The file comment says "All pairs exceed 5.8:1" but it is stated in two places and not enforced. Padding differs slightly between copies (0.25rem vs 0.375rem vertical), so the pills are already not identical. docs/design-system.md says "Use semantic color roles rather than raw colors inside components"; the roles (`--dash-danger`, `--dash-line`, `--dash-accent`) exist but only on `.surface`, so features repeat fallbacks like `var(--dash-line, #e3e6ee)` (63 occurrences of `var(--dash-x, #hex)`).
Path to failure: changing a status colour or fixing contrast needs five edits; the audit chip already uses a different red-pair (`#fdecea`) from the danger token (`#fdf1f0`).
Checked and not mitigated by: no shared pill class; only two tokens exist at `:root`.
Impact: drift, contrast regressions go unnoticed.
Fix: add `--status-warn-bg/fg`, `--status-ok-bg/fg`, `--status-neutral-bg/fg`, `--status-info-bg/fg` tokens to `.surface` (and the matching fallbacks in globals.css), and a shared `.pill` class (composes) for shape. Change only StatusBadge and AdminAudit chip first, the two used on live screens.
Test: StatusBadge unit test asserting each status renders its label (already label-carrying); colour check stays manual.
Verify: article list and audit list pills unchanged visually.
Complexity: Medium   Regression risk: Low
Related: QUAL-003, QUAL-007
```

```text
QUAL-006 | Low | High | Confirmed
Title: Test double lives in the production source tree and is aliased by `vi.mock` in five tests
Where: frontend/components/ui/confirm-dialog/use-confirm.window.ts:1-30; used by site-information-form.test.tsx:4, article-deletion.test.tsx:4, article-media.test.tsx:5, draft-body-image-control.test.tsx:7, draft-conflict-recovery.test.tsx:5
Problem: `use-confirm.window.ts` is a test fake (reads `window.confirm.mock`, returns "Please revise.") but sits beside the component under a non-test name, so it is eligible for the app bundle, lint rules for tests do not cover it, and it hides that the real dialog is tested in only one case (use-confirm.test.tsx:30, a single `it` covering yes, no, Escape, backdrop and focus return).
Path to failure: a dev imports it by accident, or the fake drifts from the real `ask`/`confirm` contract (for example, `noteMax` is ignored and the ask result ignores note validation).
Checked and not mitigated by: no importer outside tests (rg); fine today.
Impact: small; test-quality and tree hygiene.
Fix: rename to `use-confirm.test-double.ts` or move to a `testing/` folder excluded from the build, or use `vi.mock` with an inline factory.
Test: none.
Verify: the five tests pass.
Complexity: Small   Regression risk: Low
Related: QUAL-009
```

```text
QUAL-007 | Low | High | Confirmed
Title: Inconsistent breakpoints and a JavaScript copy of one of them
Where: all modules (about 45 `@media` width queries); frontend/components/site/reader-navigation/reader-navigation.tsx:23,75,103 (`matchMedia("(min-width: 45rem)")`); reader-navigation.module.css:43,69,234,316 (`max-width: 44.999rem`); dashboard-shell.module.css (`42rem`, `48rem`)
Problem: breakpoints used: 30, 38, 40, 42, 44.999, 45, 48, 56, 64, 70, 75rem. 45rem is repeated as min-width in 6+ places and as `44.999rem` max-width in 5 places; it is also hard-coded three times in the navigation component's `matchMedia`, which must match the CSS or the menu state and layout disagree. The dashboard switches to one column at 42rem while the reader switches at 45rem and some dashboard features at 38 or 40rem. Reduced-motion is handled in 12 separate blocks, and reader-navigation.module.css:325-330 uses `!important` on `.bar *` instead of the tokenised pattern.
Path to failure: changing the nav breakpoint in CSS only breaks `matchMedia` logic (menu left open or closed at the wrong width).
Checked and not mitigated by: CSS custom properties cannot be used in media queries; no shared constant.
Impact: layout inconsistencies between adjacent features; fragile coupling.
Fix: smallest: export one `NAV_BREAKPOINT = "(min-width: 45rem)"` constant in reader-navigation.tsx and add a comment in the CSS pointing at it; pick a short list of breakpoints (for example 38, 45, 56, 75rem) in docs/design-system.md and migrate opportunistically. Replace the `!important` in the motion rule with `animation: none; transition: none;` on `.bar, .bar *` only if specificity allows, otherwise keep and comment.
Test: reader-navigation.test.tsx already mocks matchMedia; add a test that uses the exported constant.
Verify: nav behaviour at 44.9rem and 45rem in the existing test.
Complexity: Small / Large (full migration)   Regression risk: Low / Medium
Related: QUAL-002
```

```text
QUAL-008 | Low | Medium | Probable
Title: Shared site components depend on feature code (inverted import direction)
Where: frontend/components/site/public-shell/public-shell.tsx:3 (features/reader route-transition); frontend/components/site/site-footer/site-footer.tsx:9 (features/reader story-image); frontend/components/site/reader-navigation/reader-navigation.tsx:7 (features/reader search-form)
Problem: `components/**` is the shared layer, yet three components import from `features/reader`, while `features/reader` also imports `components` (home-section, public-article-body). That is a two-way dependency between layers; docs/component-hierarchy.md should say whether `components/site` is part of the reader feature. No import of backend or app code was found in components (clean), and shared does not import frontend.
Path to failure: a circular import chain forms if reader files start importing the shell; tree-shaking and review ownership blur.
Checked and not mitigated by: no lint boundary rule (eslint `no-restricted-imports`) in this layer. I did not read eslint config; Needs a quick check.
Impact: low today; structure debt.
Fix: either move `components/site/**` under `features/reader` (large rename) or add a one-line note in docs/component-hierarchy.md plus an eslint restricted-imports rule so `components` may import only `features/reader` leaf components. Prefer the doc and lint option.
Test: lint run.
Verify: `pnpm lint`.
Complexity: Small   Regression risk: Low
Related: none
```

```text
QUAL-009 | Medium | High | Confirmed
Title: Shared UI components with no tests: Button, LinkButton, GuardedDashboardLink, SiteFooter, SkipLink, SiteIcons
Where: frontend/components/ui/button/button.tsx; frontend/components/ui/link-button/link-button.tsx; frontend/components/dashboard/guarded-dashboard-link/guarded-dashboard-link.tsx:1-27; frontend/components/site/site-footer/site-footer.tsx; frontend/components/site/skip-link/skip-link.tsx
Problem: no test file exists beside any of them. GuardedDashboardLink contains real logic: it skips the unsaved-changes check for `#` hashes and calls `event.preventDefault()` when `leave()` returns false; a regression silently loses drafts or traps navigation. Button defaults `type="button"` (a forms safety property) and passes `data-variant`; the default after `{...props}` means a caller can override `data-variant` and `className`. SiteFooter renders configured social links and the legal text.
Path to failure: a refactor of the guard or Button default type is caught only in end-to-end runs, which are red (see DEFERRED.md C-27).
Checked and not mitigated by: draft-navigation-guard.test.tsx covers the hook and dashboard-nav.test.tsx covers nav, but not this component; browser suite is stale.
Impact: untested draft-loss guard.
Fix: add `guarded-dashboard-link.test.tsx` (4 cases) and `button.test.tsx` (default type is button; submit override; variant sets data-variant; className merge).
Test: `GuardedDashboardLink does not navigate when leave() is false`, `does not call leave for hash links`, `Button defaults type=button`, `Button merges className`.
Verify: `pnpm test` for the two files.
Complexity: Small   Regression risk: Low
Related: QUAL-006
```

```text
QUAL-010 | Low | Medium | Probable
Title: DeskLink trusts an unvalidated JSON shape and swallows all errors in a shared component
Where: frontend/components/site/desk-link/desk-link.tsx:19-35
Problem: `fetch("/api/session/desk")` then `if (typeof body?.desk?.displayName === "string") setDesk(body.desk)` casts the body to `Desk`; `role` is normalised afterwards, but `displayName` has no length cap and `.catch(() => {})` hides failures. It is an inline fetch in a shared component rather than a typed client helper, and the response contract is not shared with the route handler (`src/app/api/session/desk`).
Path to failure: a changed route payload shows a wrong initial or an empty avatar with no signal; display name is used in `aria-label` and `title`.
Checked and not mitigated by: the route is first-party and the output is rendered as React text, so there is no injection risk; desk-link.test.tsx covers three cases.
Impact: low; resilience and contract drift.
Fix: import the response type from `src/shared` (or the route) and validate with the existing schema pattern; log nothing, but keep behaviour. Optional.
Test: desk-link.test.tsx: a payload with a non-string role renders as author.
Verify: unit test.
Complexity: Small   Regression risk: Low
Related: none
```

```text
QUAL-011 | Low | Medium | Probable
Title: ConfirmDialog is a hand-rolled modal that duplicates native dialog behaviour
Where: frontend/components/ui/confirm-dialog/use-confirm.tsx:63-129; confirm-dialog.module.css
Problem: `role="alertdialog" aria-modal="true"` with a backdrop and a keydown Escape handler, but no focus trap or inert background (already deferred as C-31). Cancel is focused on open, the note textarea uses `autoFocus`. z-index is a literal `100` (also used by SkipLink), and the backdrop colour and shadow are raw `rgb(...)`. Escape is attached on `document`, so a second Escape handler elsewhere (for example the nav menu) also fires.
Path to failure: Tab leaves the dialog into the page behind it.
Checked and not mitigated by: DEFERRED.md C-31 records the focus-trap gap; this entry adds only the structure/duplication note and the shared z-index literal.
Impact: accessibility and maintainability; not a new defect.
Fix: do the C-31 change by switching to `<dialog>` with `showModal()`, which also deletes the backdrop click and Escape code. Introduce `--z-skip`/`--z-modal` tokens in globals.css.
Test: use-confirm.test.tsx: Tab from the confirm button stays inside the dialog.
Verify: the test, plus a manual check.
Complexity: Medium   Regression risk: Medium
Related: QUAL-004, DEFERRED C-31
```

```text
QUAL-012 | Informational | Medium | Probable
Title: Spacing, radius and shadow scales are only partly tokenised, and no dark-mode or contrast tokens exist
Where: app/globals.css:1-20 (tokens: 5 colours, 6 spacing steps, 2 widths); all modules (radii `8px`, `10px`, `12px`, `14px`, `999px` literal 38 times; 20 `box-shadow` declarations; sizes `2.5rem`, `2.75rem`, `3rem` hard-coded 115 times)
Problem: `--space-*` is used widely, but radius, shadow, control height (outside the dashboard) and z-index are not tokens; `--color-focus` is redefined per surface; dashboard colours live in a class (`.surface`) rather than `:root`, so components used outside it need hex fallbacks. No `prefers-color-scheme` rules exist (consistent with design-system.md, which does not call for dark mode).
Path to failure: none now; this is where drift (QUAL-004, QUAL-005) comes from.
Checked and not mitigated by: design-system.md says tokens "will be documented from approved assets", so this is a known open item.
Impact: informational.
Fix: add `--radius-sm/md/lg/pill`, `--shadow-popover` and `--z-*` to `:root` and use them for new code only; move the `--dash-*` set to `:root` so fallbacks can go.
Test: none.
Verify: n/a.
Complexity: Medium   Regression risk: Low
Related: QUAL-005
```

## Handoffs

- design-system / accessibility lane: ConfirmDialog has no focus trap (DEFERRED C-31, not repeated); verify the body-link underline contrast of QUAL-001 with a screen reader and in forced-colours mode.
- Frontend UX lane: `.main nav[aria-label$=" pages"]` couples pagination styling to an aria-label string; changing label copy during localisation breaks styling (QUAL-002).

## Decision challenges

None.

## Examined with no findings

- frontend/components/site/social-links, site-header, skip-link CSS, desk-link CSS: skimmed, consistent with tokens.
- frontend/components/article-body/article-body.tsx: image validation reads sound (UUID path check, dimension bounds); only the link style is a finding (QUAL-001).
- Import boundaries: no `components/**` import of `@/backend` or `@/app`; `shared` does not import `frontend`. Only the reader-feature inversion in QUAL-008.
- `!important`: 2 files only (reader-navigation reduced motion, draft-editor ProseMirror separator hack, both justified and commented).

## Not examined

- Colour contrast calculations (only the files' own claims were read); dark mode (none present); `reader` and `homepage` feature CSS beyond the grep counts; eslint configuration for restricted imports; the `scripts/` and e2e directories.

## Top five by priority

1. QUAL-001 (body links lose their underline in the dashboard)
2. QUAL-009 (untested draft-leave guard and Button)
3. QUAL-005 (one status palette copied into five modules)
4. QUAL-004 (three button implementations; make ConfirmDialog use Button)
5. QUAL-003 (delete dead admin-list CSS)
