# Overview: review of areas 6, 7, 8, 9 and 12

Code root: /private/tmp/the-gavel-uiux (branch docs/combined-review-areas-3-4-5-10-11 on top of feat/publication-date, 1491a5c). Read-only. Already reviewed, do not repeat: media pipeline, areas 1 to 5, 10, 11 (docs/code-reviews/REVIEW-REPORT.md, AREA-1-AUTH-REPORT.md, AREA-2-STAFF-REPORT.md, COMBINED-REVIEW-REPORT.md) and everything in docs/code-reviews/DEFERRED.md (read it first, including "Decided not to change"). The tags and profiles read-policy findings (C-10, C-11) are already recorded: reference them, do not re-report.

Checks on this commit: typecheck, lint, format, 1,189 unit tests pass; pgTAP passes on a cleared database except 027/056/057/058 (pre-existing); concurrency suite passes; the browser suite is stale and red (known).

## Area 6: homepage curation
src/backend/homepage/**, src/backend/public-homepage/**, src/frontend/features/homepage/**, src/app/(dashboard)/dashboard/admin/homepage/**, the public homepage components that render curated slots, and SQL: migrations 20261107020* (curation, operations, reader, scoped delete), 20261109090* (projection helpers, public homepage, slot resolution), 20261111020000 eligible slots; pgTAP homepage files; scripts/draft-concurrency/homepage-races. Pure arrangement rules in homepage-arrangement.ts; native drag and drop; story library with server action pagination; sticky save bar.

## Area 7: taxonomy and tags
src/backend/taxonomy/**, src/frontend/features/taxonomy/** (admin taxonomy page, taxonomy controls, create forms, tag controls, draft taxonomy fields in the editor), src/app/(dashboard)/dashboard/admin/taxonomy/**, public section, category and tag pages and navigation, and SQL: 20261021000000 content_taxonomy, 20261106030* admin reader, 20261116030000 create and tag rename/merge/delete, 20261117020000 delete, ensure_tag, 056/057/063 tests, scripts/draft-concurrency/taxonomy-races.

## Area 8: profiles and one-off credits
src/backend/profiles/**, src/backend/contributors/**, src/frontend/features/profiles/**, public author pages (src/app/(public)/authors/**) and credit rendering in article pages, own profile page and photo (profile photos already reviewed under media: only credits and privacy here), and SQL: profiles table and policies, 20261116020000 one-off credits, 20261116020100 remove contributor admin, own profile functions, search_contributors, create_guest_contributor, guards for published credits, pgTAP 027, 058, 064.

## Area 9: site information and the admin audit log
src/backend/site-information/**, src/frontend/features/site-information/**, src/app/(dashboard)/dashboard/admin/site/**, the public site information consumers (about page, footer, social links), the article activity (admin audit) backend and UI (src/backend/articles/admin-audit, src/frontend/features/articles/components/admin-audit), src/app/(dashboard)/dashboard/admin/audit/**, and SQL: 20261107030000 site information, 20261112010000 social links, 20261117040000 audit search, list_article_audit_events, audit_events table and constraint. (The membership audit was reviewed in area 2.)

## Area 12: design system and accessibility sweep
docs/design-system.md, src/app/globals.css, src/frontend/components/ui/**, src/frontend/components/dashboard/**, src/frontend/components/site/**, src/frontend/components/article-body/**, every *.module.css (tokens, spacing, colour contrast, focus styles, motion, dark mode if any), public pages and the dashboard shell. The article editor (area 4) is already reviewed: only cross-cutting consistency here.
