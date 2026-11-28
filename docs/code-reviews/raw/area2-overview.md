# Overview: area 2, staff and roles (quick run)

Code root: /private/tmp/the-gavel-uiux (branch fix/auth-review-hardening, 580036a). Read-only.

## Scope files (lines)
      97 src/app/(dashboard)/dashboard/admin/members/audit/page.tsx
      62 src/app/(dashboard)/dashboard/admin/members/page.tsx
      59 src/backend/memberships/invitation-command/invitation-actions.ts
     122 src/backend/memberships/member-audit/member-audit.ts
      62 src/backend/memberships/member-command/member-actions.ts
     166 src/backend/memberships/member-directory/member-directory.ts
     143 src/frontend/features/memberships/components/admin-members/add-people-form.tsx
     201 src/frontend/features/memberships/components/admin-members/admin-member-list.tsx
     256 src/frontend/features/memberships/components/admin-members/member-controls.tsx
     157 src/shared/memberships/invitation-command/invitation-command.ts
      94 src/shared/memberships/member-command/member-command.ts
    1419 total

## SQL (the latest definition of each is in the newest migration that redefines it)
20261017000000_foundation_identity.sql
20261018010000_identity_eligibility.sql
20261106010000_membership_audit_storage.sql
20261106010100_membership_operations.sql
20261106010200_membership_directory.sql
20261106010300_membership_directory_coalesce_fix.sql
20261106010400_membership_audit_reader.sql
20261107010100_own_profile_identity_lock.sql
20261111040000_google_only_identity.sql
20261111110000_identity_eligibility_consistency.sql
20261116010000_staff_email_list.sql
20261117010000_membership_activity_subject.sql
20261119010000_editor_role_enum.sql
20261119020000_editor_role_review.sql
20261120030000_editor_read_scope.sql
Key functions: private.manage_membership, approve_membership, change_membership_role, deactivate_membership, invite_staff, change_invitation_role, remove_invitation, claim_invitation, list_staff, staff_summary, list_membership_audit_events, private.membership_invitations, last-administrator guard, private.article_authority role modes.

## Tests
src/backend/memberships/invitation-command/invitation-actions.test.ts
src/backend/memberships/member-audit/member-audit.test.ts
src/backend/memberships/member-command/member-actions.test.ts
src/backend/memberships/member-directory/member-directory.test.ts
src/frontend/features/memberships/components/admin-members/add-people-form.test.tsx
src/frontend/features/memberships/components/admin-members/admin-member-list.test.tsx
src/frontend/features/memberships/components/admin-members/member-controls.test.tsx
src/shared/memberships/member-command/member-command.test.ts
001_foundation_identity.test.sql
003_identity_eligibility.test.sql
022_membership_operations.test.sql
024_membership_audit_read.test.sql
055_identity_eligibility_consistency.test.sql
062_staff_email_list.test.sql
067_editor_role_review.test.sql
068_editor_media_authority.test.sql
identity-eligibility
membership-races
admin-articles.spec.ts
admin-audit.spec.ts
admin-deletion.spec.ts
admin-homepage.spec.ts
admin-members.spec.ts
admin-site-information.spec.ts
admin-taxonomy.spec.ts

## Checks run on this commit
typecheck, lint, format, 1,175 unit tests pass; pgTAP passes on a cleared database except 027/056/057/058 (pre-existing, leftover data); concurrency suite 22 files pass; production build passed on the previous commit.

## Read first
docs/decisions/0003-trusted-membership-identity.md, 0012-editor-role-and-review-state.md, docs/security-and-permissions.md, docs/superpowers/plans/2026-11-16-staff-model-and-desk-simplification.md, docs/code-reviews/DEFERRED.md, docs/code-reviews/AREA-1-AUTH-REPORT.md (already reviewed: authentication, callback, eligibility, claim flow; do not re-report those)
