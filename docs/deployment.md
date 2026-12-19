# Deployment and operations

Status: Production is live on Vercel with a hosted Supabase project (set up 2026-11-25). Staging is not configured.

## Production setup

- **Hosting:** Vercel project "the-gavel" (team "the-gavel"), building `main`. The default Vercel address is behind Vercel SSO protection; a public production domain has not been chosen yet.
- **Database:** hosted Supabase project in us-west-2, linked from this repository (`supabase/.temp`). Apply migrations with `pnpm supabase db push` from the main checkout before deploying code that needs them.
- **Auth:** Google provider enabled in Supabase; the Supabase Site URL and redirect allowlist point at the production origin and its `/auth/callback`.
- **Environment variables (Vercel, Production):** `NEXT_PUBLIC_SUPABASE_URL` (bare origin, no path), `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SITE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (sensitive), and `CRON_SECRET` (sensitive, at least 32 characters) for the jobs in `vercel.json`. Redeploy after changing any of them.
- **Content:** the demo site's 37 published articles were imported on 2026-11-26 after a database backup (see the [import runbook](runbooks/demo-article-import.md)). Homepage picks are chosen by an administrator.
- **Storage:** the published-media read policy allows Storage's info operations as well as downloads (migration `20261126020000`); hosted Storage looks up object info before serving a file.
- **Credentials:** if a secret key is exposed, create a new one in Supabase, update it in Vercel, redeploy, then delete the old key.

## Environments

| Environment | Purpose                              | Services                                                   | Release                             |
| ----------- | ------------------------------------ | ---------------------------------------------------------- | ----------------------------------- |
| Local       | Development and automated tests      | Local/isolated Next.js and Supabase                        | Developer command after scaffolding |
| Staging     | Preview and pre-release verification | Protected Vercel previews plus staging Supabase/OAuth      | Pull request/preview deployment     |
| Production  | Public service                       | Production Vercel, Supabase, OAuth, domain, and monitoring | Protected default-branch release    |

Preview environments must never use production database or elevated production secrets.

## Configuration

| Variable                               | Purpose                                              | Public?                           |
| -------------------------------------- | ---------------------------------------------------- | --------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Environment-specific Supabase URL                    | Yes                               |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser-safe publishable key; RLS remains mandatory  | Yes                               |
| `SITE_URL`                             | Canonical application origin and redirect validation | No                                |
| `SUPABASE_SERVICE_ROLE_KEY`            | Task 3 trusted private image writes and cleanup      | No; server-only                   |
| Monitoring configuration               | Error/log destination                                | No where credentials are involved |

`src/shared/env/public/public.ts` is the only browser configuration boundary and returns only the two `NEXT_PUBLIC_` variables. `src/backend/infrastructure/env/server/server.ts` validates the foundation configuration at startup; the media-only privileged key is checked lazily by `src/backend/infrastructure/supabase/media-admin/media-admin.ts`. Both Supabase URL and `SITE_URL` must be credential-free HTTP(S) origins without paths, query strings, or fragments; publishable keys must contain non-whitespace characters. Validation errors identify invalid variable names without echoing their values. Application modules use these configuration boundaries, with these direct `process.env` reads: `src/proxy.ts` (`NODE_ENV`), `src/backend/media/cron-auth/cron-auth.ts` (`VERCEL_ENV`, `CRON_SECRET`), `src/backend/infrastructure/startup/startup.ts` (`CRON_SECRET`, `VERCEL_ENV`), `src/backend/infrastructure/supabase/service/service.ts` (`SUPABASE_SERVICE_ROLE_KEY`), `src/backend/reader-messages/reader-submission/reader-submission-action.ts` (`VERCEL_ENV`) and `src/backend/media/retired-media-cleanup/cleanup-actions.ts` (`VERCEL_ENV`, `CRON_SECRET`, the local API port and `NEXT_PUBLIC_SUPABASE_URL`). A missing or wrong `CRON_SECRET` is therefore not reported by the startup validation.

The owner approved a server-only Supabase service-role key for Phase 4 Task 3 validated private image writes and cleanup. Two modules construct a service-role client: `src/backend/infrastructure/supabase/media-admin/media-admin.ts` (image writes and cleanup) and `src/backend/infrastructure/supabase/service/service.ts` (used by the `orphan-credit-cleanup` and `reader-message-cleanup` routes in `src/app/api/internal/`, and by `src/backend/reader-messages/reader-submission/reader-submission-action.ts`). The key is read lazily and is never returned to the browser or logged. The upload route first checks the user's active session and the reservation's article ownership with a user-scoped client; the service-role-only database finalization RPC independently rechecks the claimed actor and trusted object. Keep the key out of client bundles and previews that use another environment's database. The foundation application and unrelated routes do not require this key. Google provider secrets live in managed Supabase/Google configuration, never documentation or Git.

Use `.env.example` only as a safe local template. Store real local values in the ignored `.env.local` file and hosted values in the relevant Vercel environment. Local, staging, and production values must remain separate.

## Google provider setup

Configure Google OAuth in the environment-specific Supabase/Google projects, using the provider callback URL shown by Supabase. Configure the canonical application origin and exact `/auth/callback` URL in the Supabase redirect allowlist. Restrict hosted identity creation to the approved `bc.edu` Google domain, and disable email/password signup (Authentication → Providers → Email) in every hosted project to match `supabase/config.toml`; the application independently denies non-Google, unconfirmed, non-`bc.edu`, and inactive/unapproved sessions, and any account whose linked providers include anything other than Google. Keep provider secrets in managed configuration. Local tests do not enable a real Google provider.

Use HTTPS `SITE_URL` values in staging/production so session cookies are Secure. Browser sessions use HttpOnly cookies; foundation authentication and authenticated reads run on the server. Hosted Google sign-in was verified on production on 2026-11-25.

`/robots.txt` and `/sitemap.xml` read `SITE_URL` per request, so it must be the final production origin in the production runtime environment. Previews serve the same robots file and rely on Vercel protection rather than a disallow-all rule. Confirm both routes on the production origin as a release check.

Browser security headers ship with the application (see [security](security-and-permissions.md)). HSTS is `max-age=31536000` without `includeSubDomains` or preload; extend it once the final production domain is chosen. Confirm the headers and a violation-free console on the production origin as a release check.

## Release requirements

- Approved change and required review.
- Passing lint, types, tests, database/RLS tests, migration verification, and production build.
- Preview validation for behavior, accessibility, headers, caching, and responsive layouts.
- Additive database migrations applied in a compatible order.
- Post-release smoke tests for homepage, article, search, sign-in, dashboard authorization, and media.
- Rollback path confirmed before risky schema or authentication changes.
- Migration order: before merging code that needs a new migration, run `pnpm supabase db push --dry-run` and `pnpm supabase migration list --linked` from the main checkout, apply with `pnpm supabase db push`, and confirm the hosted head matches the newest file in `supabase/migrations`. The order is migrations first, then deploy. Nothing automates this or links it to the `main` auto-deploy.
- Post-deploy image smoke check: on production, fetch one known published image through `/api/public/articles/<articleId>/media/<assetId>` and one `?w=480` variant, and expect 200 with `image/webp` for both. Hosted Storage once refused published images while local tests passed (see migration `20261126020000`), and nothing else checks this after a deploy.

## Hosted migration state

| Item                          | State                                            | Verified by                                                        |
| ----------------------------- | ------------------------------------------------ | ------------------------------------------------------------------ |
| Last applied hosted migration | `20261130090000` (per [STATUS.md](../STATUS.md)) | Owner's `supabase db push` and `migration list` output, 2026-12-01 |

The three invited author page migrations (`20261130070000` to `20261130090000`) are applied. They created no pages and connected no credits. Administrators do both in Members, starting with one person who has agreed ([plan](superpowers/plans/2026-11-30-invited-author-pages.md#build-order)).

Apply the pending migrations after they are reviewed and merged, with `pnpm supabase db push --dry-run`, then `pnpm supabase db push`, before or together with the deploy that needs them. The daily reader message cleanup needs `20261130030000`, which is applied.

## Release checklist

1. Migrate: dry run, push, and confirm the hosted head matches the newest file in `supabase/migrations`.
2. Deploy the `main` build.
3. Post-deploy smoke check: homepage, one article, search, sign-in, the image checks above, `/api/health`, `/robots.txt` and `/sitemap.xml`.

## Capacity

Public pages are dynamic because of the per-request nonce CSP, and each view costs Supabase RPCs. Only the image routes and the navigation shell are cached. Expected requests per second and the Supabase and Vercel plan limits are [TODO: owner to record]. Before launch traffic, load test a production build with k6 at 50 requests per second and record the result here.

## Vercel environment scopes

- `SUPABASE_SERVICE_ROLE_KEY` and `CRON_SECRET` must be scoped to Production only. [TODO: owner to confirm in the Vercel dashboard, date]
- Preview must not point at the production database ([Environments](#environments) already requires this). [TODO: owner to confirm Preview variables in the Vercel dashboard, date]
- Git Fork Protection must be on because the repository is public. [TODO: owner to confirm in the Vercel dashboard, date]
- Hosted settings only a dashboard can show: [TODO: owner to record in Supabase, date: email signup disabled, Google restricted to `bc.edu`, redirect allowlist; Supabase plan, backup and point-in-time-recovery state]. `vercel.json` sets no function region, Supabase is in us-west-2, and the dashboard value is unrecorded ([TODO: record the Vercel function region]). Choose a region near us-west-2 once the owner confirms.

## Monitoring

The root layout loads Vercel Web Analytics on Preview and Production deployments using the `VERCEL_ENV` system variable. It excludes sign-in, account access, and dashboard routes from page views and removes query strings and fragments from public page-view URLs.

1. Confirm the [Boston College analytics decision](product-requirements.md#client-questions-to-confirm-before-launch) before turning on production collection.
2. In the `the-gavel` Vercel project, open **Analytics** and enable Web Analytics if needed. Confirm that System Environment Variables are available to deployments.
3. Deploy through the normal release workflow. Visit the deployment and navigate from the homepage to an article. Check for successful `/view` requests to the Vercel Analytics endpoint and confirm that page views appear in the project’s **Analytics** tab. When requests are missing, check content blockers and the browser console. See the [Vercel Web Analytics quickstart](https://vercel.com/docs/analytics/quickstart).

Monitoring status: `GET /api/health` (since 2026-11-28) returns 200 when the app can read its database and 503 otherwise, with no data and no secret; no external uptime monitor or error tracker is connected to it yet, which is a decision for the owner (see R-14 in the [2026-11-27 review](code-reviews/REVIEW-REPORT-2026-11-27.md)). A refused scheduled job and a missing or short `CRON_SECRET` in production now write one log line each (no secret values), visible in Vercel logs; startup still succeeds so the public site stays up.

Monitor application errors, function failures, authentication anomalies, permission failures, publication/admin activity, suspicious uploads, database health, storage use, traffic/firewall events, and spending thresholds. Persist logs long enough to investigate incidents without logging secrets or article drafts unnecessarily.

## Backups and recovery

- Configure automatic PostgreSQL backups appropriate to the selected Supabase plan.
- Enable suitable object recovery/versioning or separate media backups.
- Keep recovery access separate from normal author permissions.
- Test restoration before launch and on a recurring schedule.
- Infrastructure configuration, schema migrations, and code in Git must be sufficient to rebuild a clean application environment.

## Rollback

Application releases use Vercel rollback/promotion capabilities. See the [Vercel rollback](runbooks/vercel-rollback.md) and [Supabase restore](runbooks/supabase-restore.md) runbooks (neither rehearsed yet). Database changes require migration-specific rollback or forward-fix procedures that preserve data. Never roll application code back across an incompatible destructive migration without a tested compatibility plan.

For Phase 4 Task 2, the four generated-article-slug migrations are one release unit. On a site with an older app already serving editorial writes, pause draft create/save traffic and wait for in-flight requests to finish **before** applying `20261102000000`; keep writes paused until `20261102000300` is applied and the local-equivalent RPC smoke checks pass. The intermediate migration states are not compatible with the older app. This repository has no hosted release configured yet, so the first deployment has no existing editorial traffic. After the full chain, the database ignores a valid slug field from an older running app and always derives the stored article slug from title; the new app omits the field. Rolling the app back to the older version remains writable against the completed database chain. Do not contract the old RPC payload shape until old instances and pending retries have drained and a separate compatibility review approves it. Existing article rows and slugs are not rewritten.

For Phase 4 Task 4, apply `20261103020000` through `20261103020400` as one release unit before enabling version 2 body writes. Keep draft writes paused during this chain on an existing deployment. The final validator and media-retention functions are installed by the last migration; intermediate states are not an application contract. Existing version 1 bodies, revision snapshots, and media references are preserved. The application rollback can still read version 1 bodies, but an older editor must treat version 2 content as unsupported and never overwrite it.

For Phase 4 Task 9, apply `20261106010000` through `20261106010400` in order before serving the membership dashboard. The operation RPC migration installs checked writes before revoking direct authenticated membership writes. Existing memberships and linked profiles are preserved. Older application versions have no membership writer, so their sign-in/read flows remain compatible. Rolling back the database to direct membership writes would remove the new audit and last-admin guarantees and requires separate security review; use a forward fix for migration defects.

For Phase 4 Task 10, apply `20261106020000` through `20261106020500` as one release unit before serving contributor controls. The chain adds profile version/freeze state, checked mutations, publication guards, and a bounded admin directory, then closes direct authenticated profile updates. Existing names, slugs, identity links, and credits are preserved; freeze backfill updates timestamps on affected profiles. An older app has no profile editor, so read/sign-in paths remain compatible. Restoring direct writes would allow caller-selected slugs and bypass audit, and requires separate security review.

For Phase 4 Task 11, apply `20261106030000` through `20261106030200` before serving taxonomy controls. The additive version columns default existing sections and categories to version 1; no names, slugs, parent links, or article links are rewritten. Direct table writes remain closed. Roll back application code independently; database rollback requires a reviewed forward fix that preserves receipts and audit events.

For Phase 4 Task 12, apply `20261107010000` and `20261107010100` together before serving the own-profile editor. They extend the private receipt allowlist, add checked own-profile read/save RPCs, and lock identity/membership during saves without rewriting profile rows or restoring direct writes. Application rollback leaves these additive database functions in place; remove them only with a separate compatibility review after older clients and pending retries drain.

For Phase 4 Task 13, apply `20261107020000` through `20261107020400` as one release unit before serving homepage curation. The migrations add empty singleton selection storage, restricted read/save RPCs, a recent-publication index, audit and retry records; existing articles and history are not rewritten. Public homepage rendering is not enabled. Preserve saved selections and receipts during rollback; use a reviewed forward fix for database defects.

## Ownership

Production domain, DNS, GitHub, Vercel, Supabase, Google OAuth, billing, recovery channels, and escalation contacts must be assigned to durable school/faculty-controlled accounts before launch.

Task 15 requires `SUPABASE_SERVICE_ROLE_KEY` and a separately generated `CRON_SECRET` of at least 32 characters in the production Vercel environment before deletion is enabled. `vercel.json` schedules the protected `/api/internal/media-cleanup` endpoint daily; previews do not run cleanup. Run an initial administrator cleanup check after configuring production. Deletion remains unavailable without a healthy check within 48 hours. Monitor failed job invocations and the administrator cleanup page, including oldest key/prefix checks and failed counts. Resolve unknown keys or ownership conflicts without deleting unrelated media; do not remove the permanent registry or ledger. Keep an operational alert for failed or stale cleanup outside the app; alert configuration and hosted recovery exercises are launch prerequisites, not completed by this repository change. Hobby scheduling is daily and approximate; sustained arrivals must remain below sweep capacity. See [Vercel cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing) and [Supabase Storage deletion](https://supabase.com/docs/guides/storage/management/delete-objects). The cron route and the administrator cleanup page set `maxDuration = 60` because a sweep runs for up to about 40 seconds; the deployment plan must allow that duration.

Task 14 uses the additive `20261107030000_site_information.sql` migration. It preserves existing audit allowlist entries, including Task 13 homepage curation when present, and initializes all settings unset. Deploy migrations in order and verify clean-install CI before release. Reverting application code can leave the new tables and values intact; deleting them requires separate approval.

## Phase 4 handoff

The [Phase 4 evidence map](reviews/phase-4-editorial-workflow.md) records local verification and forward authorization corrections. Deploy both `20261109010000` and `20261109010100` before relying on inactive-profile read denial and media revocation safety. They preserve stored rows and public interfaces; application rollback can retain these stricter predicates and actor locks. Do not restore the vulnerable definitions as a routine rollback. Human maintainer review and a green check on the release commit remain required. Real Google OAuth/session checks, hosted cleanup credentials/cron/capacity/alerts, a successful initial cleanup check, screen-reader review, and backup/restore exercises remain launch gates; local synthetic tests do not establish them.

## Phase 5 search foundation rollout

Apply `20261110010000` through `20261110010200` in order before a later public search release. Existing readers/writers remain compatible; this stage grants no public search execution. The standard index batch takes write-blocking locks while building. Its five-second lock-acquisition timeout rolls back the whole index batch on contention; it does not bound build duration. Schedule a maintenance window for larger catalogs, let in-flight writes drain, and retry the unapplied index migration after contention clears. Earlier successfully applied helper migrations can remain inert while retrying.

For rollback, first stop/revert any later search consumers. Leave these additive indexes/helpers in place or remove only these new derived objects through a reviewed later migration; never remove source data or rewrite migration history. Parser/dictionary/canonical extraction changes require rebuilding indexes as described in [ADR 0010](decisions/0010-private-search-lexeme-indexes.md). Representative checks use a disposable database via `SEARCH_CHECK_CONTAINER=supabase_db_gavel-task16-upgrade pnpm test:search-index`; the checker refuses the working project. Task 17 still owns the effective public query deadline, quota and cancellation proof. [Task 16 evidence](superpowers/plans/2026-11-10-search-index-foundation.md#verification-record) distinguishes local proof from hosted release gates.

## Public search admission rollout

Apply Task 16 migrations before `20261110020000` and `20261110020100`, then deploy the checked search reader. These migrations add private rate-control state and a narrow public RPC; they do not rewrite source content. Verify the installed PostgREST hoists `statement_timeout`, both public roles hit the two-second deadline, cancellation returns no-store 503, admitted failures retain quota, and subsequent requests can acquire the lock. Search must remain disabled if those checks fail. Monitor global throttles, deadline failures, queue/pool waits and capacity; a shared limit can affect all readers.

The local HTTP checker is `SEARCH_CHECK_WORKDIR=/private/tmp/gavel-task17-api pnpm test:public-search`; it intentionally refuses other projects and resets/restores only its disposable counter. Follow the [Task 17 plan](superpowers/plans/2026-11-10-bounded-public-search.md) for evidence and [ADR 0011](decisions/0011-database-public-search-admission.md) for tradeoffs. This local proof does not certify hosted configuration. Roll back consumers first and revoke `public.search_public_articles(text,integer,jsonb)` through a forward migration; retain derived state until reviewed cleanup. Never weaken existing source grants or RLS.

## Accepted resource 404 initial-HTML limitation

The owner approved deferring the matched-resource no-JavaScript recovery defect after testing stable Next 16.4.6. This specific gap no longer blocks release. Its scope, retained expected-failure regression, revisit triggers and removal criteria are authoritative in the [accepted deferral](superpowers/plans/2026-11-11-resource-404-framework-fix.md#accepted-deferral--owner-decision-2026-11-11). The framework defect is unresolved; all other launch gates remain required.

## Remaining review optimization rollout

Apply migrations `20261111060000` through `20261111060300` before deploying the optimization consumers. They add a narrow public footer RPC, private processing quota/checked admission, an article pagination index and checked explicit unused-upload listing/removal. Existing full-homepage and media signatures remain compatible. No row rewrite or automatic media deletion runs. Rollback the application first; additive objects can remain while the previous application runs.

The ordinary pagination `CREATE INDEX` blocks writes during its build. Schedule an acceptable write pause; production build time and write overhead have not been measured. For a larger catalog, plan an operational concurrent build before migration rollout. The two-job image gate is per process and does not impose a deployment-wide cap. See the [optimization plan](superpowers/plans/2026-11-11-low-priority-optimizations.md) for scoped verification and measurements.

## Editorial review migrations

Apply the pending migrations in version order before deploying the app that uses the revised RPCs. The November 19–21 release includes editor review authority, publication dates, audit updates, and guarded writes. Smoke-test submit, return, publish, archive, restore, and exact retries with author, editor, and administrator accounts. Verify that anonymous article, tag, and author reads still follow publication eligibility. Fix migration defects with a reviewed forward migration so existing receipts and article history remain available.

The daily orphan-credit sweep runs at 05:00 UTC in production and uses the existing `CRON_SECRET` and Supabase service key. Monitor missed runs (HTTP 503) and sustained batches at the 100-credit limit. Disable the cron to pause future deletion. Point-in-time recovery is required to restore deleted data.

The daily reader message cleanup runs at 05:30 UTC (`/api/internal/reader-message-cleanup`) with the same secret and key. Vercel allows 100 cron jobs per project on every plan (checked 2026-11-30). On Hobby, each job can run at most once a day, at any time within its scheduled hour, and runtime logs are kept for one hour. This job does not save its last run time, so check its log within the hour. Monitor missed runs and 503 responses: while the job is failing, messages stay past their deletion date. A run that deletes 1,000 messages may have left more for the next day. To pause deletion, remove the cron and deploy. Before the public form opens, confirm that the job has returned a 200 response on production. Deleted messages cannot be recovered in the dashboard.

The Vercel Firewall rule **Reader message form** limits sends from the public form. It was set up and tested on 2026-11-30, and it is not stored in this repository. It matches request path `/letters/how-to-submit` **and** method `POST`. Each IP address is allowed 5 requests per fixed 10-minute window, then gets a 429. Keep both conditions: without the method, people viewing the page would count too. Vercel counts requests separately in each region, and people on a shared network can share one limit. After launch, check the Firewall page for blocked requests, especially in the first week, and raise the limit if real readers are blocked. Changes take effect after they are published, without a deployment. The database limits still apply.

Before applying the Letters migration, check that a section named Letter to the Editor and the reserved slug identify the same row when both exist. The migration stops on a conflict so a maintainer can reconcile the rows and preserve their published links. It upgrades a matching legacy section in place and records its old paths.

The migration builds indexes over retained article revisions for tag URL history and orphan-credit safety. Allow for the index build time when scheduling a release against an established catalog. Previously cached profile photo responses can remain available for the old five-minute lifetime after the new route deploys.
