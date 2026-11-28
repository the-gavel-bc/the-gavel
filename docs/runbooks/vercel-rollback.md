# Roll back a Vercel deployment

- Status: Draft, not rehearsed
- Applicable environments: Production (Vercel project "the-gavel")
- Last verified: Not yet verified

[TODO: rehearse on a preview deployment and record the date.] The dashboard steps below are written from general knowledge of Vercel and are steps to confirm, not verified instructions.

## Symptoms and impact

A deployment from `main` breaks public pages, sign-in, the dashboard or media. Readers see errors or missing images.

## Prerequisites

- Access to the Vercel team "the-gavel" and its project (owner or a member who can promote deployments).
- Access to the hosted Supabase project to check which migrations are applied (`pnpm supabase migration list --linked` from the main checkout).

## Diagnosis

1. Open the project's Deployments list and identify the last deployment that worked and the one that broke.
2. Compare the migrations that the broken release needed with the hosted migration list. Decide whether the hosted database already contains a migration that the older code does not understand.
3. Check the post-deploy image smoke test in [deployment](../deployment.md#release-requirements).

## Recovery

1. Repo rule: never roll application code back across an incompatible destructive migration. Database fixes are forward-fix migrations only; do not undo or edit an applied migration. If the older code is not compatible with the current database, fix forward instead of rolling back.
2. If the older code is compatible: [TODO: confirm in the dashboard] in the Deployments list, open the last good production deployment and use the promote or instant rollback action.
3. [TODO: confirm in the dashboard] rolling back may turn off automatic assignment of the production domain to new `main` deployments; check this setting afterwards and restore it when the fix has merged.
4. Merge a fix or a revert to `main` so the next deployment matches the intended code.

## Verification and rollback

- Fetch the homepage, one article, `/search?q=test`, sign-in, and one image through `/api/public/articles/<articleId>/media/<assetId>` plus its `?w=480` variant (200 `image/webp`).
- To undo the rollback, promote the newer deployment again or deploy the fix.

## Escalation and follow-up

Escalate to the site owner. After the incident, record what failed and the date in this file, and update [deployment](../deployment.md).
