# Overview: combined review run (areas 3, 5, 11, 10, 4)

Code root: /private/tmp/the-gavel-uiux (branch feat/publication-date, eb2f6ff). Read-only. Already reviewed and fixed or deferred, do not repeat: media pipeline (docs/code-reviews/REVIEW-REPORT.md), area 1 authentication and access (AREA-1-AUTH-REPORT.md), area 2 staff and roles (AREA-2-STAFF-REPORT.md), and everything in docs/code-reviews/DEFERRED.md (read it first).

Checks run on this commit: typecheck, lint, format, 1,189 unit tests pass; pgTAP passes on a cleared database except 027/056/057/058 (pre-existing, leftover data); concurrency suite 22 files pass. CI on the stack is red for two known reasons (dependency advisory on picomatch; about 13 stale browser specs), see DEFERRED.md.

## Area 3: article lifecycle and drafts
src/backend/articles/** (draft-actions, draft-queries, article-lifecycle, article-deletion, admin queries, review queue), src/shared/articles/** (draft contract, lifecycle, permissions, publication-date), src/app/(dashboard)/dashboard/articles/**, and SQL: migrations 20261021010000 content_articles, 20261022* (create and save draft), 20261102* generated writes, 20261104* published edit and lifecycle, 20261105 restore, 20261107* deletion and media cleanup, 20261119020000 editor role and review, 20261120* media hardening, 20261121010000 publication date. Key functions: create_article_draft, save_article_draft, save_published_article, private.transition_article (submit, return, publish, archive, restore), delete_archived_article, private.article_authority, check_draft_input, request receipts and limits.

## Area 5: public reader and search
src/backend/public-articles, public-homepage, public-site, public-media, reader, src/app/(public)/**, src/app/api/public/**, src/frontend/features/reader, and SQL: 20261109* public article list and homepage, 20261110* search, 20261111 sitemap, 20261113 suggestions. Focus on what anonymous callers can reach.

## Area 11: CI, deployment and dependencies
.github/workflows/ci.yml, package.json, pnpm-lock.yaml, pnpm-workspace.yaml, next.config.ts, vercel.json, scripts/, src/backend/infrastructure/env/**, docs/deployment.md, docs/runbooks, ADR 0004 and 0005 (audit exceptions), docs/testing.md, playwright.config.ts, e2e/ (stale specs), supabase/config.toml.

## Area 10: database layer overall
All of supabase/migrations (about 130), supabase/tests, seed. A catalog snapshot of the live local schema (tables with RLS flags, policies, table grants, function security and search_path, function grants) is in docs/code-reviews/raw/area10-catalog.md in the reviewer's context: read it instead of guessing.

## Area 4: article editor UI
src/frontend/features/articles/**, src/frontend/features/contributors/**, src/frontend/components/article-body/**, src/frontend/components/ui/**, the editor pages under src/app/(dashboard)/dashboard/articles/**. Includes the Tiptap editor, save bar, lifecycle controls, review banner, contributors, media controls and the new publication date field.
