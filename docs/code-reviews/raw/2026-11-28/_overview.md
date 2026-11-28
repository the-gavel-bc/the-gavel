# Shared overview for the 2026-11-28 full review

Read this instead of rediscovering. Reviewers are read-only and write nothing; return the report as the final message (max 20 findings, follow docs/code-reviews/REPORT-FORMAT.md).

## State
- Branch `main` at a05d5f2. The working tree holds ~92 modified and 19 new files: the uncommitted implementation of the previous review (2026-11-27). Review the working tree, not only HEAD. Two new migrations (`20261128010000_stored_body_edge_space.sql`, `20261128020000_article_correction_history.sql`) are not applied to hosted Supabase.
- Stack: Next.js 16, React 19, Supabase (RLS, security-definer RPCs, pgTAP), Tiptap, nonce CSP, Playwright, Vitest, Vercel. Node 22 (`export PATH=$HOME/.nvm/versions/node/v22.20.0/bin:$PATH`; the shell default is Node 20 and breaks pnpm).
- Size (lines): src/app 6.0k, src/backend 12.7k, src/frontend 28.3k, src/shared 5.1k, supabase 27.0k (166 migrations, 106 pgTAP files), e2e 6.5k, scripts 3.4k.
- Entry points: 12 route handlers (src/app/**/route.ts: auth callback, article media, health, 3 internal cleanup crons, public article media, profile photo, search suggestions, about image, session desk, sitemap); 24 server-action files; 52 client components.

## Checks run today (Node 22, working tree)
- `pnpm typecheck`: pass. `pnpm lint`: pass. `pnpm format:check`: pass. `pnpm test` (Vitest): pass.
- Not run here: pgTAP, Playwright (both passed on a fresh local stack yesterday, see FINAL-IMPLEMENTATION-REPORT-2026-11-27.md).

## Already known and decided (do not re-report as new)
- docs/code-reviews/DEFERRED.md lists deliberately deferred items; REVIEW-REPORT-2026-11-27.md and FINAL-IMPLEMENTATION-REPORT-2026-11-27.md list yesterday's 39 findings and what was done or not done. Read FINAL first. A finding that repeats an item under "Not done" is only worth reporting if the evidence changed.
- Decisions: docs/decisions/ (0001 to 0016). Profile photos and About image now use a 5-minute public cache (decision recorded in the final report).
- Dashboard-only facts (backups, Vercel scopes, auth settings) are `[TODO]` in docs/deployment.md; not findable from code.

## Focus for this run
- The changes made since a05d5f2 are new, unreviewed code: check them first (`git diff --stat`, `git status`), then the whole repository.
- Anything yesterday's fixes may have broken or left inconsistent (docs vs code, SQL vs TypeScript parity, tests that no longer assert what they say).
