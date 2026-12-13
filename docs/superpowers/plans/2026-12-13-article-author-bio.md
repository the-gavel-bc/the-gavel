# Article author biography

Status: requested by the owner on 2026-12-13 ("include the author's photo and bio rather than the publisher's at the bottom of an article"). Built on `feat/article-author-bio`.

## Problem

The "About …" box at the end of an article uses `article.owner`, the staff account that created the article. The byline uses the credited writers, and uses the owner only when no writer is credited. When someone else enters a writer's article, the box describes that staff member instead of the writer. Share metadata (`article:author`) has the same problem: it lists the owner as well as the writers.

On 2026-12-13, none of the 71 live articles showed the box, because no owner had a biography. The bug would appear as soon as an owner added one.

## Behavior

1. The end of an article describes the people in the byline: the credited writers in byline order, or the owner when no writer is credited. Nobody else appears there.
2. Each person who has a public author page and a biography gets a box with their photo (when they have one), name, biography and a "More from …" link. People without a page or a biography get no box. Nothing is shown in its place.
3. The box uses the name on the author page. The byline keeps the published name ([author pages plan](2026-11-30-invited-author-pages.md), rule 4).
4. Draft previews follow the same rule.
5. `article:author` lists the byline people who have a public author page, and nobody else.
6. If the profile lookup fails, the article still loads, without the boxes.

**Not included:** biographies for editors or creative contributors, or changes to the database, author pages or bylines.

## Design

- One shared `bylinePeople(article)` helper used by the header, the end-of-article boxes and the metadata, so the rules cannot drift apart.
- A server function reads the byline people's public profiles in one query through the anonymous, active-only profile access that author pages already use. Only slugs that the article already links are read, so hidden pages and pages that are not public are never shown. It returns at most 32 people, in byline order, without duplicates.
- There is no migration and no new permission.

## Acceptance criteria

- A writer's article entered by another staff member shows the writer's box, not the staff member's.
- An article with two writers who have biographies shows both boxes, in byline order. A writer without a page or biography shows none.
- An article with no credited writer shows the owner's box, as before.
- `article:author` never includes an owner who is not in the byline.
- A failed profile read leaves the article readable.

## Verification

Unit tests for the helper, the lookup, the boxes and the metadata, plus types, lint and format. Run the article and author page browser tests once before the PR.

## Verification record (2026-12-13)

- Types, lint, format, and all 1,675 unit tests passed.
- The full browser suite on the disposable local stack had 253 passed and 4 skipped, including a new test in `e2e/public-authors` on desktop and mobile. The new test checks three cases: the owner has a biography but is not credited, the credited writer has a page, and the owner is the byline when no writer is credited. It has not been run against the old code.
- Not checked: a screen reader, or the live site (not deployed).
