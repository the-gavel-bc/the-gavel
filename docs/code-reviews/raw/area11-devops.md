# Area 11 DevOps review (OPS-)

Code root /private/tmp/the-gavel-uiux (feat/publication-date, eb2f6ff). Audit commands run under Node 22.20.0 (the shell default Node 20 cannot run pnpm 11: `node:sqlite` missing).

## Dependency scan: current facts

- `pnpm audit --audit-level=high` now exits 0 and `pnpm audit --prod --audit-level=high` exits 0. The picomatch advisory (GHSA-fc5q-39xc-vjpf) in DEFERRED.md is NOT returned by the registry today; installed picomatch is 2.3.2 and 4.0.7, both dev-only (eslint-config-next, vite, vitest chains). Either it was withdrawn or the registry no longer lists it. The deferred row is stale.
- Three moderate advisories exist, all below the CI `high` threshold: next GHSA-mfr8-8qww-v76h and GHSA-vc7v-qv4w-wrv8 (production, `next@16.4.2`, vulnerable <=16.4.4, patched >=16.4.5; `pnpm outdated` shows 16.4.6), and minimatch GHSA-g3hv-75wg-m249 (dev only, 11 paths via eslint-config-next, typescript-estree, patched >=11.0.1).
- ADR 0004 is superseded; ADR 0005 is Retired (2026-10-23, braces advisory withdrawn). No active exception exists. The ADRs and `docs/testing.md:109` match CI (no ignore flag). Neither ADR covers picomatch.

## Findings

OPS-001 | Medium | High | Confirmed
Title: Production `next@16.4.2` has two open moderate advisories; patch 16.4.6 is available
Where: package.json (`next`, `eslint-config-next` pinned 16.4.2); CI step `pnpm audit --prod --audit-level=high` (.github/workflows/ci.yml, "Scan production dependencies")
Problem: `pnpm audit --prod` reports GHSA-mfr8-8qww-v76h and GHSA-vc7v-qv4w-wrv8 (info disclosure across root params through `unstable_cache` with `use cache`), vulnerable >=16.3.0 <=16.4.4.
Path to failure: Only reachable if the app uses `unstable_cache` or `use cache`. grep of src and next.config.ts finds neither, so exposure is probably nil today. The gate only blocks at high, so CI stays green and the advisory is silent.
Checked and not mitigated by: the `--audit-level=high` threshold (hides moderates by design).
Impact: Low present exposure; becomes real the moment caching is adopted (docs say public caching is a later phase). Also leaves production behind patch releases.
Fix: bump `next` and `eslint-config-next` to 16.4.6 (exact pins, same as now), regenerate the lockfile, run the full gates. Docs already mention testing stable 16.4.6 (docs/deployment.md), so the upgrade may have been planned.
Test: after upgrade `pnpm audit --prod` reports zero.
Verify: `pnpm audit --prod; pnpm build; pnpm test:e2e`.
Complexity: Small   Regression risk: Medium (framework minor, run browser suite)
Related: OPS-002

OPS-002 | Medium | High | Confirmed
Title: The dependency scan is the last step, so any earlier failure silently skips it
Where: .github/workflows/ci.yml (single job `foundation`, scans after `pnpm test:e2e`)
Problem: One serial job; GitHub skips later steps after a failure unless `if: always()`. The stale browser suite (OPS-003) fails the job before "Scan production dependencies" and "Scan all dependencies" run, so on red CI nobody sees audit results. A real production advisory could hide behind the known red e2e failure.
Path to failure: any PR today: e2e fails, audit steps show "skipped".
Checked and not mitigated by: only "Stop local services" has `if: always()`.
Impact: the security gate gives no signal exactly when CI is already red.
Fix: move the two audit steps (or a separate `audit` job with no Supabase or Docker needs) before the long database and e2e steps, right after install. A separate job runs in parallel and costs about 1 minute. Also solves the "scan fails and blocks everything" ordering complaint.
Test: n/a (workflow). 
Verify: push a PR with e2e deliberately failing; the audit job still reports.
Complexity: Small   Regression risk: Low
Related: OPS-003

