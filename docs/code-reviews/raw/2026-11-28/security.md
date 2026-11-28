# Raw report: security-reviewer (2026-11-28, working tree on a05d5f2)

Condensed copy of the reviewer's final message. No Critical or High. Did not run pgTAP, Playwright or pnpm audit.

- SEC-001 Low, confirmed: profile photo (`src/app/api/public/profiles/[slug]/photo/route.ts:19-48`) and About image routes ignore the query string, so every `?x=n` is a separate CDN entry and hits the RPC (up to 512 KB hex). Article media route was fixed with parsePublicImageQuery; siblings were not. Related DEFERRED C-14/C-12. Fix: 404 unless the query is empty.
- SEC-002 Low, confirmed: resize gate (`createImageProcessingGate(2)`, article media route:11-12,33-44) is per process; a few slow requests can starve resizing on an instance. Fix is platform rate limit (C-12).
- SEC-003 Low, confirmed: `/api/health` runs `count: exact` on sections on every request (force-dynamic, no-store). Fix: drop exact count or `s-maxage=10`.
- SEC-004 Informational, confirmed: correction history `article_id ... on delete cascade` erases the "accountability" rows on hard delete; `request_id` unique globally, not per actor (migration 20261128020000:10-20,80-82), so a collision becomes generic `unavailable`. Migration unapplied: can be amended first.
- SEC-005 Informational, probable, needs runtime check: proxy matcher skips prefetch requests (src/proxy.ts:35-50), so they get no CSP or nonce; confirm they return no executable HTML.

Handoffs: docs should say profile photo and About routes accept arbitrary queries (if SEC-001 left); `hd=bc.edu` is only a hint, server check in access.ts:30-41 and SQL.
Examined, no findings: auth callback and next handling, proxy/CSP/headers, cron auth, article media route, image intake, rich text rendering (no dangerouslySetInnerHTML), `.or()` filters, security-definer search_path (115 files), secrets, CI scanning.
Not examined: most of 166 migrations, RPC bodies, all 24 action files, public RPC bodies, cleanup code, demo-import script, hosted dashboard settings.
