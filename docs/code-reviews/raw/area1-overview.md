# Overview: area 1, authentication and access (quick run)

Code root: /private/tmp/the-gavel-uiux (branch fix/media-review-hardening, b4afd49). Read-only.

## Scope files (lines)
      24 src/app/(auth)/access-pending/page.tsx
      27 src/app/(auth)/auth/callback/route.ts
      33 src/app/(auth)/sign-in/page.tsx
      31 src/app/api/session/desk/route.ts
      75 src/backend/auth/access/access.ts
      24 src/backend/auth/actions/actions.ts
      56 src/frontend/components/site/desk-link/desk-link.tsx
      20 src/frontend/features/auth/components/dashboard-sign-out-form/dashboard-sign-out-form.tsx
      52 src/proxy.ts
     342 total

## Also in scope
- src/backend/infrastructure/supabase/** (server, browser, middleware, media-admin clients), src/backend/memberships/** only where it touches sign-in claiming
- Dashboard route guards: requireActiveMembership/getCurrentAccess use in src/app/(dashboard)/** layouts and pages; admin pages' role checks

## SQL (latest definitions live in the newest migration that redefines each)
supabase/migrations/20261017000000_foundation_identity.sql
supabase/migrations/20261018000000_current_profile.sql
supabase/migrations/20261018010000_identity_eligibility.sql
supabase/migrations/20261021000000_content_taxonomy.sql
supabase/migrations/20261021010000_content_articles.sql
supabase/migrations/20261021040000_content_history.sql
supabase/migrations/20261022010100_draft_write_guards.sql
supabase/migrations/20261022010300_create_article_draft.sql
supabase/migrations/20261022020000_save_article_draft.sql
supabase/migrations/20261102000100_generated_article_draft_writes.sql
supabase/migrations/20261102010000_private_article_media.sql
supabase/migrations/20261102010200_article_main_image.sql
supabase/migrations/20261103010000_media_removal.sql
supabase/migrations/20261103020100_body_image_writes.sql
supabase/migrations/20261103020200_body_image_retention.sql
supabase/migrations/20261104010000_published_article_edit.sql
supabase/migrations/20261104020000_article_lifecycle.sql
supabase/migrations/20261105010000_restore_article.sql
supabase/migrations/20261105020000_article_audit_reader.sql
supabase/migrations/20261106010100_membership_operations.sql
supabase/migrations/20261106010200_membership_directory.sql
supabase/migrations/20261106010300_membership_directory_coalesce_fix.sql
supabase/migrations/20261106010400_membership_audit_reader.sql
supabase/migrations/20261106020100_contributor_profile_operations.sql
supabase/migrations/20261106020300_contributor_directory.sql
supabase/migrations/20261106020400_contributor_directory_fix.sql
supabase/migrations/20261106020500_profile_admin_eligibility_fix.sql
supabase/migrations/20261106030100_taxonomy_admin_operations.sql
supabase/migrations/20261106030200_taxonomy_admin_reader.sql
supabase/migrations/20261107010000_own_public_profile.sql
supabase/migrations/20261107010100_own_profile_identity_lock.sql
supabase/migrations/20261107020100_homepage_curation_operations.sql
supabase/migrations/20261107020200_homepage_curation_reader.sql
supabase/migrations/20261107020300_homepage_scoped_delete.sql
supabase/migrations/20261107030000_site_information.sql
supabase/migrations/20261107040000_archived_deletion_no_media.sql
supabase/migrations/20261107040100_deletion_audit_reader.sql
supabase/migrations/20261107040200_deleted_audit_context.sql
supabase/migrations/20261107040400_delete_article_with_media.sql
supabase/migrations/20261107040500_media_cleanup_claims.sql
supabase/migrations/20261107040700_require_cleanup_health.sql
supabase/migrations/20261107040900_cleanup_admin_status.sql
supabase/migrations/20261107041200_cleanup_run_lease.sql
supabase/migrations/20261107041300_lock_cleanup_readiness.sql
supabase/migrations/20261109010000_trusted_media_actor_locks.sql
supabase/migrations/20261109010100_active_profile_reads.sql
supabase/migrations/20261109090200_reuse_homepage_slot_resolution.sql
supabase/migrations/20261111040000_google_only_identity.sql
supabase/migrations/20261111050000_block_linked_profile_deactivation.sql
supabase/migrations/20261111050100_admin_input_guards.sql
supabase/migrations/20261111060100_upload_processing_admission.sql
supabase/migrations/20261111060300_unused_article_uploads.sql
supabase/migrations/20261111060400_media_finalize_lock_order.sql
supabase/migrations/20261111100000_cancel_unfinished_uploads.sql
supabase/migrations/20261111110000_identity_eligibility_consistency.sql
supabase/migrations/20261112010000_site_social_links.sql
supabase/migrations/20261112050000_ensure_tag.sql
supabase/migrations/20261112060000_guest_contributors.sql
supabase/migrations/20261112070000_main_photo_caption.sql
supabase/migrations/20261112080000_published_photo_uploads.sql
supabase/migrations/20261112080100_published_main_photo.sql
supabase/migrations/20261116010000_staff_email_list.sql
supabase/migrations/20261116020000_one_off_credits.sql
supabase/migrations/20261116030000_taxonomy_create_and_tags.sql
supabase/migrations/20261117010000_membership_activity_subject.sql
supabase/migrations/20261117020000_taxonomy_delete.sql
supabase/migrations/20261117030000_profile_photos.sql
supabase/migrations/20261117040000_article_audit_search.sql
supabase/migrations/20261119020000_editor_role_review.sql
supabase/migrations/20261120010000_media_review_hardening.sql

## Tests
src/proxy.test.ts
src/backend/auth/access/access.test.ts
src/app/api/session/desk/route.test.ts
src/app/(auth)/auth/callback/route.test.ts
001_foundation_identity.test.sql
003_identity_eligibility.test.sql
005_article_access.test.sql
022_membership_operations.test.sql
024_membership_audit_read.test.sql
032_media_cleanup_claims.test.sql
055_identity_eligibility_consistency.test.sql
062_staff_email_list.test.sql
e2e/access-boundary:
access-boundary.spec.ts

e2e/security-headers:
security-headers.spec.ts

## Checks run this session on this commit
typecheck, lint, 1,158 unit tests pass; pgTAP passes except 027/056/057/058 (leftover local data, pre-existing); production build passes.

## Read first
docs/decisions/0003-trusted-membership-identity.md, docs/security-and-permissions.md (Authentication, Implemented foundation access), docs/reviews/phase-1-foundation.md, ADR 0012
