# Restore the Supabase database

- Status: Draft, not rehearsed
- Applicable environments: Production (hosted Supabase project in us-west-2)
- Last verified: Not yet verified

[TODO: rehearse on a scratch Supabase project and record the date.] The dashboard steps below are written from general knowledge of Supabase and are steps to confirm, not verified instructions. The Supabase plan, backup schedule and point-in-time-recovery state are unrecorded: [TODO: owner to record them in [deployment](../deployment.md#vercel-environment-scopes)].

## Symptoms and impact

Data was deleted or corrupted: for example by a daily cleanup cron (`/api/internal/media-cleanup`, `/api/internal/unused-upload-cleanup`, `/api/internal/orphan-credit-cleanup`), the demo import, or a bad migration. Point-in-time recovery is required to restore deleted data ([deployment](../deployment.md)).

## Prerequisites

- Owner access to the Supabase project dashboard and its billing plan.
- A written decision from the owner before any restore, because a restore replaces current data.
- Know the time just before the damage.

## Diagnosis

1. Stop further damage first: disable the cron jobs in `vercel.json` (a deployment without them) or pause the affected feature. [TODO: confirm how to pause crons without a deploy.]
2. Find which tables or rows are affected and when. Prefer a targeted repair from a restored copy over a full restore.
3. [TODO: confirm in the dashboard] check Database, Backups: which daily backups or point-in-time options exist for this plan.

## Recovery

1. Repo facts that apply: schema history is forward-fix migrations only, so never rewrite applied migrations; and Storage objects are separate from the database, so a database restore does not bring back deleted image files. Rows that point at missing objects need [TODO: separate object recovery or media backup; none is configured, see [deployment](../deployment.md#backups-and-recovery)].
2. [TODO: confirm in the dashboard] restore to a chosen backup or point in time, ideally into a new project first, and inspect the data there.
3. If restoring in place, tell editors to stop work, because later edits are lost.
4. After restoring, check that the hosted migration list matches the repository (`pnpm supabase migration list --linked`) and redeploy if environment values changed.

## Verification and rollback

- Spot-check published articles, profiles, memberships and homepage selections, and fetch one image through the public media route.
- A restore cannot itself be undone; take a fresh backup before starting if the plan allows.

## Escalation and follow-up

Escalate to the site owner and, for plan or backup limits, to Supabase support. Afterward record what happened and the rehearsal date here.
