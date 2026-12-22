# About page contact and layout

The About page places a large optional photo above the mission and has a separate two-link contact list. Reuse the homepage’s Stay Connected buttons so readers find the same configured social destinations, and keep the newsroom email in that group.

## Design

Use the reader's paper (`#ffffff`), ink (`#14161c`), muted text (`#5d6470`), link blue (`#1e4aa8`), soft blue (`#eef2fc`), and line color (`#e3e6ee`). Retain the homepage’s existing platform colors, icons, and labels. Use the reader display serif for headings, the reader body serif for the mission, and the existing sans serif for the buttons.

Pair the mission with a newsroom photo and contact panel, aligned to the same top edge. Stack the photo and contact panel after the mission on narrow screens. Use a single readable column when neither is configured.

```text
Desktop                           Mobile
About The Gavel                   About The Gavel
Our mission     [Photo]           Our mission
Mission copy    Stay Connected    Mission copy
                [Contact links]   [Photo]
How to Submit   Home              Stay Connected
                                  [Contact links]
                                  How to Submit   Home
```

The initial idea was to put the homepage’s full-width band below the mission. The compact panel next to the mission connects the actions to the newsroom and leaves room for the actual photo without letting it dominate the first screen.

The first screenshot review showed that the photo pushed the desktop navigation away from the mission. The final layout puts those links directly below the mission on desktop and after the contact panel on mobile. The panel gives email its own row and uses narrower horizontal button padding on phones so the social buttons can sit in pairs where space permits.

## Build and verify

- Reuse the homepage social component with an inset About presentation and the configured email. Show only available links, with a native encoded mail link, readable button names, visible focus, and wrapping at narrow widths.
- Keep the optional photo and its alt text, the existing mission copy and recovery states, and the links to submission and Home. Keep About layout styles scoped so the homepage and letters form retain their current presentation.
- Check component coverage for configured, partial, and unset contact data. Run formatting, lint, types, and focused tests. Review desktop and mobile rendering with the photo and configured links.

## Verification

- The focused Vitest run passed 17 tests for the About route, site-information component, and shared social links.
- The three public-information Playwright tests passed with the desktop, mobile, and exclusive projects against disposable Supabase. They cover keyboard focus, 320px wrapping, desktop placement, safe links, and navigation without JavaScript.
- A temporary browser fixture uploaded a test image and configured all five contact links. Screenshots at 1440px and 375px confirmed the photo and contact placement and the two-column social layout on the phone.
- The review captures show the local preview with a sample image and Facebook unset. [Desktop](../../reviews/assets/about-contact-desktop.png) · [Mobile](../../reviews/assets/about-contact-mobile.png)