OPS-003 | High | High | Confirmed
Title: Browser suite red on the stack tip, and CI merges are gated on a suite that cannot pass
Where: e2e/** (13 stale specs per DEFERRED.md row 42); .github/workflows/ci.yml:80 `pnpm test:e2e`; playwright.config.ts (`retries: 2` in CI, `workers: 2`, `webServer: pnpm build && pnpm start`)
Problem: The suite is the only automated check of the real browser flows (create, edit, lifecycle, media, admin) and is red. With retries 2 plus two projects each failing spec runs 6 times, lengthening red runs. Nobody can distinguish a new regression from the 13 known failures.
Path to failure: any PR; failures are normalised, so a real regression in the dashboard will be dismissed as "the known red".
Checked and not mitigated by: unit and pgTAP tests cover logic but not UI wiring (DEFERRED rows 7, 22 already admit this).
Impact: no browser-level regression protection for the editorial workflow; also no e2e for the new publication date, editor role or media locking.
Fix: repair the specs (needs the isolated local Supabase) or, as an interim step, tag the 13 stale specs `test.fixme` with a tracking list so the suite is green and any new failure is a real signal. Do not leave it red. Add an editor user to e2e fixtures. Consider `retries: 1`.
Test: n/a.
Verify: `pnpm test:e2e` green on CI.
Complexity: Large   Regression risk: Low
Related: OPS-002

OPS-004 | Medium | High | Confirmed
Title: No health or readiness endpoint; cron failures are only logged with console.error
Where: src/app (no health route); src/backend/media/retired-media-cleanup/retired-media-cleanup.ts:203 (`console.error`); docs/deployment.md "Monitoring"
Problem: There is no error-reporting service, structured logger or uptime probe in code (grep for Sentry, logger, healthz finds nothing). The deployment doc lists monitoring as a launch prerequisite, but it is not configured or specified. Cron routes return 503 on failure, which Vercel shows as a failed invocation but does not alert on by default.
Path to failure: the daily cleanup fails for days; deletion becomes unavailable (docs say "without a healthy check within 48 hours") and nobody is notified.
Checked and not mitigated by: `error.tsx` boundaries exist for pages, which show a UI only.
Impact: silent outages for the cleanup and for the whole site (no uptime probe).
Fix: add an external uptime check on `/` plus a Vercel log drain or Vercel alerting for the two cron paths; optionally a minimal `/api/health` that runs one cheap Supabase query. Document the chosen monitoring in deployment.md and mark it a launch gate with an owner.
Test: unit test the health route returns 200 and 503 with a stubbed client.
Verify: stop Supabase locally, hit the route, confirm 503.
Complexity: Medium   Regression risk: Low

OPS-005 | Medium | High | Confirmed
Title: Production secrets and cron paths are not validated at startup
Where: src/backend/infrastructure/env/server/server.ts (schema has three keys only); src/backend/infrastructure/supabase/media-admin/media-admin.ts:7; src/backend/media/cron-auth/cron-auth.ts:11-13; src/instrumentation.ts
Problem: `register()` validates only the three public values. `SUPABASE_SERVICE_ROLE_KEY` is checked lazily on first media use and `CRON_SECRET` (>=32 chars) only when a cron fires. A production deploy missing either builds and serves normally. Cron then returns 401 forever (a missing secret produces `expected = ""` so every call is refused with the same 401 as a wrong token), and uploads fail on first use.
Path to failure: operator forgets `CRON_SECRET` in Vercel production; the daily cleanup never runs, which also blocks deletions after 48 hours.
Checked and not mitigated by: docs/deployment.md tells operators to set them but nothing enforces it.
Impact: silent, delayed failure of cleanup and uploads in production only.
Fix: in `getServerEnv`/`register`, when `process.env.VERCEL_ENV === "production"` also require `SUPABASE_SERVICE_ROLE_KEY` and `CRON_SECRET` (min 32) so the first request fails loudly, and have cron-auth return 500 (not 401) when the secret is unset or short.
Test: server.test.ts: production env without CRON_SECRET throws naming the variable only (no values).
Verify: unit test plus a preview deployment with the variable removed.
Complexity: Small   Regression risk: Medium (a mis-set production env now fails to boot, which is the intent)

OPS-006 | Low | High | Confirmed
Title: Cron auth is correct but its documentation and schedule are incomplete; only one cron is described
Where: vercel.json (two crons); docs/deployment.md "Ownership" (mentions only `/api/internal/media-cleanup`); src/backend/media/cron-auth/cron-auth.ts
Problem: `/api/internal/unused-upload-cleanup` (04:30) is scheduled but absent from the deployment docs, monitoring list and runbook index. Auth itself is sound: production-only, Bearer secret, `timingSafeEqual`, no-store, 404 elsewhere, `X-Robots-Tag` noindex. Both routes use GET (Vercel cron uses GET), so any prefetcher cannot trigger them without the secret.
Path to failure: operators monitor one job and miss the second.
Fix: add the second path to deployment.md and the alert checklist. Optionally pin `regions` in vercel.json to the Supabase region to cut round trips.
Test: n/a   Verify: doc review.
Complexity: Small   Regression risk: Low

OPS-007 | Medium | Medium | Needs runtime check
Title: Migrations have no automated deployment path or order guarantee against the app release
Where: docs/deployment.md (per-task "apply X through Y as one release unit" prose); .github/workflows/ci.yml (no deploy or `supabase db push` step)
Problem: Release instructions are a long, task-by-task narrative of manual migration ordering with pause-writes advice. There is no CI job for hosted migration, no check that the app's expected migration level matches the database, and the doc admits no hosted release exists yet. Nothing prevents deploying app code before its migrations, which is the unsafe order for this repo (RPC signatures change).
Path to failure: Vercel auto-deploys main while the operator forgets `supabase db push`; the new app calls missing RPCs.
Checked and not mitigated by: the "additive migrations" convention (docs) and CI clean-reset test, neither of which tests the hosted order.
Impact: broken releases, possibly after partial migration chains.
Fix: write one short runbook "Release: migrate then deploy" (back up, `supabase db push` for the staging project, smoke, then production, then promote the Vercel deployment) and consolidate the per-task sections into an archive table. Consider a CI-only guard comparing latest migration version to a version the app reads at startup.
Test: n/a   Verify: dry run on staging when it exists.
Complexity: Medium   Regression risk: Low

OPS-008 | Medium | High | Confirmed
Title: Backup, restore, rollback, incident and credential-rotation runbooks do not exist
Where: docs/runbooks/README.md ("Required before production" list); docs/deployment.md "Backups and recovery", "Rollback"
Problem: Only `purge-article-image.md` (10 lines, unexercised) exists. Backup and PITR depend on the Supabase plan, which is unknown (a `[TODO]`-class gap, not decided in repo). Media object recovery is stated as a goal only.
Impact: no tested recovery for an editorial database holding the only copy of published work.
Fix: before launch, write and rehearse restore from a Supabase backup into a scratch project, and a Vercel rollback runbook (instant rollback plus the migration-compatibility rule already in deployment.md). Record the Supabase plan and PITR choice in an ADR.
Test: n/a   Verify: restore rehearsal.
Complexity: Medium   Regression risk: Low

OPS-009 | Low | High | Confirmed
Title: CI does not run the search and public-search scripts and caches only the pnpm store
Where: package.json `test:search-index`, `test:public-search`; ci.yml
Problem: These two check scripts need a disposable database container and are manual by design (docs/deployment.md), so the search admission and index behaviour are not regression-protected by CI. Other scripts (`draft-contract`, `draft-editor`, `draft-concurrency`, `db:types:check`, import-boundaries via eslint) do run. Also `.next/cache` is not cached, so `pnpm build` (inside playwright webServer) is cold every run, and Playwright browsers are re-downloaded each run (`playwright install --with-deps`).
Fix: if cost matters, add `actions/cache` on `~/.cache/ms-playwright` and `.next/cache`; add `test:public-search` to CI if it can use the CI database (it intentionally refuses non-disposable projects, so evaluate first). Treat as optimisation.
Test: n/a   Verify: CI duration.
Complexity: Small   Regression risk: Low

OPS-010 | Low | High | Confirmed
Title: Workflow triggers and branch list are stale
Where: ci.yml:3-6 `push: branches: [main, feat/project-foundation]`
Problem: `feat/project-foundation` is a long-finished branch. `pull_request` covers PRs, so it is harmless, but pushes to other branches without PRs do not run CI, and `main` pushes are covered. `fetch-depth: 0` is needed for gitleaks history scan but pulls full history every run.
Fix: remove the stale branch name. Add `timeout-minutes` to individual long steps if desired (job has 30). Actions are SHA-pinned (good), permissions `contents: read` (good), `persist-credentials: false` (good); no secrets used in CI.
Complexity: Small   Regression risk: Low

OPS-011 | Low | Medium | Probable
Title: Gitleaks and Supabase CLI images rely on `docker run` with a digest-pinned image but no explicit runner or Docker version
Where: ci.yml gitleaks step
Problem: pinned by digest (good). The risk is only that `ubuntu-latest` image drift can change Docker. Gitleaks mounts the repo read-only (good). No finding beyond noting `.gitleaksignore` entries should be reviewed periodically.
Fix: none required; consider `ubuntu-24.04` instead of `latest` to avoid surprise runner upgrades.
Complexity: Small   Regression risk: Low

OPS-012 | Low | Medium | Probable
Title: Environment parity: `.env.example` lacks documented staging/production differences, and `SITE_URL` must be the exact production origin per environment
Where: .env.example; docs/deployment.md "Configuration"; src/app/robots.ts, sitemap.xml
Problem: `SITE_URL` is read per request by robots and sitemap, so a preview deployment that inherits the production value emits production URLs, and Vercel previews that omit it fail startup validation. Docs say previews must not use production DB, but nothing in code checks the Supabase URL against the environment. `NEXT_PUBLIC_*` values are inlined at build time, so preview builds need preview-scoped values in Vercel.
Fix: add a short table to deployment.md of per-environment values (Vercel scopes Production/Preview), and consider a startup warning when `VERCEL_ENV=preview` and `NEXT_PUBLIC_SUPABASE_URL` equals the production project URL (needs the prod ref stored somewhere; may be over-engineering for a student paper, so documenting is enough).
Complexity: Small   Regression risk: Low

OPS-013 | Informational | High | Confirmed
Title: next.config.ts headers are sound; HSTS and CSP notes
Where: next.config.ts:12-34
Problem: none. Baseline headers (nosniff, strict referrer, `X-Frame-Options: DENY`, COOP, Permissions-Policy, HSTS 1 year, no includeSubDomains) plus noindex on private paths. CSP is per request in proxy.ts (other lane). `Strict-Transport-Security` lacks `includeSubDomains`/preload by documented choice until the domain is final. Note `/api/public` is not noindex, which is intentional.
Fix: revisit HSTS after domain choice (already documented).
Complexity: Small   Regression risk: Low

OPS-014 | Informational | High | Confirmed
Title: Lockfile and workspace settings are minimal and clean
Where: pnpm-workspace.yaml (`allowBuilds: sharp: false, unrs-resolver: false`); package.json `packageManager: pnpm@11.25.0`; `.nvmrc` 22
Problem: none. No `overrides` exist, none needed now. `sharp: false` build-script denial is fine since sharp ships prebuilt binaries (verify upload processing works after any sharp bump). Note `pnpm` 11 requires Node >=22.13, but `.nvmrc` says only `22` and the local default shell has Node 20; developers on Node 20 get an opaque `node:sqlite` crash. Add `engines.node: ">=22.13"` to package.json to fail fast.
Complexity: Small   Regression risk: Low

## Recommended dependency fix (the question asked)

1. Remove the stale picomatch row from DEFERRED.md (registry returns no picomatch advisory now; re-run `pnpm audit` under Node 22 on the PR to confirm). If it reappears, prefer a `pnpm.overrides` entry in pnpm-workspace.yaml (`overrides: { picomatch@>=4 <4.1: ">=4.1.0" }`) once a patched version exists; if none exists, a time-boxed exception per ADR 0005 shape (`pnpm audit --ignore=GHSA-fc5q-39xc-vjpf` in CI, expiry date in the ADR, not committed to workspace file), restricted to dev-only paths and always after the production audit.
2. Upgrade next and eslint-config-next to 16.4.6 (OPS-001).
3. Move the audit steps ahead of e2e (OPS-002).

## Handoffs
- e2e fixtures lack an editor user and several specs target pre-redesign UI (area 4 or testing lane).
- Proxy CSP and `/api/session/desk` rate limit belong to the security lane (SEC-004 deferred).

## Decision challenges
None.

## Examined with no findings
- Cron authentication (cron-auth.ts, both routes, vercel.json): read in full; sound.
- GitHub Actions pinning, permissions, concurrency, secrets: read in full; fine.
- next.config.ts headers: read in full.
- ADRs 0004 and 0005 versus CI and docs/testing.md: consistent.
- Error boundaries: present for public routes and dashboard.

## Not examined
- Hosted Vercel and Supabase dashboard settings (backups, PITR, env scopes, firewall, alerting), supabase/config.toml beyond auth signup flags, the Dockerised Supabase start script internals, scripts/media-cache-backfill, e2e specs individually, and migrations deployment history.

## Top five
1. OPS-002 audit before e2e (or separate job).
2. OPS-003 get the browser suite green.
3. OPS-005 validate production secrets at startup.
4. OPS-001 upgrade next to 16.4.6.
5. OPS-004 / OPS-008 monitoring, health and recovery runbooks.
