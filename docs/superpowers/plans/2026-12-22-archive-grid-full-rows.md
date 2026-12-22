# Fill the first archive grid

## Cause

Section and Letters archives use the newest story as a full-width lead on the first page. The existing query includes that story in its 12-item limit, leaving 11 grid cards. On a four-column screen the third row has three cards, and the first appended article fills the gap.

## Implementation

1. Request up to 13 stories on the first page of archives with a lead. The same query must supply both the visible stories and the cursor after the last one. Keep 12-card batches for cursor pages and archives without a lead.
2. Verify that the section opens with a lead and 12 cards when older articles exist. Check that the next story appears once, gets focus on append, and opens as the first result through the native cursor link. An exhausted archive can show a partial row.
3. Run formatting, lint, types, the public archive unit and component tests, and the desktop and mobile archive browser spec. Keep the existing duplicate-click guard, native failure fallback, and published-only scope. Reads write no state and retain the existing behavior when publication changes between requests.

The change can be rolled back by restoring the previous first-page limit. Existing cursor links use the same publication timestamp and article ID boundary under either limit.

## Verification

- Before the fix, the two first-page limit assertions failed for sections and Letters.
- After the fix, `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, and `pnpm test` passed. Vitest ran 1,681 tests.
- `pnpm test:e2e e2e/public-archives/public-archives.spec.ts` passed all six desktop and mobile tests against the disposable local Supabase CI database. The spec covers appending the first older story, focus, native cursor navigation without JavaScript, and exclusion of draft and archived articles.
