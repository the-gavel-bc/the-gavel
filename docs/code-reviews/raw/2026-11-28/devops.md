# Raw report: devops-reviewer (2026-11-28, working tree on a05d5f2)

Condensed copy of the reviewer's final message. Ran `pnpm audit --prod` and `--audit-level=high`: clean (Node 22).

- OPS-001 High (claimed), process gap: production deploys on merge to main with no gate on CI or hosted migrations; two 20261128 migrations unapplied. Claims the correction action calls an RPC that exists only in the unapplied migration. (Orchestrator note: `set_article_correction` already exists since 20261124020000; the new migration only redefines it to add the history insert, so the deploy-before-migrate effect is a missing history row, not a missing RPC. Verifier to confirm.)
- OPS-002 Medium, confirmed: article-correction-actions.ts:77 returns "unavailable" on RPC error with no log.
- OPS-003 Medium: no Vercel function region pinned while Supabase is us-west-2 (dashboard value unknown).
- OPS-004 Medium, confirmed: .github/dependabot.yml is untracked, so Dependabot is not active until committed.
- OPS-005 Low, confirmed: docs/decisions/README.md:16 lists ADR 0005 as Accepted; the ADR says retired 2026-10-23; ADR 0004 status misleading.
- OPS-006 Low: `/api/health` queries the database on every unauthenticated request (same as SEC-003).
- OPS-007 Low: docs/deployment.md is a per-task changelog; no single hosted-migration state table or release checklist.

Handoffs: search parity scripts not in CI (C-26); DEFERRED.md publication-date row says the browser suite is "red and deferred" (stale, suite passed 2026-11-27).
Not examined: Vercel and Supabase dashboards, hosted migration state, production build, live health probe, restore/rollback rehearsals.
